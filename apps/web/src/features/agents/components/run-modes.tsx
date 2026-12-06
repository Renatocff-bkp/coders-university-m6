import { cn } from '@/lib/utils';

import type { Agent } from '../types';

/**
 * "Como roda": cobalto = execução manual, âmbar = agenda. As cores carregam
 * informação e são as mesmas na lista, no detalhe e no formulário.
 */
export function RunModes({
  triggers,
  className,
}: {
  triggers: Agent['triggers'];
  className?: string;
}) {
  const manual = triggers.endpoint.enabled;
  const scheduled = triggers.cron.enabled;
  if (!manual && !scheduled) {
    return (
      <span className={cn('text-muted-foreground', className)}>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Nenhuma forma de execução</span>
      </span>
    );
  }
  return (
    <span
      className={cn(
        'inline-flex flex-wrap items-center gap-x-3 gap-y-1',
        className,
      )}
    >
      {manual && <RunModeTag kind="manual" />}
      {scheduled && <RunModeTag kind="scheduled" />}
    </span>
  );
}

export function RunModeTag({
  kind,
  label,
}: {
  kind: 'manual' | 'scheduled' | 'agent';
  label?: string;
}) {
  const manual = kind === 'manual';
  // Neutro para o trigger Agent: cobalto e âmbar já têm significado.
  const color =
    kind === 'agent'
      ? 'text-foreground'
      : manual
        ? 'text-cobalt'
        : 'text-amber';
  const dot =
    kind === 'agent' ? 'bg-foreground' : manual ? 'bg-cobalt' : 'bg-amber';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        color,
      )}
    >
      <span
        aria-hidden="true"
        className={cn('size-2 shrink-0 rounded-full', dot)}
      />
      {label ??
        (kind === 'agent' ? 'Por agente' : manual ? 'Manual' : 'Agendado')}
    </span>
  );
}
