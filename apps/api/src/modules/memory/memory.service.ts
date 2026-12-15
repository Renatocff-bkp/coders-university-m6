import { Inject, Injectable, Logger } from '@nestjs/common';

import type { AgentMemory, MemoryItem } from '../../shared/agent-loop/index.js';
import { AgentsService } from '../agents/agents.service.js';
import type { PageQuery } from '../agents/agent.types.js';
import { MEMORY_CONFIG } from './memory.config.js';
import { MemoryNotFoundError } from './memory.errors.js';
import { MemoryRepository } from './memory.repository.js';
import { checkContent, cutRecent, parseMemoryId } from './memory.rules.js';
import type {
  MemoryConfig,
  MemoryPage,
  MemorySource,
  RunMemory,
} from './memory.types.js';

/**
 * Memória de longo prazo dos agentes (spec 004). Conteúdo de memória nunca é
 * logado: só ids e contagens (RNF2).
 */
@Injectable()
export class MemoryService {
  private readonly logger = new Logger(MemoryService.name);

  constructor(
    private readonly repository: MemoryRepository,
    private readonly agents: AgentsService,
    @Inject(MEMORY_CONFIG) private readonly config: MemoryConfig,
  ) {}

  /** Lista as memórias do agente (também de arquivados, RF17). */
  async list(agentId: string, page: PageQuery): Promise<MemoryPage> {
    await this.agents.get(agentId);
    return this.repository.list(agentId, page);
  }

  /** Esquece uma memória do agente (RF18). */
  async remove(agentId: string, memoryId: string): Promise<void> {
    await this.agents.get(agentId);
    if (!(await this.repository.delete(agentId, memoryId))) {
      throw new MemoryNotFoundError();
    }
    this.logger.log({ msg: 'memory.forgotten', agentId, memoryId });
  }

  /** Memórias gravadas por uma Run (RF19). */
  listByRun(runId: string): Promise<RunMemory[]> {
    return this.repository.listByRun(runId);
  }

  /**
   * Carrega as recentes (RF7) e devolve a memória do agente presa a esta Run:
   * o agente vem do contexto, nunca do que o modelo informa (D6).
   */
  async forAgent(agentId: string, source: MemorySource): Promise<AgentMemory> {
    const [recent, total] = await Promise.all([
      this.repository.recent(agentId, this.config.recentLimit),
      this.repository.count(agentId),
    ]);
    const items = cutRecent(
      recent,
      this.config.recentLimit,
      this.config.recentChars,
    );
    this.logger.log({
      msg: 'memory.loaded',
      agentId,
      runId: source.runId,
      loaded: items.length,
      total,
    });
    return {
      items,
      total,
      save: async (raw) => {
        const checked = checkContent(raw);
        if (!checked.ok) return { ok: false, error: checked.error };
        const result = await this.repository.save(
          agentId,
          checked.content,
          source,
          this.config.maxItems,
        );
        if (result.kind === 'limit') {
          return {
            ok: false,
            error: `O agente já tem ${this.config.maxItems} memórias: apague alguma com memory_forget antes de guardar outra.`,
          };
        }
        this.logger.log({
          msg: 'memory.saved',
          agentId,
          runId: source.runId,
          memoryId: result.id,
          duplicate: result.duplicate,
        });
        return {
          ok: true,
          value: { id: result.id, duplicate: result.duplicate },
        };
      },
      search: async (query, limit) => {
        const found = await this.repository.search(agentId, query, limit);
        return { ok: true, value: found satisfies MemoryItem[] };
      },
      forget: async (raw) => {
        const parsed = parseMemoryId(raw);
        const notFound = {
          ok: false as const,
          error: 'Memória não encontrada.',
        };
        if (!parsed) return notFound;
        const resolved = await this.repository.resolve(agentId, parsed);
        if (resolved.kind === 'missing') return notFound;
        if (resolved.kind === 'ambiguous') {
          return {
            ok: false,
            error: 'Mais de uma memória começa com esse id: use o id completo.',
          };
        }
        if (!(await this.repository.delete(agentId, resolved.id))) {
          return notFound;
        }
        this.logger.log({
          msg: 'memory.forgotten',
          agentId,
          runId: source.runId,
          memoryId: resolved.id,
        });
        return { ok: true, value: { id: resolved.id } };
      },
    };
  }
}
