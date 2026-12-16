import { checkFile, extensionOf } from './file-signature.js';
import { splitIntoChunks } from './chunker.js';
import { loadKnowledgeConfig } from './knowledge.config.js';
import {
  contentHash,
  decodeFileName,
  newCollectionIdentity,
  normalizeText,
  titleFromFileName,
} from './knowledge.rules.js';

describe('normalizeText', () => {
  it('unifica quebras, remove controles e colapsa espaços', () => {
    expect(
      normalizeText(
        '﻿  Título\r\n\r\n\r\n\r\nLinha\u0007 com   espaço\tfim  \fPágina 2 ',
      ),
    ).toBe('Título\n\nLinha com espaço fim\n\nPágina 2');
  });

  it('mantém títulos Markdown e parágrafos', () => {
    expect(normalizeText('# A\n\n## B\ntexto')).toBe('# A\n\n## B\ntexto');
  });

  it('o hash não muda com diferenças só de espaço', () => {
    expect(contentHash(normalizeText('a  b\r\n'))).toBe(
      contentHash(normalizeText('a b')),
    );
  });
});

describe('nomes', () => {
  it('título do arquivo sem extensão', () => {
    expect(titleFromFileName('Política de reembolso.v2.pdf')).toBe(
      'Política de reembolso.v2',
    );
    expect(titleFromFileName('.pdf')).toBe('.pdf');
  });

  it('corrige nome com acento lido como latin1 pelo multer', () => {
    const latin1 = Buffer.from('Política.pdf', 'utf8').toString('latin1');
    expect(decodeFileName(latin1)).toBe('Política.pdf');
    expect(decodeFileName('plain.txt')).toBe('plain.txt');
  });

  it('namespace derivado do id da coleção', () => {
    const { id, namespace } = newCollectionIdentity();
    expect(namespace).toBe(`kc_${id.replace(/-/g, '')}`);
  });
});

describe('checkFile (RF6)', () => {
  const pdf = Buffer.from('%PDF-1.4\n...');
  const docx = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from('....word/document.xml....'),
  ]);
  const doc = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);

  it('aceita cada formato com a assinatura certa', () => {
    expect(checkFile('a.pdf', pdf)).toEqual({ ok: true, format: 'pdf' });
    expect(checkFile('a.DOCX', docx)).toEqual({ ok: true, format: 'docx' });
    expect(checkFile('a.doc', doc)).toEqual({ ok: true, format: 'doc' });
    expect(checkFile('a.md', Buffer.from('# oi'))).toEqual({
      ok: true,
      format: 'markdown',
    });
    expect(checkFile('a.txt', Buffer.from('olá'))).toEqual({
      ok: true,
      format: 'text',
    });
  });

  it('recusa extensão desconhecida, vazio e conteúdo trocado', () => {
    expect(checkFile('a.exe', pdf)).toMatchObject({
      reason: 'unsupported_type',
    });
    expect(checkFile('a.pdf', Buffer.alloc(0))).toMatchObject({
      reason: 'empty',
    });
    expect(checkFile('a.pdf', Buffer.from('MZ\x90\x00'))).toMatchObject({
      reason: 'invalid_content',
    });
    expect(
      checkFile('a.docx', Buffer.from([0x50, 0x4b, 0x03, 0x04])),
    ).toMatchObject({ reason: 'invalid_content' });
    expect(checkFile('a.txt', Buffer.from([0x61, 0x00, 0x62]))).toMatchObject({
      reason: 'invalid_content',
    });
    expect(checkFile('a.txt', Buffer.from([0xff, 0xfe, 0xfd]))).toMatchObject({
      reason: 'invalid_content',
    });
  });

  it('extensão em minúsculas', () => {
    expect(extensionOf('Relatório.Final.PDF')).toBe('.pdf');
    expect(extensionOf('sem-extensao')).toBe('');
  });
});

describe('splitIntoChunks (I9)', () => {
  it('texto curto vira um trecho', () => {
    expect(splitIntoChunks('  oi  ', { size: 100, overlap: 10 })).toEqual([
      'oi',
    ]);
    expect(splitIntoChunks('   ', { size: 100, overlap: 10 })).toEqual([]);
  });

  it('nenhum trecho passa do tamanho e todo o texto é coberto', () => {
    const text = Array.from(
      { length: 60 },
      (_, i) => `Frase número ${i} sobre reembolso e prazos.`,
    ).join(' ');
    const chunks = splitIntoChunks(text, { size: 200, overlap: 40 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(200);
    }
    for (let i = 0; i < 60; i++) {
      expect(chunks.some((c) => c.includes(`Frase número ${i} `))).toBe(true);
    }
  });

  it('repete o fim do trecho anterior (sobreposição)', () => {
    const text = Array.from({ length: 30 }, (_, i) => `palavra${i}`).join(' ');
    const [first, second] = splitIntoChunks(text, { size: 60, overlap: 20 });
    const lastWord = first.split(' ').pop()!;
    expect(
      second.startsWith(lastWord) || second.includes(` ${lastWord} `),
    ).toBe(true);
  });

  it('em Markdown, prefere cortar nos títulos', () => {
    const section = (n: number) =>
      `## Seção ${n}\n\n${'texto '.repeat(20).trim()}`;
    const text = [section(1), section(2), section(3)].join('\n\n');
    const chunks = splitIntoChunks(text, {
      size: 150,
      overlap: 0,
      markdown: true,
    });
    expect(chunks.map((c) => c.split('\n')[0])).toEqual([
      '## Seção 1',
      '## Seção 2',
      '## Seção 3',
    ]);
  });

  it('corta palavras gigantes à força', () => {
    const chunks = splitIntoChunks('x'.repeat(250), { size: 100, overlap: 0 });
    expect(chunks.map((c) => c.length)).toEqual([100, 100, 50]);
  });

  it('recusa sobreposição maior que o tamanho', () => {
    expect(() => splitIntoChunks('a', { size: 10, overlap: 10 })).toThrow();
  });
});

describe('loadKnowledgeConfig', () => {
  it('usa os padrões', () => {
    expect(loadKnowledgeConfig({})).toMatchObject({
      chunkSize: 1000,
      chunkOverlap: 150,
      maxFileBytes: 26_214_400,
      maxFiles: 20,
      timersEnabled: true,
    });
    expect(loadKnowledgeConfig({ NODE_ENV: 'test' }).timersEnabled).toBe(false);
  });

  it('valida no boot', () => {
    expect(() => loadKnowledgeConfig({ KNOWLEDGE_MAX_FILES: 'x' })).toThrow(
      /KNOWLEDGE_MAX_FILES/,
    );
    expect(() =>
      loadKnowledgeConfig({
        KNOWLEDGE_CHUNK_SIZE: '200',
        KNOWLEDGE_CHUNK_OVERLAP: '200',
      }),
    ).toThrow(/OVERLAP/);
    expect(() =>
      loadKnowledgeConfig({ KNOWLEDGE_SEARCH_TOP_K: '50' }),
    ).toThrow();
  });
});
