import {
  isEmptyUpdate,
  isValidCronExpression,
  isValidTimezone,
  mergeUpdate,
  resolveCreate,
  validateDraft,
} from './agent.rules.js';
import type { Agent } from './agent.types.js';

const baseInput = {
  name: 'Resumidor',
  instructions: 'Resuma.',
  model: 'anthropic/claude-sonnet-5-5',
};

const savedAgent: Agent = {
  id: '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
  name: 'Resumidor',
  description: 'desc',
  status: 'active',
  instructions: 'Resuma.',
  model: 'anthropic/claude-sonnet-5-5',
  triggers: {
    endpoint: { enabled: true },
    cron: { enabled: false, expression: null, timezone: 'UTC' },
  },
  createdAt: new Date('2026-12-05T12:00:00Z'),
  updatedAt: new Date('2026-12-05T12:00:00Z'),
  archivedAt: null,
};

describe('agent.rules', () => {
  describe('resolveCreate', () => {
    it('aplica os padrões de description e triggers', () => {
      expect(resolveCreate(baseInput)).toEqual({
        ...baseInput,
        description: '',
        triggers: {
          endpoint: { enabled: true },
          cron: { enabled: false, expression: null, timezone: 'UTC' },
        },
      });
    });

    it('faz trim da expressão cron', () => {
      const draft = resolveCreate({
        ...baseInput,
        triggers: { cron: { expression: ' 0 9 * * 1-5 ' } },
      });
      expect(draft.triggers.cron.expression).toBe('0 9 * * 1-5');
    });
  });

  describe('isValidCronExpression', () => {
    it.each(['0 9 * * 1-5', '*/5 * * * *', '0 0 1 1 *'])('aceita %s', (e) =>
      expect(isValidCronExpression(e)).toBe(true),
    );
    it.each(['61 * * * *', '0 0 9 * * 1', '* * * *', '', 'abc'])(
      'rejeita "%s"',
      (e) => expect(isValidCronExpression(e)).toBe(false),
    );
  });

  describe('isValidTimezone', () => {
    it('aceita IANA e UTC, rejeita o resto', () => {
      expect(isValidTimezone('America/Sao_Paulo')).toBe(true);
      expect(isValidTimezone('UTC')).toBe(true);
      expect(isValidTimezone('Marte/Olympus')).toBe(false);
    });
  });

  describe('validateDraft', () => {
    it('não acusa nada num rascunho válido', () => {
      expect(validateDraft(resolveCreate(baseInput))).toEqual([]);
    });

    it('rejeita modelo fora da lista', () => {
      const issues = validateDraft(
        resolveCreate({ ...baseInput, model: 'openai/gpt-4o' }),
      );
      expect(issues).toEqual([
        { path: 'model', message: 'modelo não permitido' },
      ]);
    });

    it('exige expressão com o cron habilitado', () => {
      const issues = validateDraft(
        resolveCreate({ ...baseInput, triggers: { cron: { enabled: true } } }),
      );
      expect(issues.map((i) => i.path)).toEqual(['triggers.cron.expression']);
    });

    it('valida expressão e timezone mesmo com o cron desligado', () => {
      const issues = validateDraft(
        resolveCreate({
          ...baseInput,
          triggers: {
            cron: { enabled: false, expression: '61 * * * *', timezone: 'X/Y' },
          },
        }),
      );
      expect(issues.map((i) => i.path)).toEqual([
        'triggers.cron.expression',
        'triggers.cron.timezone',
      ]);
    });
  });

  describe('mergeUpdate', () => {
    it('mantém o que não foi enviado', () => {
      const draft = mergeUpdate(savedAgent, {
        triggers: { endpoint: { enabled: false } },
      });
      expect(draft.triggers).toEqual({
        endpoint: { enabled: false },
        cron: savedAgent.triggers.cron,
      });
      expect(draft.instructions).toBe(savedAgent.instructions);
    });

    it('habilitar o cron sem expressão salva gera erro na validação', () => {
      const draft = mergeUpdate(savedAgent, {
        triggers: { cron: { enabled: true } },
      });
      expect(validateDraft(draft).map((i) => i.path)).toEqual([
        'triggers.cron.expression',
      ]);
    });

    it('modelo salvo que saiu da lista obriga a trocar', () => {
      const legacy = { ...savedAgent, model: 'openai/gpt-4o' };
      expect(
        validateDraft(mergeUpdate(legacy, { name: 'Outro' })),
      ).toHaveLength(1);
      expect(
        validateDraft(mergeUpdate(legacy, { model: 'openai/gpt-5.6' })),
      ).toEqual([]);
    });
  });

  it('isEmptyUpdate detecta body vazio', () => {
    expect(isEmptyUpdate({})).toBe(true);
    expect(isEmptyUpdate({ name: 'x' })).toBe(false);
  });
});
