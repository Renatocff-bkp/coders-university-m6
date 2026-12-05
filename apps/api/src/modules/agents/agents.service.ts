import { Injectable } from '@nestjs/common';

import {
  AgentRegistry,
  type RuntimeAgent,
} from '../../shared/mastra/agent.registry.js';

import {
  AgentArchivedError,
  AgentNotFoundError,
  AgentValidationError,
} from './agent.errors.js';
import {
  assertValidDraft,
  isEmptyUpdate,
  mergeUpdate,
  resolveCreate,
} from './agent.rules.js';
import type {
  Agent,
  AgentPage,
  CreateAgentInput,
  ListAgentsQuery,
  UpdateAgentInput,
} from './agent.types.js';
import { AgentsRepository } from './agents.repository.js';

/** Casos de uso de agentes. Independente da interface (HTTP interna ou pública). */
@Injectable()
export class AgentsService {
  constructor(
    private readonly repository: AgentsRepository,
    private readonly registry: AgentRegistry,
  ) {}

  async create(input: CreateAgentInput): Promise<Agent> {
    const draft = resolveCreate(input);
    assertValidDraft(draft);
    return this.repository.create(draft);
  }

  list(query: ListAgentsQuery): Promise<AgentPage> {
    return this.repository.list(query);
  }

  async get(id: string): Promise<Agent> {
    const agent = await this.repository.findById(id);
    if (!agent) {
      throw new AgentNotFoundError(id);
    }
    return agent;
  }

  async update(id: string, input: UpdateAgentInput): Promise<Agent> {
    if (isEmptyUpdate(input)) {
      throw new AgentValidationError([
        { path: '', message: 'informe ao menos um campo para editar' },
      ]);
    }
    const current = await this.get(id);
    if (current.status === 'archived') {
      throw new AgentArchivedError(id);
    }
    const draft = mergeUpdate(current, input);
    assertValidDraft(draft);

    const updated = await this.repository.update(id, draft);
    if (!updated) {
      // Arquivado entre a leitura e a escrita.
      throw new AgentArchivedError(id);
    }
    return updated;
  }

  /** Soft delete idempotente. Também tira o agente do registro da Mastra. */
  async archive(id: string): Promise<void> {
    const current = await this.get(id);
    if (current.status === 'active') {
      await this.repository.archive(id);
    }
    this.registry.evict(id);
  }

  /**
   * Agente da Mastra montado a partir do estado salvo, registrado na instância
   * `Mastra` do processo. Ponto de entrada da execução (spec 002); não executa.
   */
  async runtimeAgent(id: string): Promise<RuntimeAgent> {
    const agent = await this.get(id);
    if (agent.status === 'archived') {
      this.registry.evict(id);
      throw new AgentArchivedError(id);
    }
    return this.registry.resolve(agent);
  }
}
