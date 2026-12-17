import {
  AgentArchivedError,
  AgentNameConflictError,
  AgentNotFoundError,
  AgentValidationError,
  AgentVersionNotFoundError,
} from './agent.errors.js';
import type { AgentChange, StoredAgent } from './agent.types.js';
import type { AgentsRepository } from './agents.repository.js';
import type { AgentRegistry } from '../../shared/mastra/agent.registry.js';
import type { ProviderKeys } from '../../shared/mastra/provider-keys.js';
import type { KnowledgeService } from '../knowledge/knowledge.service.js';
import { AgentsService } from './agents.service.js';

const draftTriggers = {
  endpoint: { enabled: true },
  cron: { enabled: false, expression: null, timezone: 'UTC' },
  agent: { enabled: false, targetAgentId: null },
};

const agent: StoredAgent = {
  id: '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
  name: 'Resumidor',
  description: '',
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
  createdAt: new Date(),
  updatedAt: new Date(),
  archivedAt: null,
};

function setup() {
  const repository = {
    create: vi.fn(),
    findById: vi.fn(),
    list: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
    listVersions: vi.fn(),
    findVersion: vi.fn(),
  };
  const registry = {
    resolve: vi.fn(),
    evictAgent: vi.fn(),
  };
  const providerKeys = { has: vi.fn(() => true) };
  const knowledge = {
    existingCollectionIds: vi.fn(async (ids: string[]) => ids),
  };
  const service = new AgentsService(
    repository as unknown as AgentsRepository,
    registry as unknown as AgentRegistry,
    providerKeys as unknown as ProviderKeys,
    knowledge as unknown as KnowledgeService,
  );
  const changes: AgentChange[] = [];
  service.changes$.subscribe((change) => changes.push(change));
  return { repository, registry, providerKeys, knowledge, service, changes };
}

describe('AgentsService', () => {
  describe('create', () => {
    it('grava o rascunho com os padrões', async () => {
      const { repository, service } = setup();
      repository.create.mockResolvedValue(agent);

      await expect(
        service.create({
          name: 'Resumidor',
          instructions: 'Resuma.',
          model: 'anthropic/claude-sonnet-5-5',
        }),
      ).resolves.toEqual({
        ...agent,
        runnable: { manual: true, reason: null },
      });
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          description: '',
          tools: [],
          objective: '',
          temperature: null,
          executionMode: 'loop',
          triggers: draftTriggers,
        }),
      );
    });

    it('lança AgentValidationError e não grava quando a regra falha', async () => {
      const { repository, service } = setup();
      await expect(
        service.create({
          name: 'x',
          instructions: 'y',
          model: 'openai/gpt-4o',
        }),
      ).rejects.toBeInstanceOf(AgentValidationError);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('propaga o conflito de nome do repository', async () => {
      const { repository, service } = setup();
      repository.create.mockRejectedValue(new AgentNameConflictError());
      await expect(
        service.create({
          name: 'x',
          instructions: 'y',
          model: 'openai/gpt-5.6-luna',
        }),
      ).rejects.toBeInstanceOf(AgentNameConflictError);
    });
  });

  describe('get', () => {
    it('lança AgentNotFoundError quando não existe', async () => {
      const { repository, service } = setup();
      repository.findById.mockResolvedValue(null);
      await expect(service.get(agent.id)).rejects.toBeInstanceOf(
        AgentNotFoundError,
      );
    });
  });

  describe('update', () => {
    it('rejeita body vazio com issue de path vazio', async () => {
      const { repository, service } = setup();
      const error = await service.update(agent.id, {}).catch((e) => e);
      expect(error).toBeInstanceOf(AgentValidationError);
      expect((error as AgentValidationError).issues[0].path).toBe('');
      expect(repository.findById).not.toHaveBeenCalled();
    });

    it('rejeita edição de agente arquivado', async () => {
      const { repository, service } = setup();
      repository.findById.mockResolvedValue({ ...agent, status: 'archived' });
      await expect(
        service.update(agent.id, { name: 'Novo' }),
      ).rejects.toBeInstanceOf(AgentArchivedError);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('mescla com o estado salvo antes de gravar', async () => {
      const { repository, service } = setup();
      repository.findById.mockResolvedValue(agent);
      repository.update.mockResolvedValue(agent);

      await service.update(agent.id, { instructions: 'Novas' });

      expect(repository.update).toHaveBeenCalledWith(agent.id, {
        name: agent.name,
        description: agent.description,
        instructions: 'Novas',
        model: agent.model,
        tools: [],
        objective: '',
        temperature: null,
        executionMode: 'loop',
        knowledgeCollectionIds: [],
        requiresApproval: false,
        memory: { enabled: true },
        triggers: draftTriggers,
      });
    });

    it('trata arquivamento concorrente como agente arquivado', async () => {
      const { repository, service } = setup();
      repository.findById.mockResolvedValue(agent);
      repository.update.mockResolvedValue(null);
      await expect(
        service.update(agent.id, { name: 'Novo' }),
      ).rejects.toBeInstanceOf(AgentArchivedError);
    });
  });

  describe('archive', () => {
    it('arquiva agente ativo e tira do registro da Mastra', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue(agent);
      await service.archive(agent.id);
      expect(repository.archive).toHaveBeenCalledWith(agent.id);
      expect(registry.evictAgent).toHaveBeenCalledWith(agent.id);
    });

    it('é idempotente para agente já arquivado', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue({ ...agent, status: 'archived' });
      await service.archive(agent.id);
      expect(repository.archive).not.toHaveBeenCalled();
      expect(registry.evictAgent).toHaveBeenCalledWith(agent.id);
    });

    it('lança AgentNotFoundError quando não existe', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue(null);
      await expect(service.archive(agent.id)).rejects.toBeInstanceOf(
        AgentNotFoundError,
      );
      expect(registry.evictAgent).not.toHaveBeenCalled();
    });
  });

  describe('runtimeAgent', () => {
    it('resolve o agente salvo no registro da Mastra', async () => {
      const { repository, registry, service } = setup();
      const runtime = { id: agent.id };
      repository.findById.mockResolvedValue(agent);
      registry.resolve.mockReturnValue(runtime);

      await expect(service.runtimeAgent(agent.id)).resolves.toBe(runtime);
      expect(registry.resolve).toHaveBeenCalledWith({
        agentId: agent.id,
        versionId: agent.currentVersionId,
        name: agent.name,
        instructions: agent.instructions,
        model: agent.model,
      });
    });

    it('recusa agente arquivado e garante que ele saia do registro', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue({ ...agent, status: 'archived' });

      await expect(service.runtimeAgent(agent.id)).rejects.toBeInstanceOf(
        AgentArchivedError,
      );
      expect(registry.resolve).not.toHaveBeenCalled();
      expect(registry.evictAgent).toHaveBeenCalledWith(agent.id);
    });

    it('lança AgentNotFoundError quando não existe', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue(null);

      await expect(service.runtimeAgent(agent.id)).rejects.toBeInstanceOf(
        AgentNotFoundError,
      );
      expect(registry.resolve).not.toHaveBeenCalled();
    });
  });

  describe('runnable e changes$ (spec 002)', () => {
    it('get informa provider_key_missing quando falta a chave', async () => {
      const { repository, providerKeys, service } = setup();
      repository.findById.mockResolvedValue(agent);
      providerKeys.has.mockReturnValue(false);

      const result = await service.get(agent.id);

      expect(result.runnable).toEqual({
        manual: false,
        reason: 'provider_key_missing',
      });
      expect(providerKeys.has).toHaveBeenCalledWith('anthropic');
    });

    it('emite created, updated e archived', async () => {
      const { repository, service, changes } = setup();
      repository.create.mockResolvedValue(agent);
      repository.findById.mockResolvedValue(agent);
      repository.update.mockResolvedValue(agent);

      await service.create({
        name: 'Resumidor',
        instructions: 'Resuma.',
        model: 'anthropic/claude-sonnet-5-5',
      });
      await service.update(agent.id, { name: 'Outro' });
      await service.archive(agent.id);

      expect(changes).toEqual([
        { agentId: agent.id, kind: 'created' },
        { agentId: agent.id, kind: 'updated' },
        { agentId: agent.id, kind: 'archived' },
      ]);
    });

    it('não emite archived para agente que já estava arquivado', async () => {
      const { repository, service, changes } = setup();
      repository.findById.mockResolvedValue({ ...agent, status: 'archived' });
      await service.archive(agent.id);
      expect(changes).toEqual([]);
    });
  });

  describe('versões', () => {
    it('getVersion lança AgentVersionNotFoundError para número inexistente', async () => {
      const { repository, service } = setup();
      repository.findById.mockResolvedValue(agent);
      repository.findVersion.mockResolvedValue(null);
      await expect(service.getVersion(agent.id, 9)).rejects.toBeInstanceOf(
        AgentVersionNotFoundError,
      );
    });

    it('listVersions lança AgentNotFoundError para agente inexistente', async () => {
      const { repository, service } = setup();
      repository.findById.mockResolvedValue(null);
      await expect(
        service.listVersions(agent.id, { limit: 20, offset: 0 }),
      ).rejects.toBeInstanceOf(AgentNotFoundError);
      expect(repository.listVersions).not.toHaveBeenCalled();
    });
  });

  describe('runtimeBlocker', () => {
    it('ignora arquivamento e endpoint e olha só modelo e chave', () => {
      const { providerKeys, service } = setup();
      expect(service.runtimeBlocker(agent)).toBeNull();
      expect(service.runtimeBlocker({ model: 'openai/gpt-4o' })).toBe(
        'model_not_allowed',
      );
      providerKeys.has.mockReturnValue(false);
      expect(service.runtimeBlocker(agent)).toBe('provider_key_missing');
    });
  });
});

describe('AgentsService – trigger Agent', () => {
  const targetId = '33333333-3333-4333-8333-333333333333';

  it('recusa alvo arquivado ou inexistente', async () => {
    const { repository, service } = setup();
    repository.findById.mockResolvedValue({ ...agent, status: 'archived' });
    await expect(
      service.create({
        name: 'A',
        instructions: 'x',
        model: 'anthropic/claude-sonnet-5-5',
        triggers: { agent: { enabled: true, targetAgentId: targetId } },
      }),
    ).rejects.toBeInstanceOf(AgentValidationError);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('recusa o próprio agente como alvo', async () => {
    const { repository, service } = setup();
    repository.findById.mockResolvedValue(agent);
    await expect(
      service.update(agent.id, {
        triggers: { agent: { enabled: true, targetAgentId: agent.id } },
      }),
    ).rejects.toBeInstanceOf(AgentValidationError);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('aceita alvo ativo', async () => {
    const { repository, service } = setup();
    repository.findById.mockResolvedValue({ ...agent, id: targetId });
    repository.create.mockResolvedValue(agent);
    await service.create({
      name: 'A',
      instructions: 'x',
      model: 'anthropic/claude-sonnet-5-5',
      triggers: { agent: { enabled: true, targetAgentId: targetId } },
    });
    expect(repository.create).toHaveBeenCalled();
  });
});

describe('AgentsService — coleções da base de conhecimento (spec 005)', () => {
  it('recusa coleção que não existe', async () => {
    const { knowledge, service } = setup();
    knowledge.existingCollectionIds.mockResolvedValue([]);
    await expect(
      service.create({
        name: 'Com base',
        instructions: 'x',
        model: 'anthropic/claude-sonnet-5-5',
        tools: ['knowledge_search'],
        knowledgeCollectionIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
      }),
    ).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: 'knowledgeCollectionIds' })],
    });
  });
});
