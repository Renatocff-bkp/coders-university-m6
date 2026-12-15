import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';

export {
  agentIdSchema,
  pageQuerySchema,
  type PageQueryDto,
} from '../../../../../agents/interfaces/http/internal/dto/agent-request.dto.js';

export const memoryIdSchema = z.uuid();
