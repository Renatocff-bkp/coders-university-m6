import { describe, expect, it } from 'vitest';

import {
  legacyModelAgent,
  pausedScheduleAgent,
  scheduledAgent,
} from '../../test/fixtures/agents';
import {
  agentToFormValues,
  toCreateRequest,
  toUpdateRequest,
} from './form-values';
import type { AgentFormValues } from './types';

const base: AgentFormValues = {
  name: '  Novo  ',
  description: '  Faz coisas  ',
  instructions: 'Instruções',
  model: 'openai/gpt-5.6-luna',
  endpointEnabled: true,
  cronEnabled: false,
  cronExpression: '0 9 * * *',
  cronTimezone: 'America/Sao_Paulo',
};

describe('toCreateRequest', () => {
  it('aplica trim e não envia o fuso com a agenda desligada', () => {
    expect(toCreateRequest(base)).toEqual({
      name: 'Novo',
      description: 'Faz coisas',
      instructions: 'Instruções',
      model: 'openai/gpt-5.6-luna',
      triggers: { endpoint: { enabled: true }, cron: { enabled: false } },
    });
  });

  it('envia expressão e fuso com a agenda ligada', () => {
    const body = toCreateRequest({
      ...base,
      cronEnabled: true,
      cronExpression: ' 0 9 * * 1-5 ',
    });
    expect(body.triggers?.cron).toEqual({
      enabled: true,
      expression: '0 9 * * 1-5',
      timezone: 'America/Sao_Paulo',
    });
  });

  it('omite a descrição vazia', () => {
    expect(toCreateRequest({ ...base, description: '   ' })).not.toHaveProperty(
      'description',
    );
  });
});

describe('toUpdateRequest', () => {
  it('envia só os campos alterados (CA11)', () => {
    const values = {
      ...agentToFormValues(scheduledAgent),
      instructions: 'Novas instruções',
    };
    expect(toUpdateRequest(scheduledAgent, values)).toEqual({
      instructions: 'Novas instruções',
    });
  });

  it('não envia diferenças só de espaço no nome', () => {
    const values = {
      ...agentToFormValues(scheduledAgent),
      name: `  ${scheduledAgent.name} `,
    };
    expect(toUpdateRequest(scheduledAgent, values)).toEqual({});
  });

  it('desligar a agenda envia só { enabled: false } (CA24)', () => {
    const values = { ...agentToFormValues(scheduledAgent), cronEnabled: false };
    expect(toUpdateRequest(scheduledAgent, values)).toEqual({
      triggers: { cron: { enabled: false } },
    });
  });

  it('religar a agenda mantém expressão e fuso salvos', () => {
    const values = agentToFormValues(pausedScheduleAgent);
    expect(values.cronExpression).toBe('30 2 * * *');
    expect(values.cronTimezone).toBe('Europe/Lisbon');
    expect(
      toUpdateRequest(pausedScheduleAgent, { ...values, cronEnabled: true }),
    ).toEqual({
      triggers: { cron: { enabled: true } },
    });
  });

  it('modelo fora da lista abre vazio no formulário', () => {
    expect(agentToFormValues(legacyModelAgent).model).toBe('');
  });
});
