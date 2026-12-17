import { loadRunsConfig } from './runs.config.js';

describe('loadRunsConfig', () => {
  it('usa os padrões seguros', () => {
    expect(loadRunsConfig({ NODE_ENV: 'development' })).toEqual({
      timeoutMs: 300_000,
      maxConcurrency: 4,
      maxChainDepth: 5,
      maxPlanRounds: 3,
      timersEnabled: true,
    });
  });

  it('lê valores válidos e desliga os timers nos testes', () => {
    expect(
      loadRunsConfig({
        RUN_TIMEOUT_MS: '1000',
        RUN_MAX_CONCURRENCY: ' 2 ',
        AGENT_LOOP_MAX_PLAN_ROUNDS: '5',
        NODE_ENV: 'test',
      }),
    ).toEqual({
      timeoutMs: 1000,
      maxConcurrency: 2,
      maxChainDepth: 5,
      maxPlanRounds: 5,
      timersEnabled: false,
    });
  });

  it.each(['0', '-1', '1.5', 'abc'])('recusa %s no boot', (value) => {
    expect(() => loadRunsConfig({ RUN_MAX_CONCURRENCY: value })).toThrow(
      'RUN_MAX_CONCURRENCY deve ser um inteiro positivo',
    );
  });
});
