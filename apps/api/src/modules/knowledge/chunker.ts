// Divisão do texto em trechos (spec 005, I9): recursiva por separadores, com
// sobreposição entre vizinhos. Pura: sem bibliotecas.

export interface ChunkOptions {
  /** Tamanho máximo de um trecho, em caracteres. */
  size: number;
  /** Caracteres do fim de um trecho repetidos no começo do seguinte. */
  overlap: number;
  /** Prefere cortar em títulos Markdown. */
  markdown?: boolean;
}

const HEADING_SEPARATORS = ['\n# ', '\n## ', '\n### ', '\n#### '];
const SEPARATORS = ['\n\n', '\n', '. ', '? ', '! ', '; ', ', ', ' '];

export function splitIntoChunks(text: string, options: ChunkOptions): string[] {
  const { size, overlap } = options;
  if (size <= 0 || overlap < 0 || overlap >= size) {
    throw new Error('Tamanho e sobreposição de trecho inválidos.');
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  const separators = options.markdown
    ? [...HEADING_SEPARATORS, ...SEPARATORS]
    : SEPARATORS;
  const pieces = splitRecursive(trimmed, separators, size);
  return merge(pieces, size, overlap);
}

function splitRecursive(
  text: string,
  separators: readonly string[],
  size: number,
): string[] {
  if (text.length <= size) {
    return [text];
  }
  const [separator, ...rest] = separators;
  if (separator === undefined) {
    return hardCut(text, size);
  }
  const parts = splitKeeping(text, separator);
  if (parts.length === 1) {
    return splitRecursive(text, rest, size);
  }
  return parts.flatMap((part) =>
    part.length <= size ? [part] : splitRecursive(part, rest, size),
  );
}

/**
 * Divide mantendo o separador: títulos vão para o começo do pedaço seguinte;
 * os demais (quebras, pontuação, espaço) ficam no fim do anterior.
 */
function splitKeeping(text: string, separator: string): string[] {
  const raw = text.split(separator);
  const heading = separator.startsWith('\n#');
  const parts: string[] = [];
  raw.forEach((part, index) => {
    const last = index === raw.length - 1;
    if (heading) {
      parts.push(index === 0 ? part : separator.slice(1) + part);
      if (!last) {
        parts[parts.length - 1] += '\n';
      }
    } else {
      parts.push(last ? part : part + separator);
    }
  });
  return parts.filter((part) => part.length > 0);
}

function hardCut(text: string, size: number): string[] {
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += size) {
    parts.push(text.slice(start, start + size));
  }
  return parts;
}

function merge(pieces: string[], size: number, overlap: number): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current.length + piece.length <= size) {
      current += piece;
      continue;
    }
    if (current.trim()) {
      chunks.push(current.trim());
    }
    const carried = tail(current, overlap);
    current = carried.length + piece.length <= size ? carried + piece : piece;
  }
  if (current.trim()) {
    chunks.push(current.trim());
  }
  return chunks;
}

/** Fim do trecho para a sobreposição, começando numa fronteira de palavra. */
function tail(text: string, overlap: number): string {
  if (overlap === 0 || !text) {
    return '';
  }
  const slice = text.slice(-overlap);
  if (slice.length === text.length) {
    return slice;
  }
  const boundary = slice.search(/\s/);
  return boundary >= 0 ? slice.slice(boundary + 1) : '';
}
