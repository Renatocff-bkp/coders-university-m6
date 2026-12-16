import { describe, expect, it } from 'vitest';

import {
  CACHE_SCHEMA_VERSION,
  cacheKeyHash,
  canonicalJson,
  normalizeCacheText,
} from './cache-key.js';

describe('chave do cache (spec 006, RF3)', () => {
  it('normaliza espaços sem mudar caixa nem acentos', () => {
    expect(normalizeCacheText('  política   de\n\tférias ')).toBe(
      'política de férias',
    );
    expect(normalizeCacheText('Política de férias')).toBe('Política de férias');
  });

  it('serializa objetos com as chaves em ordem', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'] })).toBe(
      '{"a":[true,null,"x"],"b":1}',
    );
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('recusa partes não serializáveis', () => {
    expect(() => canonicalJson([undefined])).toThrow(TypeError);
    expect(() => canonicalJson([Number.NaN])).toThrow(TypeError);
    expect(() => canonicalJson([() => 1])).toThrow(TypeError);
  });

  it('gera sha256 em hexadecimal, estável e sem o texto de origem', () => {
    const hash = cacheKeyHash('embedding.query', ['m', 1536, 'segredo']);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(cacheKeyHash('embedding.query', ['m', 1536, 'segredo']));
    expect(hash).not.toContain('segredo');
    expect(CACHE_SCHEMA_VERSION).toBe(1);
  });

  it('muda com o namespace, o modelo ou o texto', () => {
    const base = cacheKeyHash('embedding.query', ['m', 1536, 'a']);
    expect(cacheKeyHash('outro', ['m', 1536, 'a'])).not.toBe(base);
    expect(cacheKeyHash('embedding.query', ['n', 1536, 'a'])).not.toBe(base);
    expect(cacheKeyHash('embedding.query', ['m', 1536, 'A'])).not.toBe(base);
  });
});
