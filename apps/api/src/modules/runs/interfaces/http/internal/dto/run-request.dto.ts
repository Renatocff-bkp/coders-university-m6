import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import { MAX_INPUT_LENGTH } from '../../../../run.rules.js';

export {
  agentIdSchema,
  pageQuerySchema,
  type PageQueryDto,
} from '../../../../../agents/interfaces/http/internal/dto/agent-request.dto.js';

export const createRunSchema = z
  .strictObject({
    input: z.string().trim().max(MAX_INPUT_LENGTH).optional().meta({
      description:
        'Entrada da execução. Vazia ou ausente usa a mensagem padrão.',
      example: 'Resuma os PRs abertos hoje.',
    }),
  })
  .meta({ id: 'CreateRun' })
  // Corpo ausente é o mesmo que `{}` (RF6).
  .optional();

export const runIdSchema = z.uuid();

export type CreateRunDto = z.infer<typeof createRunSchema>;
