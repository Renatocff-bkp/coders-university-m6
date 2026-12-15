const SECRET_PATTERN = /\b(sk|key)-[A-Za-z0-9_-]{3,}/gi;

/** Mascara sequências no formato de chave (`sk-…`), para logs e memórias. */
export function maskSecrets(text: string): string {
  return text.replace(SECRET_PATTERN, (_, prefix: string) => `${prefix}-***`);
}
