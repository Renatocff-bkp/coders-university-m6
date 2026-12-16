import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { normalizeText } from '../knowledge.rules.js';
import { ExtractionError, extractText } from './extract-text.js';

const fixtures = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'knowledge',
);
const read = (name: string) => readFileSync(join(fixtures, name));

describe('extractText (D8)', () => {
  it.each([
    ['politica.pdf', 'pdf'],
    ['politica.docx', 'docx'],
    ['politica.doc', 'doc'],
  ] as const)('extrai o texto de %s', async (file, format) => {
    const text = normalizeText(await extractText(format, read(file), 100_000));
    expect(text).toContain('Política de reembolso');
    expect(text).toContain('30 dias após a compra');
  });

  it('lê Markdown e texto como UTF-8', async () => {
    expect(await extractText('markdown', read('ferias.md'), 10_000)).toContain(
      '## Aprovação',
    );
    expect(
      await extractText('text', read('atendimento.txt'), 10_000),
    ).toContain('Horário de atendimento');
  });

  it('PDF sem texto (escaneado) volta vazio', async () => {
    expect(
      normalizeText(await extractText('pdf', read('escaneado.pdf'), 100)),
    ).toBe('');
  });

  it('passa do limite de caracteres → too_large', async () => {
    await expect(
      extractText('text', read('atendimento.txt'), 10),
    ).rejects.toMatchObject({ category: 'too_large' });
  });

  it('arquivo corrompido → invalid_content', async () => {
    const broken = Buffer.concat([read('politica.docx').subarray(0, 200)]);
    const error = await extractText('docx', broken, 10_000).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ExtractionError);
    expect((error as ExtractionError).category).toBe('invalid_content');
  });
});
