// Lê nome e tamanho dos arquivos de um corpo multipart (mocks de teste).
// Lido como texto latin1 para manter 1 byte = 1 caractere.
import type { MockFile } from './mock-knowledge';

export function parseMultipartFiles(
  contentType: string,
  latin1Body: string,
): MockFile[] {
  const boundary = /boundary=(.+)$/.exec(contentType)?.[1];
  if (!boundary) return [];
  return latin1Body.split(`--${boundary}`).flatMap((part) => {
    const name = /filename="([^"]*)"/.exec(part)?.[1];
    if (name === undefined) return [];
    const start = part.indexOf('\r\n\r\n');
    // Cada parte termina com \r\n antes do próximo delimitador.
    const size = start < 0 ? 0 : Math.max(0, part.length - start - 4 - 2);
    const bytes = Uint8Array.from(name, (char) => char.charCodeAt(0));
    return [{ name: new TextDecoder().decode(bytes), size }];
  });
}
