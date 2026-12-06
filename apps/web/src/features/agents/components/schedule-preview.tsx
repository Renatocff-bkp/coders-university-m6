import { useMemo } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { useCronTools } from '@/hooks/use-cron-tools';
import { formatRunInZone, formatTimeZoneName } from '@/lib/format';
import { cn } from '@/lib/utils';

const RUN_COUNT = 3;

interface SchedulePreviewProps {
  expression: string;
  timeZone: string;
  /** Mostra a expressão crua como detalhe secundário (detalhe do agente). */
  showExpression?: boolean;
  className?: string;
}

/**
 * Leitura humana da agenda: frase em português, fuso e as próximas execuções
 * previstas no fuso do agente. Usado no detalhe e na pré-visualização ao vivo
 * do formulário.
 */
export function SchedulePreview({
  expression,
  timeZone,
  showExpression = false,
  className,
}: SchedulePreviewProps) {
  const { tools, failed } = useCronTools();

  const reading = useMemo(() => {
    if (!tools || !tools.validateCron(expression).valid) return undefined;
    try {
      return {
        phrase: tools.describeCron(expression),
        runs: tools.nextRuns(expression, timeZone, RUN_COUNT),
      };
    } catch {
      return undefined;
    }
  }, [tools, expression, timeZone]);

  if (failed) {
    return (
      <p className={cn('text-muted-foreground', className)}>
        Não foi possível ler a agenda.
      </p>
    );
  }

  if (!tools) {
    return (
      <div className={cn('flex flex-col gap-2', className)} aria-busy="true">
        <span className="sr-only">Carregando agenda…</span>
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-40" />
      </div>
    );
  }

  if (!reading) {
    return (
      <p className={cn('text-muted-foreground', className)}>
        Expressão inválida.
      </p>
    );
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <p className="font-medium text-amber">{reading.phrase}</p>
      <p className="text-muted-foreground">{formatTimeZoneName(timeZone)}</p>
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          Próximas execuções previstas
        </p>
        <ol className="flex flex-col gap-0.5 tabular-nums">
          {reading.runs.map((run) => (
            <li key={run.toISOString()}>
              <time dateTime={run.toISOString()}>
                {formatRunInZone(run, timeZone)}
              </time>
            </li>
          ))}
        </ol>
      </div>
      {showExpression && (
        <p className="text-xs text-muted-foreground">
          Expressão{' '}
          <code translate="no" className="font-mono text-foreground">
            {expression}
          </code>
        </p>
      )}
    </div>
  );
}
