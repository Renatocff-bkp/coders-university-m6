import { cn } from '@/lib/utils';
import { HistoryIcon } from 'lucide-react';
import { Link, useParams } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { isApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';

import { ModelName } from '../components/model-name';
import { CollectionList } from '../components/collection-list';
import { ToolList } from '../components/tool-list';
import { useAgent, useAgentVersion } from '../hooks';
import { EXECUTION_MODE_LABELS, formatTemperature } from '../types';

/** Página de uma versão, só leitura (RF27). */
export function AgentVersionPage() {
  const { id = '', number: rawNumber = '' } = useParams();
  const number = /^\d+$/.test(rawNumber) ? Number(rawNumber) : 0;
  const agent = useAgent(id);
  const query = useAgentVersion(id, number);
  const agentName = agent.data?.name ?? 'Agente';

  useBreadcrumbs([
    { label: 'Agentes', to: '/agents' },
    { label: agentName, to: `/agents/${id}` },
    { label: `Versão ${rawNumber}` },
  ]);

  const notFound =
    number < 1 ||
    (query.isError &&
      isApiError(query.error) &&
      (query.error.status === 404 || query.error.status === 400));

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <title>{pageTitle(`Versão ${rawNumber} · ${agentName}`)}</title>
      {notFound ? (
        <Empty className="mx-auto mt-6 max-w-lg border bg-card">
          <EmptyHeader>
            <EmptyTitle>
              <h1 className="text-xl font-semibold">Versão não encontrada</h1>
            </EmptyTitle>
            <EmptyDescription>
              A versão não existe ou o endereço está incorreto.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to={`/agents/${id}/versions`}>Ver versões</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : query.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <span className="sr-only">Carregando versão…</span>
          <Skeleton className="h-8 w-48" />
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-4 w-full max-w-[68ch]" />
          ))}
        </div>
      ) : query.isError ? (
        <QueryError
          title="Não foi possível carregar a versão."
          description="Verifique se a API está rodando e tente de novo."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          <header className="flex flex-col gap-2 border-b pb-6">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold tracking-tight tabular-nums">
                Versão {query.data.number}
              </h1>
              {query.data.current && <Badge variant="success">Atual</Badge>}
            </div>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <Link
                to={`/agents/${id}`}
                className="font-medium text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {agentName}
              </Link>
              <ModelName model={query.data.model} />
              <time dateTime={query.data.createdAt} className="tabular-nums">
                {formatDateTime(query.data.createdAt)}
              </time>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Ferramentas:</span>
              <ToolList tools={query.data.tools} />
              {query.data.requiresApproval && (
                <span className="text-xs font-medium">· Exige aprovação</span>
              )}
            </div>
            {query.data.knowledgeCollectionIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  Coleções consultadas:
                </span>
                <CollectionList ids={query.data.knowledgeCollectionIds} />
              </div>
            )}
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span>
                <span className="text-muted-foreground">Modo: </span>
                {EXECUTION_MODE_LABELS[query.data.executionMode]}
              </span>
              <span className="tabular-nums">
                <span className="text-muted-foreground">Temperatura: </span>
                {formatTemperature(query.data.temperature)}
              </span>
            </p>
          </header>
          {!query.data.current && agent.data && (
            <Alert>
              <HistoryIcon aria-hidden="true" />
              <AlertTitle>
                Versão anterior — a atual é a {agent.data.currentVersion}
              </AlertTitle>
              <AlertDescription>
                <Link
                  to={`/agents/${id}`}
                  className="underline underline-offset-4"
                >
                  Ver a configuração atual
                </Link>
              </AlertDescription>
            </Alert>
          )}
          <section aria-labelledby="version-instructions" className="min-w-0">
            <h2
              id="version-instructions"
              className="mb-4 text-xl font-semibold"
            >
              Instruções
            </h2>
            <div className="max-w-[68ch] font-serif text-[17px] leading-[1.65] whitespace-pre-wrap break-words text-foreground [overflow-wrap:anywhere]">
              {query.data.instructions}
            </div>
            <h3 className="mt-10 mb-2 text-base font-semibold">Objetivo</h3>
            <p
              className={cn(
                'max-w-[68ch] whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
                !query.data.objective && 'text-muted-foreground',
              )}
            >
              {query.data.objective ||
                'Sem objetivo definido: a entrada de cada execução é o objetivo.'}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
