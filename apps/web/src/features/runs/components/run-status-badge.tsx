import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

import type { RunStatus } from '../types';

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  queued: 'Na fila',
  running: 'Executando',
  waiting_input: 'Aguardando resposta',
  waiting_approval: 'Aguardando aprovação',
  succeeded: 'Concluída',
  failed: 'Falhou',
  cancelled: 'Cancelada',
};

const VARIANTS = {
  queued: 'secondary',
  running: 'info',
  waiting_input: 'outline',
  waiting_approval: 'outline',
  succeeded: 'success',
  failed: 'destructive',
  cancelled: 'outline',
} as const satisfies Record<RunStatus, string>;

/** Mapeamento de status do DESIGN_SYSTEM.md; `running` com ponto pulsante. */
export function RunStatusBadge({
  status,
  className,
}: {
  status: RunStatus;
  className?: string;
}) {
  return (
    <Badge variant={VARIANTS[status]} className={className}>
      {status === 'running' && (
        <span
          aria-hidden="true"
          className={cn(
            'size-1.5 rounded-full bg-current motion-safe:animate-pulse',
          )}
        />
      )}
      {RUN_STATUS_LABELS[status]}
    </Badge>
  );
}
