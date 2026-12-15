import type { AgentsService } from '../agents/agents.service.js';
import { MemoryNotFoundError } from './memory.errors.js';
import type { MemoryRepository } from './memory.repository.js';
import { MemoryService } from './memory.service.js';
import type { MemoryConfig } from './memory.types.js';

const AGENT = '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f';
const source = { runId: 'run-1', versionId: 'ver-1' };
const config: MemoryConfig = { recentLimit: 2, recentChars: 100, maxItems: 3 };

function setup() {
  const repository = {
    recent: vi.fn(),
    count: vi.fn(),
    save: vi.fn(),
    search: vi.fn(),
    resolve: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
    listByRun: vi.fn(),
  };
  const agents = { get: vi.fn() };
  const service = new MemoryService(
    repository as unknown as MemoryRepository,
    agents as unknown as AgentsService,
    config,
  );
  repository.recent.mockResolvedValue([]);
  repository.count.mockResolvedValue(0);
  return { repository, agents, service };
}

const row = (id: string, content: string) => ({
  id,
  content,
  createdAt: new Date(),
});

describe('MemoryService', () => {
  describe('forAgent', () => {
    it('carrega as recentes cortadas pelo limite e informa o total', async () => {
      const { repository, service } = setup();
      repository.recent.mockResolvedValue([
        row('1', 'a'.repeat(60)),
        row('2', 'b'.repeat(60)),
      ]);
      repository.count.mockResolvedValue(30);
      const memory = await service.forAgent(AGENT, source);
      expect(repository.recent).toHaveBeenCalledWith(AGENT, 2);
      expect(memory.items.map((item) => item.id)).toEqual(['1']);
      expect(memory.total).toBe(30);
    });

    it('save mascara o segredo e prende ao agente e à Run', async () => {
      const { repository, service } = setup();
      repository.save.mockResolvedValue({
        kind: 'saved',
        id: 'm1',
        duplicate: false,
      });
      const memory = await service.forAgent(AGENT, source);
      await expect(memory.save(' chave sk-abc123 ')).resolves.toEqual({
        ok: true,
        value: { id: 'm1', duplicate: false },
      });
      expect(repository.save).toHaveBeenCalledWith(
        AGENT,
        'chave sk-***',
        source,
        3,
      );
    });

    it('save repassa duplicate e recusa conteúdo inválido sem gravar', async () => {
      const { repository, service } = setup();
      repository.save.mockResolvedValue({
        kind: 'saved',
        id: 'm1',
        duplicate: true,
      });
      const memory = await service.forAgent(AGENT, source);
      await expect(memory.save('igual')).resolves.toMatchObject({
        ok: true,
        value: { duplicate: true },
      });
      repository.save.mockClear();
      expect((await memory.save('   ')).ok).toBe(false);
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('save no limite pede para esquecer alguma antes', async () => {
      const { repository, service } = setup();
      repository.save.mockResolvedValue({ kind: 'limit' });
      const memory = await service.forAgent(AGENT, source);
      const result = await memory.save('nova');
      expect(result).toMatchObject({ ok: false });
      expect(JSON.stringify(result)).toContain('memory_forget');
    });

    it('search é sempre do agente da Run', async () => {
      const { repository, service } = setup();
      repository.search.mockResolvedValue([row('1', 'x')]);
      const memory = await service.forAgent(AGENT, source);
      await memory.search('x', 5);
      expect(repository.search).toHaveBeenCalledWith(AGENT, 'x', 5);
    });

    it('forget resolve só entre as memórias do agente', async () => {
      const { repository, service } = setup();
      const memory = await service.forAgent(AGENT, source);

      repository.resolve.mockResolvedValue({ kind: 'missing' });
      expect(await memory.forget('0f1c2c1e')).toEqual({
        ok: false,
        error: 'Memória não encontrada.',
      });
      expect(repository.resolve).toHaveBeenCalledWith(AGENT, {
        kind: 'prefix',
        prefix: '0f1c2c1e',
      });
      expect(repository.delete).not.toHaveBeenCalled();

      repository.resolve.mockResolvedValue({ kind: 'ambiguous' });
      expect((await memory.forget('0f1c2c1e')).ok).toBe(false);

      repository.resolve.mockResolvedValue({ kind: 'found', id: 'full' });
      repository.delete.mockResolvedValue(true);
      expect(await memory.forget('0f1c2c1e')).toEqual({
        ok: true,
        value: { id: 'full' },
      });
      expect(repository.delete).toHaveBeenCalledWith(AGENT, 'full');
    });

    it('forget com id mal formado não consulta o banco', async () => {
      const { repository, service } = setup();
      const memory = await service.forAgent(AGENT, source);
      expect((await memory.forget('x')).ok).toBe(false);
      expect(repository.resolve).not.toHaveBeenCalled();
    });
  });

  describe('list / remove', () => {
    it('list confere que o agente existe (inclusive arquivado)', async () => {
      const { repository, agents, service } = setup();
      repository.list.mockResolvedValue({ items: [], total: 0 });
      await service.list(AGENT, { limit: 20, offset: 0 });
      expect(agents.get).toHaveBeenCalledWith(AGENT);
    });

    it('remove devolve 404 de domínio quando não é do agente', async () => {
      const { repository, service } = setup();
      repository.delete.mockResolvedValue(false);
      await expect(service.remove(AGENT, 'outra')).rejects.toBeInstanceOf(
        MemoryNotFoundError,
      );
    });

    it('remove apaga a memória do agente', async () => {
      const { repository, service } = setup();
      repository.delete.mockResolvedValue(true);
      await expect(service.remove(AGENT, 'm1')).resolves.toBeUndefined();
      expect(repository.delete).toHaveBeenCalledWith(AGENT, 'm1');
    });
  });
});
