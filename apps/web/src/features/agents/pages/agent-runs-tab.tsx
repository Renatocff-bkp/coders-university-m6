import { useEffect } from 'react';
import { useSearchParams } from 'react-router';

import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { useAgentRuns } from '@/features/runs/hooks';
import {
  RunsTable,
  RunsTableSkeleton,
} from '@/features/runs/components/runs-table';
import { formatCount } from '@/lib/format';

import { ListPagination } from '../components/list-pagination';
import { RunAgentButton } from '../components/run-agent-button';
import { buildPageSearch, parsePageSearch, totalPages } from '../search-params';
import type { Agent } from '../types';
import { useAgentOutlet } from './agent-detail-page';

/** Aba Execuções (RF26). */
export function AgentRunsTab() {
  const { agent } = useAgentOutlet();
  const [searchParams, setSearchParams] = useSearchParams();
  const { page, invalid } = parsePageSearch(searchParams);
  const query = useAgentRuns(agent.id, page);
  const pages = query.data ? totalPages(query.data.total) : 1;
  const outOfRange =
    query.data !== undefined && !query.isPlaceholderData && page > pages;

  useEffect(() => {
    if (invalid || outOfRange) {
      setSearchParams(
        new URLSearchParams(buildPageSearch(outOfRange ? pages : page)),
        { replace: true },
      );
    }
  }, [invalid, outOfRange, page, pages, setSearchParams]);

  return (
    <section aria-labelledby="runs-heading" className="flex flex-col gap-4">
      <title>{pageTitle(`Execuções · ${agent.name}`)}</title>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="runs-heading" className="text-xl font-semibold">
          Execuções
        </h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          {query.data
            ? `${formatCount(query.data.total)} ${query.data.total === 1 ? 'execução' : 'execuções'}`
            : ' '}
        </p>
      </div>
      <RunsBody agent={agent} query={query} />
      {query.data && query.data.items.length > 0 && (
        <ListPagination
          page={Math.min(page, pages)}
          totalPages={pages}
          searchFor={buildPageSearch}
        />
      )}
    </section>
  );
}

function RunsBody({
  agent,
  query,
}: {
  agent: Agent;
  query: ReturnType<typeof useAgentRuns>;
}) {
  if (query.isPending) return <RunsTableSkeleton />;
  if (query.isError) {
    return (
      <QueryError
        title="Não foi possível carregar as execuções."
        description="Verifique se a API está rodando e tente de novo."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const { items, total } = query.data;
  if (items.length === 0) {
    if (total > 0) return <RunsTableSkeleton />;
    return (
      <Empty className="border bg-card">
        <EmptyHeader>
          <EmptyTitle>
            <h3 className="text-base font-semibold">Nenhuma execução ainda</h3>
          </EmptyTitle>
          <EmptyDescription>
            As execuções manuais e agendadas deste agente aparecem aqui.
          </EmptyDescription>
        </EmptyHeader>
        {agent.runnable.manual && (
          <EmptyContent>
            <RunAgentButton agent={agent} variant="default" />
          </EmptyContent>
        )}
      </Empty>
    );
  }
  return <RunsTable runs={items} busy={query.isPlaceholderData} />;
}
