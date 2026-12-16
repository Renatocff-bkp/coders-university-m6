import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Subject, type Observable } from 'rxjs';

import {
  AgentRegistry,
  type RuntimeAgent,
} from '../../shared/mastra/agent.registry.js';
import { ProviderKeys } from '../../shared/mastra/provider-keys.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';

import {
  AgentArchivedError,
  AgentNotFoundError,
  AgentValidationError,
  AgentVersionNotFoundError,
} from './agent.errors.js';
import {
  assertValidDraft,
  isEmptyUpdate,
  mergeUpdate,
  resolveCreate,
  runnableFor,
  runtimeBlocker,
  type RuntimeBlockerReason,
} from './agent.rules.js';
import type {
  Agent,
  AgentChange,
  AgentDraft,
  AgentPage,
  AgentVersion,
  AgentVersionPage,
  CreateAgentInput,
  CronSchedule,
  ListAgentsQuery,
  PageQuery,
  StoredAgent,
  UpdateAgentInput,
} from './agent.types.js';
import { AgentsRepository } from './agents.repository.js';

/** Casos de uso de agentes. Independente da interface (HTTP interna ou pública). */
@Injectable()
export class AgentsService implements OnModuleDestroy {
  private readonly changes = new Subject<AgentChange>();

  /**
   * Mudanças feitas por esta instância (criar, editar, arquivar). Outras
   * instâncias não aparecem aqui: quem reage também precisa reler o banco.
   */
  readonly changes$: Observable<AgentChange> = this.changes.asObservable();

  constructor(
    private readonly repository: AgentsRepository,
    private readonly registry: AgentRegistry,
    private readonly providerKeys: ProviderKeys,
    private readonly knowledge: KnowledgeService,
  ) {}

  onModuleDestroy(): void {
    this.changes.complete();
  }

  async create(input: CreateAgentInput): Promise<Agent> {
    const draft = resolveCreate(input);
    assertValidDraft(draft);
    await this.assertValidTarget(draft);
    await this.assertValidCollections(draft);
    const created = await this.repository.create(draft);
    this.changes.next({ agentId: created.id, kind: 'created' });
    return this.withRunnable(created);
  }

  async list(query: ListAgentsQuery): Promise<AgentPage> {
    const page = await this.repository.list(query);
    return {
      ...page,
      items: page.items.map((agent) => this.withRunnable(agent)),
    };
  }

  async get(id: string): Promise<Agent> {
    return this.withRunnable(await this.getStored(id));
  }

  /**
   * Edita um agente ativo. Mudar instruções ou modelo cria a versão seguinte
   * (spec 002, D3); a decisão é tomada no repository, com a linha travada.
   */
  async update(id: string, input: UpdateAgentInput): Promise<Agent> {
    if (isEmptyUpdate(input)) {
      throw new AgentValidationError([
        { path: '', message: 'informe ao menos um campo para editar' },
      ]);
    }
    const current = await this.getStored(id);
    if (current.status === 'archived') {
      throw new AgentArchivedError(id);
    }
    const draft = mergeUpdate(current, input);
    assertValidDraft(draft);
    await this.assertValidTarget(draft, current);
    await this.assertValidCollections(draft, current);

    const updated = await this.repository.update(id, draft);
    if (!updated) {
      // Arquivado entre a leitura e a escrita.
      throw new AgentArchivedError(id);
    }
    this.changes.next({ agentId: id, kind: 'updated' });
    return this.withRunnable(updated);
  }

  /** Soft delete idempotente. Também tira as versões do registro da Mastra. */
  async archive(id: string): Promise<void> {
    const current = await this.getStored(id);
    if (current.status === 'active') {
      await this.repository.archive(id);
      this.changes.next({ agentId: id, kind: 'archived' });
    }
    this.registry.evictAgent(id);
  }

  async listVersions(id: string, page: PageQuery): Promise<AgentVersionPage> {
    await this.getStored(id);
    return this.repository.listVersions(id, page);
  }

  async getVersion(id: string, number: number): Promise<AgentVersion> {
    await this.getStored(id);
    const version = await this.repository.findVersion(id, number);
    if (!version) {
      throw new AgentVersionNotFoundError(id, number);
    }
    return version;
  }

  /** Agendas de cron dos agentes ativos; com `agentId`, só a dele. */
  listCronSchedules(agentId?: string): Promise<CronSchedule[]> {
    return this.repository.listCronSchedules(agentId);
  }

  /**
   * O que impede de chamar o modelo da versão atual, valendo para manual e
   * cron (modelo fora da lista ou chave ausente). Ignora arquivamento e o
   * trigger de endpoint. `null` se nada impede.
   */
  runtimeBlocker(
    agent: Pick<StoredAgent, 'model'>,
  ): RuntimeBlockerReason | null {
    return (
      runtimeBlocker(agent.model, (provider) => this.providerKeys.has(provider))
        ?.reason ?? null
    );
  }

  /**
   * Agente da Mastra da versão atual, registrado na instância `Mastra` do
   * processo. Não executa; a execução usa a versão gravada na Run.
   */
  async runtimeAgent(id: string): Promise<RuntimeAgent> {
    const agent = await this.getStored(id);
    if (agent.status === 'archived') {
      this.registry.evictAgent(id);
      throw new AgentArchivedError(id);
    }
    return this.registry.resolve({
      agentId: agent.id,
      versionId: agent.currentVersionId,
      name: agent.name,
      instructions: agent.instructions,
      model: agent.model,
    });
  }

  /**
   * O alvo do trigger "Agent" precisa existir, estar ativo e não ser o próprio
   * agente. Só é verificado quando o trigger está ligado e o alvo ou o estado
   * mudou: arquivar o alvo depois não trava edições não relacionadas.
   */
  private async assertValidTarget(
    draft: AgentDraft,
    current?: StoredAgent,
  ): Promise<void> {
    const { enabled, targetAgentId } = draft.triggers.agent;
    if (!enabled || targetAgentId === null) {
      return;
    }
    if (
      current &&
      current.triggers.agent.enabled &&
      current.triggers.agent.targetAgentId === targetAgentId
    ) {
      return;
    }
    const path = 'triggers.agent.targetAgentId';
    if (current?.id === targetAgentId) {
      throw new AgentValidationError([
        { path, message: 'um agente não pode disparar a si mesmo' },
      ]);
    }
    const target = await this.repository.findById(targetAgentId);
    if (!target || target.status !== 'active') {
      throw new AgentValidationError([
        { path, message: 'escolha um agente ativo para disparar' },
      ]);
    }
  }

  /**
   * As coleções novas da versão precisam existir (spec 005, RF21). As que já
   * estavam na versão atual não são reconferidas: excluir uma coleção depois
   * não trava edições não relacionadas (a tool ignora as que sumiram).
   */
  private async assertValidCollections(
    draft: AgentDraft,
    current?: StoredAgent,
  ): Promise<void> {
    const known = new Set(current?.knowledgeCollectionIds ?? []);
    const added = draft.knowledgeCollectionIds.filter((id) => !known.has(id));
    if (added.length === 0) {
      return;
    }
    const existing = new Set(await this.knowledge.existingCollectionIds(added));
    const missing = added.filter((id) => !existing.has(id));
    if (missing.length > 0) {
      throw new AgentValidationError([
        {
          path: 'knowledgeCollectionIds',
          message: `coleção não encontrada: ${missing.join(', ')}`,
        },
      ]);
    }
  }

  private async getStored(id: string): Promise<StoredAgent> {
    const agent = await this.repository.findById(id);
    if (!agent) {
      throw new AgentNotFoundError(id);
    }
    return agent;
  }

  private withRunnable(agent: StoredAgent): Agent {
    return {
      ...agent,
      runnable: runnableFor(agent, (provider) =>
        this.providerKeys.has(provider),
      ),
    };
  }
}
