import { Agent } from '@mastra/core/agent';
import { AgentFactory } from './agent.factory.js';
import {
  ALLOWED_MODELS,
  estimateCostUsd,
  isAllowedModel,
  pricingOf,
  providerOf,
} from './models.js';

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
      'openai/gpt-5.6-sol',
      'openai/gpt-5.6-terra',
      'openai/gpt-5.6-luna',
      'openai/gpt-5.5',
      'openai/gpt-5.4-mini',
    ]);
    expect(isAllowedModel('openai/gpt-5.6-luna')).toBe(true);
    // Sem preço oficial na OpenAI: substituído pelas variantes (I1 da 002).
    expect(isAllowedModel('openai/gpt-5.6')).toBe(false);
    expect(isAllowedModel('openai/gpt-4o')).toBe(false);
  });

  it('todo modelo permitido tem preço e provedor conhecido', () => {
    for (const model of ALLOWED_MODELS) {
      expect(pricingOf(model), model).not.toBeNull();
      expect(providerOf(model), model).not.toBeNull();
    }
    expect(providerOf('anthropic/claude-haiku-5-5')).toBe('anthropic');
    expect(providerOf('openai/gpt-5.5')).toBe('openai');
    expect(providerOf('google/gemini')).toBeNull();
  });

  it('estima o custo em USD com 6 casas', () => {
    // 1.000 × 2 / 1M + 500 × 10 / 1M = 0,002 + 0,005
    expect(estimateCostUsd('anthropic/claude-sonnet-5-5', 1000, 500)).toBe(
      0.007,
    );
    // 123 × 0,1 / 1M + 45 × 0,5 / 1M = 0,0000123 + 0,0000225 → 0,000035
    expect(estimateCostUsd('anthropic/claude-haiku-5-5', 123, 45)).toBe(
      0.000035,
    );
    expect(estimateCostUsd('openai/gpt-4o', 1000, 500)).toBeNull();
    expect(estimateCostUsd('openai/gpt-5.5', null, 500)).toBeNull();
  });
});
