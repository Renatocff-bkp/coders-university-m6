// Validação dos arquivos no navegador (RF24). A API valida de novo, inclusive
// a assinatura do conteúdo; aqui só evitamos enviar o que já sabemos inválido.

export const ACCEPTED_EXTENSIONS = [
  '.md',
  '.markdown',
  '.txt',
  '.pdf',
  '.docx',
  '.doc',
] as const;

export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.join(',');

export interface SelectedFile {
  /** Chave estável para a lista (nome + tamanho + data). */
  key: string;
  file: File;
  error: string | null;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function checkFile(file: File, maxBytes: number): string | null {
  if (
    !(ACCEPTED_EXTENSIONS as readonly string[]).includes(extensionOf(file.name))
  ) {
    return 'Tipo não aceito. Use .md, .txt, .pdf, .docx ou .doc.';
  }
  if (file.size === 0) {
    return 'Arquivo vazio.';
  }
  if (file.size > maxBytes) {
    return `Maior que ${formatBytes(maxBytes)}.`;
  }
  return null;
}

/** Junta a seleção nova à atual, sem repetir arquivos. */
export function addFiles(
  current: SelectedFile[],
  incoming: Iterable<File>,
  maxBytes: number,
): SelectedFile[] {
  const keys = new Set(current.map((item) => item.key));
  const next = [...current];
  for (const file of incoming) {
    const key = fileKey(file);
    if (keys.has(key)) continue;
    keys.add(key);
    next.push({ key, file, error: checkFile(file, maxBytes) });
  }
  return next;
}

const sizeFormatter = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 1,
});

/** Tamanho legível ("820 B", "12,4 KB", "25 MB"). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${sizeFormatter.format(bytes / 1024)} KB`;
  return `${sizeFormatter.format(bytes / (1024 * 1024))} MB`;
}
