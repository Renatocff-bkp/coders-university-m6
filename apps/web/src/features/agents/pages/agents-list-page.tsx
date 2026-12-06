import { PlusIcon } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { formatCount } from '@/lib/format';

import { AgentsTable, AgentsTableSkeleton } from '../components/agents-table';
import { ListPagination } from '../components/list-pagination';
import { StatusFilter } from '../components/status-filter';
import { useAgents } from '../hooks';
import type { AgentStatusFilter } from '../types';
import { buildListSearch, parseListSearch, totalPages } from '../search-params';

const COUNT_LABEL: Record<AgentStatusFilter, [string, string]> = {
  active: ['agente ativo', 'agentes ativos'],
  archived: ['agente arquivado', 'agentes arquivados'],
  all: ['agente', 'agentes'],
};

export function AgentsListPage() {
  useBreadcrumbs([{ label: 'Agentes' }]);
  const [searchParams, setSearchParams] = useSearchParams();
  const { status, page, invalid } = parseListSearch(searchParams);
  const query = useAgents({ status, page });
  const pages = query.data ? totalPages(query.data.total) : 1;

  // URL inválida ou página fora do intervalo: corrige sem nova entrada no histórico.
  const outOfRange =
    query.data !== undefined && !query.isPlaceholderData && page > pages;
  useEffect(() => {
    if (invalid || outOfRange) {
      const target = outOfRange ? pages : page;
      setSearchParams(
        new URLSearchParams(buildListSearch({ status, page: target })),
        {
          replace: true,
        },
      );
    }
  }, [invalid, outOfRange, pages, page, status, setSearchParams]);

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
      <title>{pageTitle()}</title>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">Agentes</h1>
          <p className="text-muted-foreground tabular-nums" aria-live="polite">
            {query.data
              ? `${formatCount(query.data.total)} ${COUNT_LABEL[status][query.data.total === 1 ? 0 : 1]}`
              : ' '}
          </p>
        </div>
        <Button asChild>
          <Link to="/agents/new">
            <PlusIcon data-icon="inline-start" aria-hidden="true" />
            Novo agente
          </Link>
        </Button>
      </div>

      <StatusFilter value={status} />

      <ListBody status={status} query={query} />

      {query.data && query.data.items.length > 0 && (
        <ListPagination
          searchFor={(target) => buildListSearch({ status, page: target })}
          page={Math.min(page, pages)}
          totalPages={pages}
        />
      )}
    </div>
  );
}

function ListBody({
  status,
  query,
}: {
  status: AgentStatusFilter;
  query: ReturnType<typeof useAgents>;
}) {
  if (query.isPending) {
    return <AgentsTableSkeleton />;
  }
  if (query.isError) {
    return (
      <QueryError
        title="Não foi possível carregar os agentes."
        description="Verifique se a API está rodando e tente de novo."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const { items, total } = query.data;
  if (items.length === 0) {
    if (total > 0) {
      // Página além do fim: a correção da URL já está a caminho.
      return <AgentsTableSkeleton />;
    }
    return <EmptyList status={status} />;
  }
  return <AgentsTable agents={items} busy={query.isPlaceholderData} />;
}

function EmptyList({ status }: { status: AgentStatusFilter }) {
  if (status === 'active' || status === 'all') {
    return (
      <Empty className="border bg-card">
        <EmptyHeader>
          <EmptyTitle>
            <h2 className="text-base font-semibold">Nenhum agente ainda</h2>
          </EmptyTitle>
          <EmptyDescription>
            Crie o primeiro agente para começar.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link to="/agents/new">
              <PlusIcon data-icon="inline-start" aria-hidden="true" />
              Criar agente
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  return (
    <Empty className="border bg-card">
      <EmptyHeader>
        <EmptyTitle>
          <h2 className="text-base font-semibold">Nenhum agente arquivado.</h2>
        </EmptyTitle>
        <EmptyDescription>Agentes arquivados aparecem aqui.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
