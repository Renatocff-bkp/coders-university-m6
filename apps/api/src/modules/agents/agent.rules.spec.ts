import {
  createsNewVersion,
  isEmptyUpdate,
  isValidCronExpression,
  isValidTimezone,
  mergeUpdate,
  resolveCreate,
  runnableFor,
  validateDraft,
} from './agent.rules.js';
import type { StoredAgent } from './agent.types.js';

const baseInput = {
  name: 'Resumidor',
  instructions: 'Resuma.',
  model: 'anthropic/claude-sonnet-5-5',
};

const savedAgent: StoredAgent = {
  id: '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
  name: 'Resumidor',
  description: 'desc',
  status: 'active',
  instructions: 'Resuma.',
  model: 'anthropic/claude-sonnet-5-5',
  currentVersion: 1,
  tools: [],
  objective: '',
  temperature: null,
  executionMode: 'loop',
  knowledgeCollectionIds: [],
  requiresApproval: false,
  currentVersionId: '11111111-1111-4111-8111-111111111111',
  memory: { enabled: true },
  triggers: {
    endpoint: { enabled: true },
    cron: { enabled: false, expression: null, timezone: 'UTC' },
    agent: { enabled: false, targetAgentId: null, target: null },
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
        tools: [],
        objective: '',
        temperature: null,
        executionMode: 'loop',
        knowledgeCollectionIds: [],
        requiresApproval: false,
        memory: { enabled: true },
        triggers: {
          endpoint: { enabled: true },
          cron: { enabled: false, expression: null, timezone: 'UTC' },
          agent: { enabled: false, targetAgentId: null },
        },
      });
    });

    it('memória nasce ligada e pode nascer desligada', () => {
      expect(resolveCreate(baseInput).memory).toEqual({ enabled: true });
      expect(
        resolveCreate({ ...baseInput, memory: { enabled: false } }).memory,
      ).toEqual({ enabled: false });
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
        agent: { enabled: false, targetAgentId: null },
      });
      expect(draft.instructions).toBe(savedAgent.instructions);
    });

    it('memory.enabled é mesclado e o resto da memória fica como estava', () => {
      expect(mergeUpdate(savedAgent, { name: 'Outro' }).memory).toEqual({
        enabled: true,
      });
      expect(
        mergeUpdate(savedAgent, { memory: { enabled: false } }).memory,
      ).toEqual({ enabled: false });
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
        validateDraft(mergeUpdate(legacy, { model: 'openai/gpt-5.6-luna' })),
      ).toEqual([]);
    });
  });

  it('isEmptyUpdate detecta body vazio', () => {
    expect(isEmptyUpdate({})).toBe(true);
    expect(isEmptyUpdate({ name: 'x' })).toBe(false);
  });

  describe('createsNewVersion (spec 002, D3)', () => {
    it('versiona quando mudam as instruções ou o modelo', () => {
      expect(
        createsNewVersion(savedAgent, {
          ...savedAgent,
          instructions: 'Outra.',
        }),
      ).toBe(true);
      expect(
        createsNewVersion(savedAgent, {
          ...savedAgent,
          model: 'openai/gpt-5.5',
        }),
      ).toBe(true);
    });

    it('não versiona com os mesmos valores ou só espaços nas pontas', () => {
      expect(createsNewVersion(savedAgent, savedAgent)).toBe(false);
      expect(
        createsNewVersion(savedAgent, {
          ...savedAgent,
          instructions: `  ${savedAgent.instructions}\n`,
        }),
      ).toBe(false);
    });
  });

  describe('runnableFor (spec 002, RF4)', () => {
    const withKey = () => true;
    const withoutKey = () => false;

    it('executável quando ativo, manual ligado, modelo permitido e chave', () => {
      expect(runnableFor(savedAgent, withKey)).toEqual({
        manual: true,
        reason: null,
      });
    });

    it('aplica a ordem de precedência dos motivos', () => {
      const everythingWrong = {
        ...savedAgent,
        status: 'archived' as const,
        model: 'openai/gpt-4o',
        triggers: {
          ...savedAgent.triggers,
          endpoint: { enabled: false },
        },
      };
      expect(runnableFor(everythingWrong, withoutKey).reason).toBe('archived');
      expect(
        runnableFor({ ...everythingWrong, status: 'active' }, withoutKey)
          .reason,
      ).toBe('endpoint_disabled');
      expect(
        runnableFor({ ...savedAgent, model: 'openai/gpt-4o' }, withoutKey)
          .reason,
      ).toBe('model_not_allowed');
      expect(runnableFor(savedAgent, withoutKey).reason).toBe(
        'provider_key_missing',
      );
    });

    it('consulta a chave do provedor do modelo', () => {
      const hasKey = vi.fn((provider: string) => provider === 'openai');
      expect(
        runnableFor({ ...savedAgent, model: 'openai/gpt-5.5' }, hasKey).manual,
      ).toBe(true);
      expect(runnableFor(savedAgent, hasKey).manual).toBe(false);
      expect(hasKey).toHaveBeenCalledWith('anthropic');
    });
  });
});

describe('tools e trigger Agent', () => {
  it('normaliza as tools e recusa ids fora do catálogo', () => {
    const draft = resolveCreate({
      ...baseInput,
      tools: ['shell', 'cursor', 'shell'],
    });
    expect(draft.tools).toEqual(['cursor', 'shell']);
    expect(
      validateDraft(resolveCreate({ ...baseInput, tools: ['ftp'] })).map(
        (i) => i.path,
      ),
    ).toEqual(['tools']);
  });

  it('mudar as tools cria nova versão; reordenar não', () => {
    const withTools = { ...savedAgent, tools: ['cursor', 'shell'] };
    expect(
      createsNewVersion(withTools, {
        ...withTools,
        tools: ['shell', 'cursor'],
      }),
    ).toBe(false);
    expect(
      createsNewVersion(withTools, { ...withTools, tools: ['cursor'] }),
    ).toBe(true);
  });

  it('trigger Agent ligado exige o agente alvo', () => {
    const draft = resolveCreate({
      ...baseInput,
      triggers: { agent: { enabled: true } },
    });
    expect(validateDraft(draft).map((i) => i.path)).toEqual([
      'triggers.agent.targetAgentId',
    ]);
  });

  it('mergeUpdate aceita null para limpar o alvo e preserva o resto', () => {
    const chained = {
      ...savedAgent,
      triggers: {
        ...savedAgent.triggers,
        agent: {
          enabled: false,
          targetAgentId: '22222222-2222-4222-8222-222222222222',
          target: null,
        },
      },
    };
    expect(mergeUpdate(chained, { name: 'x' }).triggers.agent).toEqual({
      enabled: false,
      targetAgentId: '22222222-2222-4222-8222-222222222222',
    });
    expect(
      mergeUpdate(chained, { triggers: { agent: { targetAgentId: null } } })
        .triggers.agent.targetAgentId,
    ).toBeNull();
  });
});

describe('temperatura e modo de execução', () => {
  it('padrões: temperatura do provedor e loop', () => {
    expect(resolveCreate(baseInput)).toMatchObject({
      temperature: null,
      executionMode: 'loop',
    });
    expect(
      resolveCreate({
        ...baseInput,
        temperature: 0.7,
        executionMode: 'single_shot',
      }),
    ).toMatchObject({ temperature: 0.7, executionMode: 'single_shot' });
  });

  it('edição mantém o que não veio e null volta ao padrão', () => {
    const tuned = { ...savedAgent, temperature: 0.3 };
    expect(mergeUpdate(tuned, { name: 'Outro' })).toMatchObject({
      temperature: 0.3,
      executionMode: 'loop',
    });
    expect(mergeUpdate(tuned, { temperature: null }).temperature).toBeNull();
  });

  it('CA16: ligar ou desligar a memória não cria versão', () => {
    const draft = mergeUpdate(savedAgent, { memory: { enabled: false } });
    expect(createsNewVersion(savedAgent, draft)).toBe(false);
  });

  it('mudar temperatura ou modo cria nova versão', () => {
    expect(
      createsNewVersion(savedAgent, { ...savedAgent, temperature: 0.2 }),
    ).toBe(true);
    expect(
      createsNewVersion(savedAgent, {
        ...savedAgent,
        executionMode: 'single_shot',
      }),
    ).toBe(true);
  });
});

describe('knowledgeCollectionIds (spec 005)', () => {
  const c1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const c2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  it('exige coleção quando a tool knowledge_search está ligada', () => {
    const draft = resolveCreate({ ...baseInput, tools: ['knowledge_search'] });
    expect(validateDraft(draft)).toContainEqual({
      path: 'knowledgeCollectionIds',
      message: expect.stringContaining('ao menos uma coleção'),
    });
  });

  it('recusa coleções sem a tool', () => {
    const draft = resolveCreate({ ...baseInput, knowledgeCollectionIds: [c1] });
    expect(validateDraft(draft)).toContainEqual({
      path: 'knowledgeCollectionIds',
      message: expect.stringContaining('knowledge_search'),
    });
  });

  it('normaliza (sem repetir, ordenado) e aceita com a tool', () => {
    const draft = resolveCreate({
      ...baseInput,
      tools: ['knowledge_search'],
      knowledgeCollectionIds: [c2, c1, c2],
    });
    expect(draft.knowledgeCollectionIds).toEqual([c1, c2]);
    expect(validateDraft(draft)).toEqual([]);
  });

  it('desligar a tool num PATCH tira as coleções junto', () => {
    const current: StoredAgent = {
      ...savedAgent,
      tools: ['knowledge_search'],
      knowledgeCollectionIds: [c1],
    };
    expect(mergeUpdate(current, { tools: [] }).knowledgeCollectionIds).toEqual(
      [],
    );
    expect(
      mergeUpdate(current, { name: 'Outro' }).knowledgeCollectionIds,
    ).toEqual([c1]);
  });

  it('mudar as coleções cria nova versão; a ordem não importa', () => {
    const current = {
      ...savedAgent,
      tools: ['knowledge_search'],
      knowledgeCollectionIds: [c1, c2],
    };
    expect(
      createsNewVersion(current, {
        ...current,
        knowledgeCollectionIds: [c2, c1],
      }),
    ).toBe(false);
    expect(
      createsNewVersion(current, { ...current, knowledgeCollectionIds: [c1] }),
    ).toBe(true);
  });
});
