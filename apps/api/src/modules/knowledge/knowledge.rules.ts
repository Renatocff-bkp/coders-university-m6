// Regras puras da base de conhecimento (spec 005): normalização, hash,
// nomes e mensagens seguras. Sem Nest, banco ou SDKs.
import { createHash, randomUUID } from 'node:crypto';

export const COLLECTION_NAME_MAX = 80;
export const COLLECTION_DESCRIPTION_MAX = 500;
export const DOCUMENT_TITLE_MAX = 200;
/** Trechos mostrados no detalhe do documento (RF13). */
export const PREVIEW_CHUNKS = 5;
export const DOCUMENTS_PAGE_SIZE = 20;

/**
 * Normaliza o texto extraído (RF9): quebras `\n`, sem caracteres de controle,
 * espaços repetidos colapsados, no máximo uma linha em branco seguida. Mantém
 * parágrafos e títulos Markdown.
 */
export function normalizeText(text: string): string {
  return (
    text
      .replace(/^﻿/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\f/g, '\n\n')
      .replace(/\t/g, ' ')
      .replace(/ /g, ' ')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000E-\u001F\u007F]/g, '')
      .replace(/ {2,}/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** SHA-256 do texto normalizado: deduplicação por coleção (RF7). */
export function contentHash(normalized: string): string {
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/** Id e namespace de uma coleção nova (namespace imutável, RF1). */
export function newCollectionIdentity(): { id: string; namespace: string } {
  const id = randomUUID();
  return { id, namespace: `kc_${id.replace(/-/g, '')}` };
}

export function normalizeName(name: string): string {
  return name.trim();
}

/** Título de um documento enviado como arquivo: o nome sem a extensão. */
export function titleFromFileName(fileName: string): string {
  const base = fileName
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .trim();
  const title = base || fileName.trim() || 'Documento';
  return title.slice(0, DOCUMENT_TITLE_MAX);
}

/**
 * O multer entrega o nome do arquivo lido como latin1; nomes com acento
 * chegam corrompidos. Reinterpreta como UTF-8 quando isso dá um texto válido.
 */
export function decodeFileName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
}

export const FAILURE_CATEGORIES = [
  'invalid_content',
  'no_text',
  'too_large',
  'duplicate',
  'missing_key',
  'auth',
  'rate_limit',
  'provider_unavailable',
  'timeout',
  'vector_store',
  'interrupted',
  'unknown',
] as const;
export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

/** Mensagem segura gravada em `knowledge_documents.error` (RF9). */
export const FAILURE_MESSAGES: Record<FailureCategory, string> = {
  invalid_content:
    'Não foi possível ler o arquivo: ele parece corrompido ou não está no formato indicado pela extensão.',
  no_text: 'Nenhum texto encontrado no arquivo.',
  too_large:
    'O texto extraído passa do limite permitido. Divida o documento em partes menores.',
  duplicate: 'Esse conteúdo já existe nesta coleção.',
  missing_key:
    'A chave do provedor de embeddings (OPENAI_API_KEY) não está configurada na API.',
  auth: 'O provedor de embeddings recusou a chave configurada na API.',
  rate_limit:
    'O provedor de embeddings atingiu o limite de uso. Tente de novo em alguns minutos.',
  provider_unavailable:
    'O provedor de embeddings está indisponível. Tente de novo mais tarde.',
  timeout: 'O processamento demorou demais e foi interrompido.',
  vector_store:
    'O índice vetorial (Pinecone) não está acessível. Rode `bun run infra:up` e envie de novo.',
  interrupted: 'Processamento interrompido; envie o arquivo de novo.',
  unknown: 'Falha inesperada ao processar o documento.',
};
