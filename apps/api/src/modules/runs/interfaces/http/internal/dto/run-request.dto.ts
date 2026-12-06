import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import { MAX_QUESTIONS_PER_ROUND } from '../../../../../../shared/agent-loop/index.js';
import { MAX_INPUT_LENGTH } from '../../../../run.rules.js';

/** Limite de uma resposta do usuário a uma pergunta do agente. */
export const MAX_ANSWER_LENGTH = 2_000;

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

export const answerRunSchema = z
  .strictObject({
    answers: z
      .array(z.string().max(MAX_ANSWER_LENGTH))
      .min(1)
      .max(MAX_QUESTIONS_PER_ROUND)
      .meta({
        description:
          'Uma resposta por pergunta pendente, na ordem: a opção escolhida ou um texto livre',
        example: ['PostgreSQL', 'Somente agentes ativos'],
      }),
  })
  .meta({ id: 'AnswerRun' });

export type AnswerRunDto = z.infer<typeof answerRunSchema>;

export type CreateRunDto = z.infer<typeof createRunSchema>;
