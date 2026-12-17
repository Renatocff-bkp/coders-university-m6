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
  objective: '',
  temperature: '',
  executionMode: 'loop',
  model: 'openai/gpt-5.6-luna',
  memoryEnabled: true,
  endpointEnabled: true,
  cronEnabled: false,
  cronExpression: '0 9 * * *',
  cronTimezone: 'America/Sao_Paulo',
  tools: [],
  knowledgeCollectionIds: [],
  requiresApproval: false,
  agentTriggerEnabled: false,
  agentTriggerTargetId: '',
};

describe('memória (spec 004)', () => {
  it('na criação só envia memory quando desligada', () => {
    expect(toCreateRequest(base)).not.toHaveProperty('memory');
    expect(toCreateRequest({ ...base, memoryEnabled: false }).memory).toEqual({
      enabled: false,
    });
  });

  it('no PATCH envia só quando muda', () => {
    const agent = scheduledAgent;
    const values = agentToFormValues(agent);
    expect(values.memoryEnabled).toBe(true);
    expect(toUpdateRequest(agent, values)).toEqual({});
    expect(toUpdateRequest(agent, { ...values, memoryEnabled: false })).toEqual(
      { memory: { enabled: false } },
    );
  });
});

describe('aprovação (spec 007)', () => {
  it('na criação só envia requiresApproval quando ligada', () => {
    expect(toCreateRequest(base)).not.toHaveProperty('requiresApproval');
    expect(
      toCreateRequest({ ...base, requiresApproval: true }).requiresApproval,
    ).toBe(true);
  });

  it('no PATCH envia só quando muda', () => {
    const agent = scheduledAgent;
    const values = agentToFormValues(agent);
    expect(values.requiresApproval).toBe(false);
    expect(toUpdateRequest(agent, values)).toEqual({});
    expect(
      toUpdateRequest(agent, { ...values, requiresApproval: true }),
    ).toEqual({ requiresApproval: true });
  });
});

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

  it('objetivo: criação omite vazio; edição envia só quando muda, com trim', () => {
    expect(toCreateRequest(base)).not.toHaveProperty('objective');
    expect(
      toCreateRequest({ ...base, objective: '  Entregar 3 tópicos  ' })
        .objective,
    ).toBe('Entregar 3 tópicos');

    const values = agentToFormValues(scheduledAgent);
    expect(
      toUpdateRequest(scheduledAgent, { ...values, objective: '  ' }),
    ).toEqual({});
    expect(
      toUpdateRequest(scheduledAgent, { ...values, objective: ' Novo ' }),
    ).toEqual({ objective: 'Novo' });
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

describe('temperatura e modo de execução', () => {
  it('cria com temperatura (vírgula ou ponto) e só envia o modo se não for loop', () => {
    expect(toCreateRequest({ ...base, temperature: ' 0,75 ' })).toMatchObject({
      temperature: 0.75,
    });
    expect(toCreateRequest(base)).not.toHaveProperty('temperature');
    expect(toCreateRequest(base)).not.toHaveProperty('executionMode');
    expect(
      toCreateRequest({ ...base, executionMode: 'single_shot' }),
    ).toMatchObject({ executionMode: 'single_shot' });
  });

  it('edição: vazio volta ao padrão (null) e o mesmo valor não é enviado', () => {
    const agent = { ...scheduledAgent, temperature: 0.7 };
    const values = agentToFormValues(agent);
    expect(values.temperature).toBe('0,7');
    expect(toUpdateRequest(agent, values)).toEqual({});
    expect(toUpdateRequest(agent, { ...values, temperature: '0.7' })).toEqual(
      {},
    );
    expect(toUpdateRequest(agent, { ...values, temperature: '' })).toEqual({
      temperature: null,
    });
    expect(
      toUpdateRequest(agent, { ...values, executionMode: 'single_shot' }),
    ).toEqual({ executionMode: 'single_shot' });
  });
});
