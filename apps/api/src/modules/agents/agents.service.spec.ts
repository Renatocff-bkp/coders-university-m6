import {
  AgentArchivedError,
  AgentNameConflictError,
  AgentNotFoundError,
  AgentValidationError,
} from './agent.errors.js';
import type { Agent } from './agent.types.js';
import type { AgentsRepository } from './agents.repository.js';
import type { AgentRegistry } from '../../shared/mastra/agent.registry.js';
import { AgentsService } from './agents.service.js';

const agent: Agent = {
  id: '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
  name: 'Resumidor',
  description: '',
  status: 'active',
  instructions: 'Resuma.',
  model: 'anthropic/claude-sonnet-5-5',
  triggers: {
    endpoint: { enabled: true },
    cron: { enabled: false, expression: null, timezone: 'UTC' },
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
  };
  const registry = {
    resolve: vi.fn(),
    evict: vi.fn(),
  };
  const service = new AgentsService(
    repository as unknown as AgentsRepository,
    registry as unknown as AgentRegistry,
  );
  return { repository, registry, service };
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
      ).resolves.toBe(agent);
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          description: '',
          triggers: agent.triggers,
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
          model: 'openai/gpt-5.6',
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
        triggers: agent.triggers,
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
      expect(registry.evict).toHaveBeenCalledWith(agent.id);
    });

    it('é idempotente para agente já arquivado', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue({ ...agent, status: 'archived' });
      await service.archive(agent.id);
      expect(repository.archive).not.toHaveBeenCalled();
      expect(registry.evict).toHaveBeenCalledWith(agent.id);
    });

    it('lança AgentNotFoundError quando não existe', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue(null);
      await expect(service.archive(agent.id)).rejects.toBeInstanceOf(
        AgentNotFoundError,
      );
      expect(registry.evict).not.toHaveBeenCalled();
    });
  });

  describe('runtimeAgent', () => {
    it('resolve o agente salvo no registro da Mastra', async () => {
      const { repository, registry, service } = setup();
      const runtime = { id: agent.id };
      repository.findById.mockResolvedValue(agent);
      registry.resolve.mockReturnValue(runtime);

      await expect(service.runtimeAgent(agent.id)).resolves.toBe(runtime);
      expect(registry.resolve).toHaveBeenCalledWith(agent);
    });

    it('recusa agente arquivado e garante que ele saia do registro', async () => {
      const { repository, registry, service } = setup();
      repository.findById.mockResolvedValue({ ...agent, status: 'archived' });

      await expect(service.runtimeAgent(agent.id)).rejects.toBeInstanceOf(
        AgentArchivedError,
      );
      expect(registry.resolve).not.toHaveBeenCalled();
      expect(registry.evict).toHaveBeenCalledWith(agent.id);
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
});
