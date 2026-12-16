// Configuração da base de conhecimento (spec 005), lida do ambiente e
// validada no boot: valor inválido derruba a API com mensagem clara.

export const KNOWLEDGE_CONFIG = Symbol('KNOWLEDGE_CONFIG');

export interface KnowledgeConfig {
  /** Tamanho alvo de um trecho, em caracteres. */
  chunkSize: number;
  /** Sobreposição entre trechos vizinhos, em caracteres (< chunkSize). */
  chunkOverlap: number;
  maxFileBytes: number;
  maxFiles: number;
  maxTextChars: number;
  maxExtractedChars: number;
  /** Documentos processados ao mesmo tempo por instância. */
  maxConcurrency: number;
  /** Sem pulso há mais que isto, um documento em andamento é órfão (I6). */
  staleAfterMs: number;
  /** Trechos por busca quando não informado. */
  searchTopK: number;
  /** Liga pulso, varredura e reconciliação. Desligado nos testes. */
  timersEnabled: boolean;
}

export const KNOWLEDGE_DEFAULTS = {
  chunkSize: 1_000,
  chunkOverlap: 150,
  maxFileBytes: 26_214_400,
  maxFiles: 20,
  maxTextChars: 200_000,
  maxExtractedChars: 2_000_000,
  maxConcurrency: 2,
  staleAfterMs: 120_000,
  searchTopK: 5,
} as const;

export function loadKnowledgeConfig(
  env: Record<string, string | undefined> = process.env,
): KnowledgeConfig {
  const d = KNOWLEDGE_DEFAULTS;
  const config: KnowledgeConfig = {
    chunkSize: positiveInt(env, 'KNOWLEDGE_CHUNK_SIZE', d.chunkSize),
    chunkOverlap: nonNegativeInt(
      env,
      'KNOWLEDGE_CHUNK_OVERLAP',
      d.chunkOverlap,
    ),
    maxFileBytes: positiveInt(env, 'KNOWLEDGE_MAX_FILE_BYTES', d.maxFileBytes),
    maxFiles: positiveInt(env, 'KNOWLEDGE_MAX_FILES', d.maxFiles),
    maxTextChars: positiveInt(env, 'KNOWLEDGE_MAX_TEXT_CHARS', d.maxTextChars),
    maxExtractedChars: positiveInt(
      env,
      'KNOWLEDGE_MAX_EXTRACTED_CHARS',
      d.maxExtractedChars,
    ),
    maxConcurrency: positiveInt(
      env,
      'KNOWLEDGE_MAX_CONCURRENCY',
      d.maxConcurrency,
    ),
    staleAfterMs: positiveInt(env, 'KNOWLEDGE_STALE_AFTER_MS', d.staleAfterMs),
    searchTopK: positiveInt(env, 'KNOWLEDGE_SEARCH_TOP_K', d.searchTopK),
    timersEnabled: env.NODE_ENV !== 'test',
  };
  if (config.chunkSize < 100) {
    throw new Error('KNOWLEDGE_CHUNK_SIZE deve ser pelo menos 100.');
  }
  if (config.chunkOverlap >= config.chunkSize) {
    throw new Error(
      'KNOWLEDGE_CHUNK_OVERLAP deve ser menor que KNOWLEDGE_CHUNK_SIZE.',
    );
  }
  if (config.searchTopK > 20) {
    throw new Error('KNOWLEDGE_SEARCH_TOP_K deve ser no máximo 20.');
  }
  return config;
}

function positiveInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const value = nonNegativeInt(env, name, fallback);
  if (value <= 0) {
    throw new Error(
      `${name} deve ser um inteiro positivo (recebido: ${value}).`,
    );
  }
  return value;
}

function nonNegativeInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(
      `${name} deve ser um inteiro não negativo (recebido: ${raw}).`,
    );
  }
  return value;
}
