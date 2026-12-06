import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import { envValue, type ToolEnv } from './tool-catalog.js';

/**
 * Provedor da busca. `serper` (Serper.dev) devolve resultados do Google e é o
 * padrão; `google_cse` é a Custom Search JSON API oficial, fechada para novos
 * clientes e com desligamento anunciado pelo Google para 01/01/2027.
 */
export const SEARCH_PROVIDERS = ['serper', 'google_cse'] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];

export type GoogleSearchConfig =
  | { provider: 'serper'; apiKey?: string }
  | { provider: 'google_cse'; apiKey?: string; engineId?: string };

export interface SearchResult {
  title: string;
  link: string;
  snippet: string;
}

export type FetchLike = (
  url: string,
  init?: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

export function loadGoogleSearchConfig(env: ToolEnv): GoogleSearchConfig {
  const provider = envValue(env, 'GOOGLE_SEARCH_PROVIDER') ?? 'serper';
  if (provider === 'google_cse') {
    return {
      provider,
      apiKey: envValue(env, 'GOOGLE_SEARCH_API_KEY'),
      engineId: envValue(env, 'GOOGLE_SEARCH_ENGINE_ID'),
    };
  }
  return { provider: 'serper', apiKey: envValue(env, 'SERPER_API_KEY') };
}

export function missingSearchConfig(config: GoogleSearchConfig): string | null {
  if (config.provider === 'serper') {
    return config.apiKey ? null : 'SERPER_API_KEY';
  }
  if (!config.apiKey) return 'GOOGLE_SEARCH_API_KEY';
  if (!config.engineId) return 'GOOGLE_SEARCH_ENGINE_ID';
  return null;
}

export class SearchError extends Error {
  override name = 'SearchError';
}

/** Busca no Google pelo provedor configurado. Nunca devolve a chave. */
export async function searchGoogle(
  config: GoogleSearchConfig,
  query: string,
  num: number,
  fetchFn: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<SearchResult[]> {
  const missing = missingSearchConfig(config);
  if (missing) {
    throw new SearchError(
      `A busca no Google não está configurada na API (${missing}).`,
    );
  }

  if (config.provider === 'serper') {
    const response = await fetchFn('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': config.apiKey!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: query, num }),
      signal,
    });
    if (!response.ok) {
      throw new SearchError(
        `O provedor de busca respondeu ${response.status}.`,
      );
    }
    const body = (await response.json()) as {
      organic?: { title?: string; link?: string; snippet?: string }[];
    };
    return (body.organic ?? []).slice(0, num).map(toResult);
  }

  const url = new URL('https://www.googleapis.com/customsearch/v1');
  url.searchParams.set('key', config.apiKey!);
  url.searchParams.set('cx', config.engineId!);
  url.searchParams.set('q', query);
  url.searchParams.set('num', String(num));
  const response = await fetchFn(url.toString(), { signal });
  if (!response.ok) {
    throw new SearchError(`A API do Google respondeu ${response.status}.`);
  }
  const body = (await response.json()) as {
    items?: { title?: string; link?: string; snippet?: string }[];
  };
  return (body.items ?? []).slice(0, num).map(toResult);
}

function toResult(item: {
  title?: string;
  link?: string;
  snippet?: string;
}): SearchResult {
  return {
    title: item.title ?? '',
    link: item.link ?? '',
    snippet: item.snippet ?? '',
  };
}

export function createGoogleSearchTool(
  config: GoogleSearchConfig,
  fetchFn: FetchLike = fetch,
) {
  return createTool({
    id: 'google_search',
    description:
      'Pesquisa na internet pelo Google e devolve os primeiros resultados (título, link e trecho).',
    inputSchema: z.object({
      query: z.string().min(1).describe('Termos da pesquisa'),
      num: z
        .number()
        .int()
        .min(1)
        .max(10)
        .optional()
        .describe('Quantidade de resultados (1 a 10, padrão 5)'),
    }),
    execute: async ({ query, num }, context) => {
      try {
        const results = await searchGoogle(
          config,
          query,
          num ?? 5,
          fetchFn,
          context?.abortSignal,
        );
        return { ok: true, results };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof SearchError
              ? error.message
              : 'Falha ao pesquisar no Google.',
        };
      }
    },
  });
}
