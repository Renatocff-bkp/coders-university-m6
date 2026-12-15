import type { MemoryPage, MemoryRecord } from '../../../memory.types.js';
import type {
  MemoryPageResponse,
  MemoryResponse,
} from './dto/memory-response.dto.js';

export function presentMemory(memory: MemoryRecord): MemoryResponse {
  return {
    id: memory.id,
    content: memory.content,
    createdAt: memory.createdAt.toISOString(),
    updatedAt: memory.updatedAt.toISOString(),
    sourceRun: memory.sourceRunId ? { id: memory.sourceRunId } : null,
    sourceVersionNumber: memory.sourceVersionNumber,
  };
}

export function presentMemoryPage(page: MemoryPage): MemoryPageResponse {
  return {
    items: page.items.map(presentMemory),
    total: page.total,
    limit: page.limit,
    offset: page.offset,
  };
}
