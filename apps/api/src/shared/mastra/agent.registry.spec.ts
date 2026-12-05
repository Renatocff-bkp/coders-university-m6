import { Agent } from '@mastra/core/agent';

import { AgentFactory } from './agent.factory.js';
import { AgentRegistry, type RegistrableAgent } from './agent.registry.js';
import { createMastra } from './mastra.module.js';

const saved: RegistrableAgent = {
  id: '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
  name: 'Resumidor de PRs',
  instructions: 'Você resume pull requests.',
  model: 'anthropic/claude-sonnet-5-5',
  updatedAt: new Date('2026-12-05T10:00:00Z'),
};

function setup() {
  const mastra = createMastra();
  const registry = new AgentRegistry(mastra, new AgentFactory());
  return { mastra, registry };
}

describe('AgentRegistry', () => {
  it('registra o agente na instância Mastra na primeira resolução, sem rede', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { mastra, registry } = setup();

    const agent = registry.resolve(saved);

    expect(agent).toBeInstanceOf(Agent);
    expect(agent.id).toBe(saved.id);
    expect(mastra.getAgentById(saved.id)).toBe(agent);
    expect(Object.keys(mastra.listAgents())).toEqual([saved.id]);
    expect(registry.has(saved.id)).toBe(true);
    expect(await agent.getInstructions()).toBe(saved.instructions);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('reaproveita a mesma instância enquanto o agente não muda', () => {
    const { registry } = setup();

    const first = registry.resolve(saved);
    const second = registry.resolve({ ...saved });

    expect(second).toBe(first);
  });

  it('substitui o agente quando o updatedAt salvo é mais novo', async () => {
    const { mastra, registry } = setup();
    const first = registry.resolve(saved);

    const edited = registry.resolve({
      ...saved,
      instructions: 'Resuma em três tópicos.',
      model: 'openai/gpt-5.6',
      updatedAt: new Date('2026-12-05T11:00:00Z'),
    });

    expect(edited).not.toBe(first);
    expect(mastra.getAgentById(saved.id)).toBe(edited);
    expect(Object.keys(mastra.listAgents())).toEqual([saved.id]);
    expect(await edited.getInstructions()).toBe('Resuma em três tópicos.');
    const model = await edited.getModel();
    expect(`${model.provider}/${model.modelId}`).toBe('openai/gpt-5.6');
  });

  it('ignora uma leitura mais antiga que a versão registrada', () => {
    const { registry } = setup();
    const current = registry.resolve(saved);

    const stale = registry.resolve({
      ...saved,
      instructions: 'versão antiga',
      updatedAt: new Date('2026-12-05T09:00:00Z'),
    });

    expect(stale).toBe(current);
  });

  it('evict tira o agente da instância Mastra', () => {
    const { mastra, registry } = setup();
    registry.resolve(saved);

    expect(registry.evict(saved.id)).toBe(true);
    expect(registry.has(saved.id)).toBe(false);
    expect(mastra.listAgents()).toEqual({});
    expect(registry.evict(saved.id)).toBe(false);
  });

  it('registra de novo depois do evict', () => {
    const { mastra, registry } = setup();
    const first = registry.resolve(saved);
    registry.evict(saved.id);

    const again = registry.resolve(saved);

    expect(again).not.toBe(first);
    expect(mastra.getAgentById(saved.id)).toBe(again);
  });
});
