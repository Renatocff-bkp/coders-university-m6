// Extração do texto de cada formato (spec 005, D8/I10). Sem Nest nem banco.
import mammoth from 'mammoth';
import { extractText as extractPdfText } from 'unpdf';
import WordExtractor from 'word-extractor';

import type { KnowledgeFormat } from '../knowledge.types.js';

/** Tempo máximo de extração de um arquivo. */
export const EXTRACTION_TIMEOUT_MS = 120_000;

export type ExtractionFailure = 'invalid_content' | 'too_large' | 'timeout';

export class ExtractionError extends Error {
  override name = 'ExtractionError';

  constructor(
    readonly category: ExtractionFailure,
    readonly detail: string,
  ) {
    super(`Falha na extração (${category})`);
  }
}

/**
 * Extrai o texto bruto de um arquivo. Lança `ExtractionError` com a
 * categoria; o texto ainda não está normalizado.
 */
export async function extractText(
  format: KnowledgeFormat,
  buffer: Buffer,
  maxChars: number,
  timeoutMs = EXTRACTION_TIMEOUT_MS,
): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new ExtractionError('timeout', `extração > ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  try {
    const text = await Promise.race([extract(format, buffer), timeout]);
    if (text.length > maxChars) {
      throw new ExtractionError(
        'too_large',
        `${text.length} caracteres extraídos (limite ${maxChars})`,
      );
    }
    return text;
  } catch (error) {
    if (error instanceof ExtractionError) {
      throw error;
    }
    throw new ExtractionError(
      'invalid_content',
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function extract(
  format: KnowledgeFormat,
  buffer: Buffer,
): Promise<string> {
  switch (format) {
    case 'markdown':
    case 'text':
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    case 'pdf': {
      // Cópia: o pdf.js transfere (e esvazia) o buffer recebido.
      const { text } = await extractPdfText(new Uint8Array(buffer), {
        mergePages: false,
      });
      return text.join('\n\n');
    }
    case 'docx': {
      const result = await mammoth.extractRawText({ buffer });
      return result.value;
    }
    case 'doc': {
      const document = await new WordExtractor().extract(buffer);
      return [
        document.getBody(),
        document.getFootnotes(),
        document.getEndnotes(),
      ]
        .filter((part) => part.trim().length > 0)
        .join('\n\n');
    }
  }
}
