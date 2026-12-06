import { AgentRunError, maskSecrets } from './agent-runner.js';
import { toRunError } from './mastra-agent-runner.js';

function apiError(statusCode: number, message = 'erro') {
  return Object.assign(new Error(message), {
    name: 'AI_APICallError',
    statusCode,
  });
}

describe('toRunError (I8)', () => {
  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [429, 'rate_limit'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [400, 'unknown'],
  ] as const)('status %i → %s', (status, category) => {
    expect(toRunError(apiError(status)).category).toBe(category);
  });

  it('procura o status na cadeia de causas', () => {
    const wrapped = new Error('falhou', { cause: apiError(429) });
    expect(toRunError(wrapped).category).toBe('rate_limit');
  });

  it('erro de rede é indisponível', () => {
    const network = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
    });
    expect(toRunError(network).category).toBe('unavailable');
  });

  it('abort é timeout', () => {
    const controller = new AbortController();
    controller.abort();
    expect(toRunError(new Error('x'), controller.signal).category).toBe(
      'timeout',
    );
    const abortError = Object.assign(new Error('aborted'), {
      name: 'AbortError',
    });
    expect(toRunError(abortError).category).toBe('timeout');
  });

  it('mascara chaves no detalhe e mantém o parcial', () => {
    const error = toRunError(
      apiError(401, 'Incorrect API key provided: sk-proj-abc123XYZ'),
      undefined,
      { text: 'parcial' },
    );
    expect(error).toBeInstanceOf(AgentRunError);
    expect(error.detail).toContain('AI_APICallError (401)');
    expect(error.detail).not.toContain('abc123XYZ');
    expect(error.partial).toEqual({ text: 'parcial' });
    expect(error.message).not.toContain('sk-');
  });

  it('devolve o mesmo AgentRunError', () => {
    const original = new AgentRunError('auth', 'x');
    expect(toRunError(original)).toBe(original);
  });
});

describe('maskSecrets', () => {
  it('mascara sk-… e key-…', () => {
    expect(maskSecrets('a sk-test-123 b sk-ant-api03-XYZ key-abcd')).toBe(
      'a sk-*** b sk-*** key-***',
    );
  });
});
