import {
  AgentArchivedError,
  AgentNameConflictError,
  AgentNotFoundError,
  AgentValidationError,
} from '../../../agent.errors.js';
import { toHttp } from './agent-errors.filter.js';
import { createAgentSchema } from './dto/agent-request.dto.js';
import { toValidationIssues } from './validation.js';

describe('AgentErrorsFilter (toHttp)', () => {
  it('traduz validação para 400 com issues', () => {
    const result = toHttp(
      new AgentValidationError([
        {
          path: 'triggers.cron.expression',
          message: 'expressão cron inválida',
        },
      ]),
    );
    expect(result).toEqual({
      status: 400,
      body: {
        statusCode: 400,
        error: 'Bad Request',
        message: ['triggers.cron.expression: expressão cron inválida'],
        issues: [
          {
            path: 'triggers.cron.expression',
            message: 'expressão cron inválida',
          },
        ],
      },
    });
  });

  it('traduz não encontrado para 404 e conflitos para 409', () => {
    expect(toHttp(new AgentNotFoundError('x')).status).toBe(404);
    expect(toHttp(new AgentNameConflictError()).status).toBe(409);
    expect(toHttp(new AgentArchivedError('x')).status).toBe(409);
  });
});

describe('toValidationIssues', () => {
  it('usa notação de ponto e expande chaves desconhecidas', () => {
    const result = createAgentSchema.safeParse({
      name: '',
      instructions: 'x',
      model: 'openai/gpt-5.6-luna',
      triggers: { webhook: {} },
    });
    expect(result.success).toBe(false);
    const issues = toValidationIssues(result.error!.issues);
    expect(issues.map((i) => i.path)).toEqual(['name', 'triggers.webhook']);
  });

  it('prefixa o nome do parâmetro', () => {
    expect(
      toValidationIssues([{ message: 'inválido', path: [] }], 'id'),
    ).toEqual([{ path: 'id', message: 'inválido' }]);
  });
});
