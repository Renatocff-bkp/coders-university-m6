import { describe, expect, it } from 'vitest';

import { ApiError } from '@/lib/api-client';

import { shouldRetry } from './query-client';

describe('shouldRetry', () => {
  it('repete rede e 5xx até 2 vezes, nunca 4xx', () => {
    expect(shouldRetry(0, new ApiError(0, 'rede'))).toBe(true);
    expect(shouldRetry(1, new ApiError(503, 'x'))).toBe(true);
    expect(shouldRetry(2, new ApiError(503, 'x'))).toBe(false);
    expect(shouldRetry(0, new ApiError(404, 'x'))).toBe(false);
    expect(shouldRetry(0, new ApiError(409, 'x'))).toBe(false);
    expect(shouldRetry(0, new Error('outro'))).toBe(false);
  });
});
