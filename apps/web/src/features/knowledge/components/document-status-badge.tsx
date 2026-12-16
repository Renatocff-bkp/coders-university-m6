import { Badge } from '@/components/ui/badge';

import type { DocumentStatus } from '../types';

export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  pending: 'Na fila',
  processing: 'Processando',
  ready: 'Pronto',
  failed: 'Falhou',
};

const VARIANTS = {
  pending: 'secondary',
  processing: 'info',
  ready: 'success',
  failed: 'destructive',
} as const satisfies Record<DocumentStatus, string>;

/** Mesmo mapeamento de cores do status de execução (DESIGN_SYSTEM.md). */
export function DocumentStatusBadge({ status }: { status: DocumentStatus }) {
  return (
    <Badge variant={VARIANTS[status]}>
      {status === 'processing' && (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
        />
      )}
      {DOCUMENT_STATUS_LABELS[status]}
    </Badge>
  );
}
