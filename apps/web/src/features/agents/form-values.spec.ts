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
  tools: [],
  agentTriggerEnabled: false,
  agentTriggerTargetId: '',
};

describe('toCreateRequest', () => {
  it('aplica trim e não envia o fuso com a agenda desligada', () => {
    expect(toCreateRequest(base)).toEqual({
      name: 'Novo',
      description: 'Faz coisas',
      instructions: 'Instruções',
      model: 'openai/gpt-5.6-luna',
      tools: [],
      triggers: {
        endpoint: { enabled: true },
        agent: { enabled: false },
        cron: { enabled: false },
      },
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

describe('tools e trigger Agent', () => {
  const targetId = '00000000-0000-4000-8000-000000000777';

  it('cria com as tools na ordem do catálogo e o alvo escolhido', () => {
    const body = toCreateRequest({
      ...base,
      tools: ['shell', 'cursor'],
      agentTriggerEnabled: true,
      agentTriggerTargetId: targetId,
    });
    expect(body.tools).toEqual(['cursor', 'shell']);
    expect(body.triggers?.agent).toEqual({
      enabled: true,
      targetAgentId: targetId,
    });
  });

  it('edição envia tools só quando mudam', () => {
    const values = agentToFormValues(scheduledAgent);
    expect(toUpdateRequest(scheduledAgent, values)).toEqual({});
    expect(
      toUpdateRequest(scheduledAgent, { ...values, tools: ['google_search'] }),
    ).toEqual({ tools: ['google_search'] });
  });

  it('ligar o trigger Agent envia enabled e o alvo; desligar preserva o alvo', () => {
    const values = agentToFormValues(scheduledAgent);
    expect(
      toUpdateRequest(scheduledAgent, {
        ...values,
        agentTriggerEnabled: true,
        agentTriggerTargetId: targetId,
      }),
    ).toEqual({
      triggers: { agent: { enabled: true, targetAgentId: targetId } },
    });

    const chained = {
      ...scheduledAgent,
      triggers: {
        ...scheduledAgent.triggers,
        agent: { enabled: true, targetAgentId: targetId, target: null },
      },
    };
    expect(
      toUpdateRequest(chained, {
        ...agentToFormValues(chained),
        agentTriggerEnabled: false,
      }),
    ).toEqual({ triggers: { agent: { enabled: false } } });
  });
});
