import { checkContent, cutRecent, parseMemoryId } from './memory.rules.js';

describe('memory.rules', () => {
  describe('checkContent', () => {
    it('apara e mascara segredos', () => {
      expect(checkContent('  usa a chave sk-abc123  ')).toEqual({
        ok: true,
        content: 'usa a chave sk-***',
      });
    });

    it('recusa vazio e acima de 1000 caracteres', () => {
      expect(checkContent('   ').ok).toBe(false);
      expect(checkContent('a'.repeat(1000)).ok).toBe(true);
      expect(checkContent('a'.repeat(1001)).ok).toBe(false);
    });
  });

  describe('cutRecent', () => {
    const items = ['aaaa', 'bbbb', 'cccc', 'dddd'].map((content) => ({
      content,
    }));

    it('respeita o limite de itens', () => {
      expect(cutRecent(items, 2, 1000).map((i) => i.content)).toEqual([
        'aaaa',
        'bbbb',
      ]);
    });

    it('respeita o limite de caracteres e para na primeira que não cabe', () => {
      expect(cutRecent(items, 10, 9).map((i) => i.content)).toEqual([
        'aaaa',
        'bbbb',
      ]);
      expect(cutRecent(items, 10, 3)).toEqual([]);
    });
  });

  describe('parseMemoryId', () => {
    it('reconhece uuid completo e prefixo hexadecimal', () => {
      expect(parseMemoryId('0F1C2C1E-0F0A-4A8E-9D4B-2B1F0C3D4E5F')).toEqual({
        kind: 'uuid',
        id: '0f1c2c1e-0f0a-4a8e-9d4b-2b1f0c3d4e5f',
      });
      expect(parseMemoryId('0f1c2c1e')).toEqual({
        kind: 'prefix',
        prefix: '0f1c2c1e',
      });
      expect(parseMemoryId('0f1c2c1e-0f0a')).toEqual({
        kind: 'prefix',
        prefix: '0f1c2c1e0f0a',
      });
    });

    it('recusa prefixo curto ou que não é hexadecimal', () => {
      expect(parseMemoryId('0f1c')).toBeNull();
      expect(parseMemoryId('zzzzzzzz')).toBeNull();
      expect(parseMemoryId('')).toBeNull();
    });
  });
});
