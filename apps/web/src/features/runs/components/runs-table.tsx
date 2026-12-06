import { ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router';

import { InlineMarkdown } from '@/components/markdown';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useMediaQuery } from '@/hooks/use-media-query';
import {
  formatCostUsd,
  formatDateTime,
  formatDuration,
  formatRelative,
  formatTokens,
} from '@/lib/format';

import type { RunSummary } from '../types';
import { RunOrigin } from './run-origin';
import { RUN_STATUS_LABELS, RunStatusBadge } from './run-status-badge';

const WIDE_QUERY = '(min-width: 640px)';

/** Prévia da linha: o erro, se falhou; senão, a entrada em markdown compacto. */
function previewOf(run: RunSummary) {
  return run.status === 'failed' && run.error ? (
    run.error
  ) : (
    <InlineMarkdown>{run.inputPreview}</InlineMarkdown>
  );
}

function tokensOf(run: RunSummary): string {
  if (run.inputTokens === null && run.outputTokens === null) return '—';
  return `${formatTokens(run.inputTokens)} / ${formatTokens(run.outputTokens)}`;
}

/** Execuções do agente: tabela a partir de 640px, lista empilhada abaixo. */
export function RunsTable({
  runs,
  busy,
}: {
  runs: RunSummary[];
  busy?: boolean;
}) {
  const wide = useMediaQuery(WIDE_QUERY);
  return wide ? (
    <RunsWideTable runs={runs} busy={busy} />
  ) : (
    <RunsStackedList runs={runs} busy={busy} />
  );
}

function RunsWideTable({ runs, busy }: { runs: RunSummary[]; busy?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card" aria-busy={busy}>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-10 w-[13%] pl-4">Status</TableHead>
            <TableHead className="h-10 w-[11%]">Origem</TableHead>
            <TableHead className="h-10 w-[8%]">Versão</TableHead>
            <TableHead className="h-10 w-[30%]">Entrada</TableHead>
            <TableHead className="h-10 w-[11%] text-right">Tokens</TableHead>
            <TableHead className="h-10 w-[9%] text-right">Custo</TableHead>
            <TableHead className="h-10 w-[8%] text-right">Duração</TableHead>
            <TableHead className="h-10 w-[10%] pr-4">Criada</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run) => (
            <TableRow
              key={run.id}
              className="relative h-11 has-[a:focus-visible]:bg-muted/60"
            >
              <TableCell className="py-1 pl-4">
                <Link
                  to={`/runs/${run.id}`}
                  // O nome começa pelo texto visível (o status), como pede o WCAG 2.5.3.
                  aria-label={`${RUN_STATUS_LABELS[run.status]}, execução de ${formatDateTime(run.createdAt)}`}
                  className="outline-none after:absolute after:inset-0 after:rounded-sm focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
                >
                  <RunStatusBadge status={run.status} />
                </Link>
              </TableCell>
              <TableCell className="py-1">
                <RunOrigin
                  trigger={run.trigger}
                  scheduledFor={run.scheduledFor}
                  compact
                />
              </TableCell>
              <TableCell className="py-1 tabular-nums">
                v{run.version}
              </TableCell>
              <TableCell
                className={
                  run.status === 'failed'
                    ? 'truncate py-1 text-destructive'
                    : 'truncate py-1 text-muted-foreground'
                }
              >
                {previewOf(run)}
              </TableCell>
              <TableCell className="py-1 text-right tabular-nums">
                {tokensOf(run)}
              </TableCell>
              <TableCell className="py-1 text-right tabular-nums">
                {formatCostUsd(run.costUsd)}
              </TableCell>
              <TableCell className="py-1 text-right tabular-nums">
                {formatDuration(run.durationMs)}
              </TableCell>
              <TableCell className="py-1 pr-4 text-muted-foreground tabular-nums">
                <time
                  dateTime={run.createdAt}
                  title={formatDateTime(run.createdAt)}
                >
                  {formatRelative(run.createdAt)}
                </time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function RunsStackedList({
  runs,
  busy,
}: {
  runs: RunSummary[];
  busy?: boolean;
}) {
  return (
    <ul
      className="divide-y overflow-hidden rounded-xl border bg-card"
      aria-busy={busy}
    >
      {runs.map((run) => (
        <li key={run.id}>
          <Link
            to={`/runs/${run.id}`}
            className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <RunStatusBadge status={run.status} />
                <RunOrigin
                  trigger={run.trigger}
                  scheduledFor={run.scheduledFor}
                  compact
                />
                <span className="text-xs text-muted-foreground tabular-nums">
                  v{run.version}
                </span>
              </span>
              <span
                className={
                  run.status === 'failed'
                    ? 'truncate text-sm text-destructive'
                    : 'truncate text-sm'
                }
              >
                {previewOf(run)}
              </span>
              <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
                <time
                  dateTime={run.createdAt}
                  title={formatDateTime(run.createdAt)}
                >
                  {formatRelative(run.createdAt)}
                </time>
                <span>{formatDuration(run.durationMs)}</span>
                <span>{formatCostUsd(run.costUsd)}</span>
              </span>
            </span>
            <ChevronRightIcon
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function RunsTableSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card" aria-busy="true">
      <span className="sr-only">Carregando execuções…</span>
      {Array.from({ length: 5 }, (_, index) => (
        <div
          key={index}
          className="flex h-12 items-center gap-6 border-b px-4 last:border-0"
        >
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="hidden h-3.5 w-16 sm:block" />
        </div>
      ))}
    </div>
  );
}
