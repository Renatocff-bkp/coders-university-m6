import { maskSecrets } from '../../shared/security/mask-secrets.js';
import type { MemoryItem } from '../../shared/agent-loop/index.js';

export const MAX_CONTENT_LENGTH = 1_000;

/** Prefixo mínimo (hex) aceito por `memory_forget`. */
export const MIN_ID_PREFIX_LENGTH = 6;

export type ContentCheck =
  { ok: true; content: string } | { ok: false; error: string };

/** Apara, mascara segredos e confere o tamanho do conteúdo de uma memória. */
export function checkContent(raw: string): ContentCheck {
  const content = maskSecrets(raw.trim());
  if (content.length === 0) {
    return { ok: false, error: 'O conteúdo da memória não pode ser vazio.' };
  }
  if (content.length > MAX_CONTENT_LENGTH) {
    return {
      ok: false,
      error: `O conteúdo da memória aceita até ${MAX_CONTENT_LENGTH} caracteres.`,
    };
  }
  return { ok: true, content };
}

/**
 * Corta a lista (já da mais recente para a mais antiga) no limite de itens e
 * de caracteres. Para na primeira que não cabe, para não pular uma recente
 * e mostrar uma mais antiga.
 */
export function cutRecent<T extends Pick<MemoryItem, 'content'>>(
  items: readonly T[],
  limit: number,
  chars: number,
): T[] {
  const kept: T[] = [];
  let used = 0;
  for (const item of items) {
    if (kept.length >= limit || used + item.content.length > chars) {
      break;
    }
    kept.push(item);
    used += item.content.length;
  }
  return kept;
}

const HEX = /^[0-9a-f]+$/i;

/** O id é um uuid completo ou um prefixo curto em hexadecimal (sem hífen)? */
export function parseMemoryId(
  raw: string,
): { kind: 'uuid'; id: string } | { kind: 'prefix'; prefix: string } | null {
  const value = raw.trim().toLowerCase();
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
  ) {
    return { kind: 'uuid', id: value };
  }
  const prefix = value.replaceAll('-', '');
  if (prefix.length >= MIN_ID_PREFIX_LENGTH && HEX.test(prefix)) {
    return { kind: 'prefix', prefix };
  }
  return null;
}
