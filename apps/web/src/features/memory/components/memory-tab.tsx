import { BrainIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { ListPagination } from '@/features/agents/components/list-pagination';
import { useAgentOutlet } from '@/features/agents/pages/agent-detail-page';
import {
  buildPageSearch,
  parsePageSearch,
  totalPages,
} from '@/features/agents/search-params';
import { formatCount, formatDateTime } from '@/lib/format';

import { useAgentMemories } from '../hooks';
import type { AgentMemory } from '../types';
import { ForgetMemoryDialog } from './forget-memory-dialog';

/** Aba Memória (spec 004, RF20): o que o agente guardou entre execuções. */
export function AgentMemoryTab() {
  const { agent } = useAgentOutlet();
  const [searchParams, setSearchParams] = useSearchParams();
  const { page, invalid } = parsePageSearch(searchParams);
  const query = useAgentMemories(agent.id, page);
  const [forgetting, setForgetting] = useState<AgentMemory | null>(null);
  // Botão que abriu o diálogo, para devolver o foco ao fechar.
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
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
    <section aria-labelledby="memory-heading" className="flex flex-col gap-4">
      <title>{pageTitle(`Memória · ${agent.name}`)}</title>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="memory-heading"
          ref={heading}
          tabIndex={-1}
          className="text-xl font-semibold outline-none"
        >
          Memória
        </h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          {query.data
            ? `${formatCount(query.data.total)} ${query.data.total === 1 ? 'memória' : 'memórias'}`
            : ' '}
        </p>
      </div>
      {!agent.memory.enabled && (
        <Alert>
          <AlertTitle>A memória deste agente está desligada</AlertTitle>
          <AlertDescription>
            As memórias abaixo ficam guardadas, mas não são usadas nas
            execuções. Ligue a memória em Editar para voltar a usá-las.
          </AlertDescription>
        </Alert>
      )}
      <MemoryBody
        query={query}
        onForget={(memory, button) => {
          opener.current = button;
          setForgetting(memory);
        }}
      />
      {query.data && query.data.items.length > 0 && (
        <ListPagination
          page={Math.min(page, pages)}
          totalPages={pages}
          searchFor={buildPageSearch}
        />
      )}
      <ForgetMemoryDialog
        agentId={agent.id}
        memory={forgetting}
        onClose={() => setForgetting(null)}
        returnFocus={() => opener.current}
        fallbackFocus={() => heading.current}
      />
    </section>
  );
}

function MemoryBody({
  query,
  onForget,
}: {
  query: ReturnType<typeof useAgentMemories>;
  onForget: (memory: AgentMemory, button: HTMLElement) => void;
}) {
  if (query.isPending) return <MemoryListSkeleton />;
  if (query.isError) {
    return (
      <QueryError
        title="Não foi possível carregar a memória."
        description="Verifique se a API está rodando e tente de novo."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const { items, total } = query.data;
  if (items.length === 0) {
    if (total > 0) return <MemoryListSkeleton />;
    return (
      <Empty className="border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BrainIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>
            <h3 className="text-base font-semibold">Nenhuma memória ainda</h3>
          </EmptyTitle>
          <EmptyDescription>
            Durante uma execução, o agente guarda aqui os fatos que valem para
            as próximas: preferências, decisões e resultados que pode
            reaproveitar.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ul
      aria-label="Memórias do agente"
      className="flex flex-col divide-y rounded-xl border bg-card"
      aria-busy={query.isPlaceholderData || undefined}
    >
      {items.map((memory) => (
        <li
          key={memory.id}
          className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className="max-w-[68ch] text-sm break-words whitespace-pre-wrap">
              {memory.content}
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <time dateTime={memory.createdAt}>
                {formatDateTime(memory.createdAt)}
              </time>
              {memory.sourceRun ? (
                <Link
                  to={`/runs/${memory.sourceRun.id}`}
                  className="text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
                >
                  Execução{' '}
                  <span className="font-mono">
                    {memory.sourceRun.id.slice(0, 8)}
                  </span>
                </Link>
              ) : (
                <span>Execução apagada</span>
              )}
              {memory.sourceVersionNumber !== null && (
                <span>Versão {memory.sourceVersionNumber}</span>
              )}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 self-start text-muted-foreground hover:text-destructive"
            onClick={(event) => onForget(memory, event.currentTarget)}
            aria-label={`Esquecer memória: ${summary(memory.content)}`}
          >
            <Trash2Icon data-icon="inline-start" aria-hidden="true" />
            Esquecer
          </Button>
        </li>
      ))}
    </ul>
  );
}

function summary(content: string): string {
  const text = content.replace(/\s+/g, ' ').trim();
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

function MemoryListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <span className="sr-only">Carregando memória…</span>
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}
