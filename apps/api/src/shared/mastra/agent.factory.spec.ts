import { Agent } from '@mastra/core/agent';
import { AgentFactory } from './agent.factory.js';
import { ALLOWED_MODELS, isAllowedModel } from './models.js';

describe('AgentFactory', () => {
  const factory = new AgentFactory();
  const definition = {
    id: '6f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
    name: 'Resumidor de PRs',
    instructions: 'Você resume pull requests.',
    model: 'anthropic/claude-sonnet-5-5',
  };

  it('monta um Agent da Mastra com os dados do registro, sem rede', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const agent = factory.build(definition);

    expect(agent).toBeInstanceOf(Agent);
    expect(agent.id).toBe(definition.id);
    expect(agent.name).toBe(definition.name);
    expect(await agent.getInstructions()).toBe(definition.instructions);
    const model = await agent.getModel();
    expect(`${model.provider}/${model.modelId}`).toBe(definition.model);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe('models', () => {
  it('aceita só os modelos da lista', () => {
    expect(ALLOWED_MODELS).toEqual([
      'anthropic/claude-opus-5-5',
      'anthropic/claude-sonnet-5-5',
      'anthropic/claude-haiku-5-5',
      'openai/gpt-5.6',
      'openai/gpt-5.5',
      'openai/gpt-5.4-mini',
    ]);
    expect(isAllowedModel('openai/gpt-5.6')).toBe(true);
    expect(isAllowedModel('openai/gpt-4o')).toBe(false);
  });
});
