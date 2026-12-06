import { Agent } from '@mastra/core/agent';

import { AgentFactory } from './agent.factory.js';
import { AgentRegistry, type RegistrableVersion } from './agent.registry.js';
import { createMastra } from './mastra.module.js';

const AGENT_ID = '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f';

const v1: RegistrableVersion = {
  agentId: AGENT_ID,
  versionId: '11111111-1111-4111-8111-111111111111',
  name: 'Resumidor de PRs',
  instructions: 'Você resume pull requests.',
  model: 'anthropic/claude-sonnet-5-5',
};

const v2: RegistrableVersion = {
  ...v1,
  versionId: '22222222-2222-4222-8222-222222222222',
  instructions: 'Resuma em três tópicos.',
  model: 'openai/gpt-5.6-luna',
};

function setup() {
  const mastra = createMastra();
  const registry = new AgentRegistry(mastra, new AgentFactory());
  return { mastra, registry };
}

describe('AgentRegistry', () => {
  it('registra a versão na instância Mastra na primeira resolução, sem rede', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { mastra, registry } = setup();

    const agent = registry.resolve(v1);

    expect(agent).toBeInstanceOf(Agent);
    expect(agent.id).toBe(v1.versionId);
    expect(mastra.getAgentById(v1.versionId)).toBe(agent);
    expect(registry.has(v1.versionId)).toBe(true);
    expect(await agent.getInstructions()).toBe(v1.instructions);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('reaproveita a mesma instância para a mesma versão', () => {
    const { registry } = setup();

    expect(registry.resolve({ ...v1 })).toBe(registry.resolve(v1));
  });

  it('mantém versões diferentes do mesmo agente lado a lado', async () => {
    const { mastra, registry } = setup();

    const first = registry.resolve(v1);
    const second = registry.resolve(v2);

    expect(second).not.toBe(first);
    expect(Object.keys(mastra.listAgents()).sort()).toEqual(
      [v1.versionId, v2.versionId].sort(),
    );
    expect(await first.getInstructions()).toBe(v1.instructions);
    const model = await second.getModel();
    expect(`${model.provider}/${model.modelId}`).toBe(v2.model);
  });

  it('evictAgent tira todas as versões do agente', () => {
    const { mastra, registry } = setup();
    registry.resolve(v1);
    registry.resolve(v2);

    expect(registry.evictAgent(AGENT_ID)).toBe(2);
    expect(registry.has(v1.versionId)).toBe(false);
    expect(mastra.listAgents()).toEqual({});
    expect(registry.evictAgent(AGENT_ID)).toBe(0);
  });

  it('registra de novo depois do evict', () => {
    const { mastra, registry } = setup();
    const first = registry.resolve(v1);
    registry.evictAgent(AGENT_ID);

    const again = registry.resolve(v1);

    expect(again).not.toBe(first);
    expect(mastra.getAgentById(v1.versionId)).toBe(again);
  });
});
