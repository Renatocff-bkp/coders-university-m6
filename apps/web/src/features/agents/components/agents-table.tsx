import { ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router';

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
import { formatDateTime, formatRelative } from '@/lib/format';

import type { Agent } from '../types';
import { AgentStatusBadge } from './agent-status-badge';
import { ModelName } from './model-name';
import { RunModes } from './run-modes';

const WIDE_QUERY = '(min-width: 640px)';

/**
 * Lista de agentes: tabela densa a partir de 640px e lista empilhada de links
 * abaixo disso (marcação própria, não a tabela escondida por CSS).
 */
export function AgentsTable({
  agents,
  busy,
}: {
  agents: Agent[];
  busy?: boolean;
}) {
  const wide = useMediaQuery(WIDE_QUERY);
  return wide ? (
    <AgentsWideTable agents={agents} busy={busy} />
  ) : (
    <AgentsStackedList agents={agents} busy={busy} />
  );
}

function AgentsWideTable({
  agents,
  busy,
}: {
  agents: Agent[];
  busy?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card" aria-busy={busy}>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-10 w-[42%] pl-4">Agente</TableHead>
            <TableHead className="h-10 w-[18%]">Modelo</TableHead>
            <TableHead className="h-10 w-[16%]">Como roda</TableHead>
            <TableHead className="h-10 w-[11%]">Status</TableHead>
            <TableHead className="h-10 w-[13%] pr-4">Atualizado</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {agents.map((agent) => (
            <TableRow
              key={agent.id}
              className="relative h-11 has-[a:focus-visible]:bg-muted/60"
            >
              <TableCell className="py-1 pl-4">
                <Link
                  to={`/agents/${agent.id}`}
                  className="block truncate leading-5 font-medium text-foreground outline-none after:absolute after:inset-0 after:rounded-sm focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
                >
                  {agent.name}
                </Link>
                {agent.description && (
                  <p className="truncate text-xs leading-4 text-muted-foreground">
                    {agent.description}
                  </p>
                )}
              </TableCell>
              <TableCell className="truncate py-1">
                <ModelName model={agent.model} />
              </TableCell>
              <TableCell className="py-1">
                <RunModes triggers={agent.triggers} />
              </TableCell>
              <TableCell className="py-1">
                <AgentStatusBadge status={agent.status} />
              </TableCell>
              <TableCell className="py-1 pr-4 text-muted-foreground tabular-nums">
                <time
                  dateTime={agent.updatedAt}
                  title={formatDateTime(agent.updatedAt)}
                >
                  {formatRelative(agent.updatedAt)}
                </time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function AgentsStackedList({
  agents,
  busy,
}: {
  agents: Agent[];
  busy?: boolean;
}) {
  return (
    <ul
      className="divide-y overflow-hidden rounded-xl border bg-card"
      aria-busy={busy}
    >
      {agents.map((agent) => (
        <li key={agent.id}>
          <Link
            to={`/agents/${agent.id}`}
            className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium">{agent.name}</span>
                <AgentStatusBadge status={agent.status} />
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <ModelName model={agent.model} className="truncate" />
                <RunModes triggers={agent.triggers} />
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

export function AgentsTableSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card" aria-busy="true">
      <span className="sr-only">Carregando agentes…</span>
      <div className="flex h-10 items-center gap-4 border-b px-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="ml-auto h-3 w-16" />
      </div>
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="flex h-14 items-center gap-6 border-b px-4 last:border-0"
        >
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="hidden h-3.5 w-24 sm:block" />
          <Skeleton className="hidden h-5 w-14 rounded-full sm:block" />
        </div>
      ))}
    </div>
  );
}
