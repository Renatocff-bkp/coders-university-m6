// Validação do tipo de arquivo pela extensão e pela assinatura (RF6).
import type { KnowledgeFormat, RejectionReason } from './knowledge.types.js';

export const ACCEPTED_EXTENSIONS: Record<string, KnowledgeFormat> = {
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.txt': 'text',
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.doc': 'doc',
};

export const MIME_TYPES: Record<KnowledgeFormat, string> = {
  markdown: 'text/markdown',
  text: 'text/plain',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
};

const PDF_MAGIC = Buffer.from('%PDF-', 'latin1');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const DOCX_ENTRY = Buffer.from('word/document.xml', 'latin1');

export type SignatureCheck =
  | { ok: true; format: KnowledgeFormat }
  | { ok: false; reason: RejectionReason; message: string };

export function extensionOf(fileName: string): string {
  const match = /\.[^.\\/]+$/.exec(fileName.trim());
  return match ? match[0].toLowerCase() : '';
}

/** Confere extensão e conteúdo; não extrai o texto (é rápido). */
export function checkFile(fileName: string, buffer: Buffer): SignatureCheck {
  const format = ACCEPTED_EXTENSIONS[extensionOf(fileName)];
  if (!format) {
    return {
      ok: false,
      reason: 'unsupported_type',
      message: 'Tipo não suportado. Envie .md, .txt, .pdf, .docx ou .doc.',
    };
  }
  if (buffer.length === 0) {
    return { ok: false, reason: 'empty', message: 'O arquivo está vazio.' };
  }
  if (!matchesSignature(format, buffer)) {
    return {
      ok: false,
      reason: 'invalid_content',
      message: `O conteúdo não corresponde a um arquivo ${extensionOf(fileName)} válido.`,
    };
  }
  return { ok: true, format };
}

function matchesSignature(format: KnowledgeFormat, buffer: Buffer): boolean {
  switch (format) {
    case 'pdf':
      // O cabeçalho pode vir depois de alguns bytes de lixo (até 1 KB).
      return buffer.subarray(0, 1024).includes(PDF_MAGIC);
    case 'docx':
      return startsWith(buffer, ZIP_MAGIC) && buffer.includes(DOCX_ENTRY);
    case 'doc':
      return startsWith(buffer, OLE_MAGIC);
    case 'markdown':
    case 'text':
      return isUtf8Text(buffer);
  }
}

function startsWith(buffer: Buffer, prefix: Buffer): boolean {
  return (
    buffer.length >= prefix.length &&
    buffer.subarray(0, prefix.length).equals(prefix)
  );
}

function isUtf8Text(buffer: Buffer): boolean {
  if (buffer.includes(0)) {
    return false;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}
