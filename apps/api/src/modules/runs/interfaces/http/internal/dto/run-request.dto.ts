import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import { MAX_QUESTIONS_PER_ROUND } from '../../../../../../shared/agent-loop/index.js';
import { MAX_INPUT_LENGTH } from '../../../../run.rules.js';
import { APPROVAL_DECISIONS } from '../../../../run.types.js';

/** Limite do comentário de quem revisa o plano (spec 007). */
export const MAX_APPROVAL_FEEDBACK_LENGTH = 2_000;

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

export const approvalRunSchema = z
  .strictObject({
    decision: z.enum(APPROVAL_DECISIONS).meta({
      description:
        'approve: executa com as ferramentas; revise: o agente refaz o plano com o comentário; cancel: encerra a execução',
    }),
    feedback: z
      .string()
      .trim()
      .max(MAX_APPROVAL_FEEDBACK_LENGTH)
      .nullable()
      .optional()
      .meta({
        description:
          'Comentário de quem revisou: obrigatório em revise, opcional em cancel',
        example: 'Não apague arquivos; só liste.',
      }),
  })
  .refine(
    (body) => body.decision !== 'revise' || (body.feedback ?? '').length > 0,
    {
      path: ['feedback'],
      message: 'Escreva o que precisa mudar no plano.',
    },
  )
  .meta({ id: 'ApprovalRun' });

export type ApprovalRunDto = z.infer<typeof approvalRunSchema>;

export type CreateRunDto = z.infer<typeof createRunSchema>;
