import { ChevronRightIcon } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';

import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';

import { ListPagination } from '../components/list-pagination';
import { ModelName } from '../components/model-name';
import { useAgentVersions } from '../hooks';
import { buildPageSearch, parsePageSearch, totalPages } from '../search-params';
import { useAgentOutlet } from './agent-detail-page';

/** Aba Versões (RF27). */
export function AgentVersionsTab() {
  const { agent } = useAgentOutlet();
  const [searchParams, setSearchParams] = useSearchParams();
  const { page, invalid } = parsePageSearch(searchParams);
  const query = useAgentVersions(agent.id, page);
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
    <section aria-labelledby="versions-heading" className="flex flex-col gap-4">
      <title>{pageTitle(`Versões · ${agent.name}`)}</title>
      <div className="flex flex-col gap-1">
        <h2 id="versions-heading" className="text-xl font-semibold">
          Versões
        </h2>
        <p className="max-w-[68ch] text-sm text-muted-foreground">
          Cada mudança nas instruções ou no modelo cria uma versão nova. As
          execuções guardam a versão que usaram.
        </p>
      </div>
      {query.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Carregando versões…</span>
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : query.isError ? (
        <QueryError
          title="Não foi possível carregar as versões."
          description="Verifique se a API está rodando e tente de novo."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <ul
          className="divide-y overflow-hidden rounded-xl border bg-card"
          aria-busy={query.isPlaceholderData}
        >
          {query.data.items.map((version) => (
            <li key={version.number}>
              <Link
                to={`/agents/${agent.id}/versions/${version.number}`}
                className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
                  <span className="flex items-center gap-2 font-medium tabular-nums">
                    Versão {version.number}
                    {version.current && <Badge variant="success">Atual</Badge>}
                  </span>
                  <ModelName
                    model={version.model}
                    className="text-sm text-muted-foreground"
                  />
                  <time
                    dateTime={version.createdAt}
                    className="text-sm text-muted-foreground tabular-nums sm:ml-auto"
                  >
                    {formatDateTime(version.createdAt)}
                  </time>
                </span>
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {query.data && (
        <ListPagination
          page={Math.min(page, pages)}
          totalPages={pages}
          searchFor={buildPageSearch}
        />
      )}
    </section>
  );
}
