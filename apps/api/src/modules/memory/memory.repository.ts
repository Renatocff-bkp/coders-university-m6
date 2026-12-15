import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, sql } from 'drizzle-orm';

import {
  DATABASE,
  type Database,
} from '../../shared/database/database.module.js';
import { agentMemories, agentVersions } from '../../shared/database/schema.js';
import type { PageQuery } from '../agents/agent.types.js';
import type {
  MemoryPage,
  MemoryRecord,
  MemorySource,
  ResolveResult,
  RunMemory,
  SaveResult,
} from './memory.types.js';

/**
 * Persistência das memórias de longo prazo. Toda consulta filtra por
 * `agent_id` (isolamento entre agentes, RNF1): o id da memória sozinho nunca
 * basta para ler, buscar ou apagar.
 */
@Injectable()
export class MemoryRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Grava, ou só renova (`updated_at`) quando já existe o mesmo conteúdo
   * (RF3). Recusa gravar novo quando o agente está no limite (RF4).
   */
  async save(
    agentId: string,
    content: string,
    source: MemorySource,
    maxItems: number,
  ): Promise<SaveResult> {
    return this.db.transaction(async (tx) => {
      const key = sql`lower(btrim(${content}))`;
      const [existing] = await tx
        .update(agentMemories)
        .set({ updatedAt: new Date() })
        .where(
          and(
            eq(agentMemories.agentId, agentId),
            sql`${agentMemories.contentKey} = ${key}`,
          ),
        )
        .returning({ id: agentMemories.id });
      if (existing) {
        return { kind: 'saved', id: existing.id, duplicate: true };
      }
      const [{ total }] = await tx
        .select({ total: count() })
        .from(agentMemories)
        .where(eq(agentMemories.agentId, agentId));
      if (total >= maxItems) {
        return { kind: 'limit' };
      }
      // Duas Runs gravando o mesmo texto ao mesmo tempo: o índice único decide.
      const [row] = await tx
        .insert(agentMemories)
        .values({
          agentId,
          content,
          sourceRunId: source.runId,
          sourceVersionId: source.versionId,
        })
        .onConflictDoUpdate({
          target: [agentMemories.agentId, agentMemories.contentKey],
          set: { updatedAt: new Date() },
        })
        .returning({
          id: agentMemories.id,
          inserted: sql<boolean>`(xmax = 0)`,
        });
      return { kind: 'saved', id: row.id, duplicate: !row.inserted };
    });
  }

  /** As mais recentes do agente (mais nova primeiro). */
  async recent(
    agentId: string,
    limit: number,
  ): Promise<{ id: string; content: string; createdAt: Date }[]> {
    return this.db
      .select({
        id: agentMemories.id,
        content: agentMemories.content,
        createdAt: agentMemories.createdAt,
      })
      .from(agentMemories)
      .where(eq(agentMemories.agentId, agentId))
      .orderBy(desc(agentMemories.createdAt), desc(agentMemories.id))
      .limit(limit);
  }

  async count(agentId: string): Promise<number> {
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(agentMemories)
      .where(eq(agentMemories.agentId, agentId));
    return total;
  }

  /** Busca textual em português, por relevância e depois por recência. */
  async search(
    agentId: string,
    query: string,
    limit: number,
  ): Promise<{ id: string; content: string; createdAt: Date }[]> {
    const tsquery = sql`websearch_to_tsquery('portuguese', ${query})`;
    return this.db
      .select({
        id: agentMemories.id,
        content: agentMemories.content,
        createdAt: agentMemories.createdAt,
      })
      .from(agentMemories)
      .where(
        and(
          eq(agentMemories.agentId, agentId),
          sql`${agentMemories.search} @@ ${tsquery}`,
        ),
      )
      .orderBy(
        desc(sql`ts_rank(${agentMemories.search}, ${tsquery})`),
        desc(agentMemories.createdAt),
        desc(agentMemories.id),
      )
      .limit(limit);
  }

  /** Resolve um uuid completo ou um prefixo, só entre as memórias do agente. */
  async resolve(
    agentId: string,
    id: { kind: 'uuid'; id: string } | { kind: 'prefix'; prefix: string },
  ): Promise<ResolveResult> {
    const where =
      id.kind === 'uuid'
        ? and(eq(agentMemories.agentId, agentId), eq(agentMemories.id, id.id))
        : and(
            eq(agentMemories.agentId, agentId),
            sql`replace(${agentMemories.id}::text, '-', '') like ${`${id.prefix}%`}`,
          );
    const rows = await this.db
      .select({ id: agentMemories.id })
      .from(agentMemories)
      .where(where)
      .limit(2);
    if (rows.length === 0) return { kind: 'missing' };
    if (rows.length > 1) return { kind: 'ambiguous' };
    return { kind: 'found', id: rows[0].id };
  }

  /** Apaga uma memória do agente; `false` se não existe (ou é de outro). */
  async delete(agentId: string, memoryId: string): Promise<boolean> {
    const rows = await this.db
      .delete(agentMemories)
      .where(
        and(eq(agentMemories.agentId, agentId), eq(agentMemories.id, memoryId)),
      )
      .returning({ id: agentMemories.id });
    return rows.length > 0;
  }

  async list(agentId: string, page: PageQuery): Promise<MemoryPage> {
    const where = eq(agentMemories.agentId, agentId);
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({
          memory: agentMemories,
          versionNumber: agentVersions.number,
        })
        .from(agentMemories)
        .leftJoin(
          agentVersions,
          eq(agentVersions.id, agentMemories.sourceVersionId),
        )
        .where(where)
        .orderBy(desc(agentMemories.createdAt), desc(agentMemories.id))
        .limit(page.limit)
        .offset(page.offset),
      this.db.select({ total: count() }).from(agentMemories).where(where),
    ]);
    return {
      items: rows.map(({ memory, versionNumber }): MemoryRecord => ({
        id: memory.id,
        agentId: memory.agentId,
        content: memory.content,
        createdAt: memory.createdAt,
        updatedAt: memory.updatedAt,
        sourceRunId: memory.sourceRunId,
        sourceVersionNumber: versionNumber,
      })),
      total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  /** Memórias gravadas por uma Run, ainda existentes (mais nova primeiro). */
  async listByRun(runId: string): Promise<RunMemory[]> {
    return this.db
      .select({ id: agentMemories.id, content: agentMemories.content })
      .from(agentMemories)
      .where(eq(agentMemories.sourceRunId, runId))
      .orderBy(desc(agentMemories.createdAt), desc(agentMemories.id));
  }
}
