import { loadMemoryConfig } from './memory.config.js';

describe('loadMemoryConfig', () => {
  it('usa os padrões', () => {
    expect(loadMemoryConfig({})).toEqual({
      recentLimit: 20,
      recentChars: 4000,
      maxItems: 200,
    });
  });

  it('lê as variáveis', () => {
    expect(
      loadMemoryConfig({
        AGENT_MEMORY_RECENT_LIMIT: '5',
        AGENT_MEMORY_RECENT_CHARS: '100',
        AGENT_MEMORY_MAX_ITEMS: '10',
      }),
    ).toEqual({ recentLimit: 5, recentChars: 100, maxItems: 10 });
  });

  it('valor inválido derruba o boot com mensagem clara', () => {
    expect(() => loadMemoryConfig({ AGENT_MEMORY_MAX_ITEMS: '0' })).toThrow(
      'AGENT_MEMORY_MAX_ITEMS deve ser um inteiro positivo',
    );
    expect(() =>
      loadMemoryConfig({ AGENT_MEMORY_RECENT_LIMIT: 'abc' }),
    ).toThrow('AGENT_MEMORY_RECENT_LIMIT');
  });
});
