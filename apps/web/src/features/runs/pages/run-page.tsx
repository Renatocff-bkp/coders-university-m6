import { CircleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { ModelName } from '@/features/agents/components/model-name';
import { useAgent } from '@/features/agents/hooks';
import { isApiError } from '@/lib/api-client';
import {
  formatCostUsd,
  formatDateTime,
  formatDuration,
  formatTokens,
} from '@/lib/format';

import { RunOrigin } from '../components/run-origin';
import {
  RUN_STATUS_LABELS,
  RunStatusBadge,
} from '../components/run-status-badge';
import { useRun } from '../hooks';
import { isActiveRun, type Run } from '../types';

/** Página da execução (RF25). Atualiza a cada 2 s enquanto não termina. */
export function RunPage() {
  const { id = '' } = useParams();
  const query = useRun(id);
  const run = query.data;
  const shortId = id.slice(0, 8);

  useBreadcrumbs([
    { label: 'Agentes', to: '/agents' },
    ...(run
      ? [{ label: run.agent.name, to: `/agents/${run.agent.id}/runs` }]
      : []),
    { label: `Execução ${shortId}` },
  ]);

  const notFound =
    query.isError &&
    isApiError(query.error) &&
    (query.error.status === 404 || query.error.status === 400);

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <title>
        {pageTitle(
          run
            ? `Execução ${shortId} · ${run.agent.name}`
            : notFound
              ? 'Execução não encontrada'
              : `Execução ${shortId}`,
        )}
      </title>
      {query.isPending ? (
        <RunSkeleton />
      ) : notFound ? (
        <Empty className="mx-auto mt-6 max-w-lg border bg-card">
          <EmptyHeader>
            <EmptyTitle>
              <h1 className="text-xl font-semibold">Execução não encontrada</h1>
            </EmptyTitle>
            <EmptyDescription>
              A execução não existe ou o endereço está incorreto.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to="/agents">Ver agentes</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : query.isError ? (
        <QueryError
          title="Não foi possível carregar a execução."
          description="Verifique se a API está rodando e tente de novo."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <RunDetail run={query.data} />
      )}
    </div>
  );
}

function RunDetail({ run }: { run: Run }) {
  const agent = useAgent(run.agent.id);
  const active = isActiveRun(run);

  return (
    <>
      <header className="flex flex-col gap-3 border-b pb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">
            Execução{' '}
            <span className="font-mono text-2xl">{run.id.slice(0, 8)}</span>
          </h1>
          <RunStatusBadge status={run.status} />
        </div>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <RunOrigin
            trigger={run.trigger}
            scheduledFor={run.scheduledFor}
            timeZone={agent.data?.triggers.cron.timezone}
          />
          <Link
            to={`/agents/${run.agent.id}`}
            className="font-medium text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
          >
            {run.agent.name}
          </Link>
          <Link
            to={`/agents/${run.agent.id}/versions/${run.version}`}
            className="text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none tabular-nums"
          >
            Versão {run.version}
          </Link>
        </p>
        {/* Anuncia cada mudança de status para leitores de tela (RF25). */}
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          Status da execução: {RUN_STATUS_LABELS[run.status]}
        </p>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,68ch)_320px] lg:gap-12">
        <div className="order-2 flex min-w-0 flex-col gap-8 lg:order-1">
          {run.status === 'failed' && run.error && (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden="true" />
              <AlertTitle>A execução falhou</AlertTitle>
              <AlertDescription>{run.error}</AlertDescription>
            </Alert>
          )}

          <section aria-labelledby="run-input">
            <h2 id="run-input" className="mb-3 text-xl font-semibold">
              Entrada
            </h2>
            <pre className="max-w-[68ch] rounded-xl border bg-muted/40 p-4 font-mono text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {run.input}
            </pre>
          </section>

          {run.status !== 'failed' && (
            <section aria-labelledby="run-output" aria-busy={active}>
              <h2 id="run-output" className="mb-3 text-xl font-semibold">
                Saída
              </h2>
              {run.output !== null ? (
                <div className="max-w-[68ch] font-serif text-[17px] leading-[1.65] whitespace-pre-wrap break-words text-foreground [overflow-wrap:anywhere]">
                  {run.output}
                </div>
              ) : (
                <p className="text-muted-foreground">
                  {active
                    ? 'A saída aparece aqui quando a execução terminar.'
                    : 'Sem saída.'}
                </p>
              )}
            </section>
          )}

          {run.steps.length > 0 && (
            <section aria-labelledby="run-steps">
              <h2 id="run-steps" className="mb-3 text-xl font-semibold">
                Passos
              </h2>
              <ol className="flex flex-col gap-2">
                {run.steps.map((step) => (
                  <li key={step.index} className="rounded-xl border bg-card">
                    <details>
                      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                        <span className="font-medium tabular-nums">
                          Passo {step.index + 1}
                        </span>
                        <span className="text-muted-foreground">
                          {STEP_LABELS[step.type]}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {formatTokens(step.inputTokens)} entrada ·{' '}
                          {formatTokens(step.outputTokens)} saída
                        </span>
                      </summary>
                      <div className="border-t px-4 py-3 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {step.text || '—'}
                      </div>
                    </details>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside
          aria-label="Detalhes da execução"
          className="order-1 lg:order-2 lg:sticky lg:top-20"
        >
          <dl className="flex flex-col divide-y rounded-xl border bg-card">
            <RailItem term="Modelo">
              <ModelName model={run.model} className="font-medium" />
            </RailItem>
            <RailItem term="Datas">
              <DateLine label="Criada" value={run.createdAt} />
              <DateLine label="Iniciada" value={run.startedAt} />
              <DateLine label="Terminada" value={run.finishedAt} />
            </RailItem>
            <RailItem term="Duração">
              <span className="tabular-nums">
                {formatDuration(run.durationMs)}
              </span>
            </RailItem>
            <RailItem term="Tokens">
              <TokenLine label="Entrada" value={run.inputTokens} />
              <TokenLine label="Saída" value={run.outputTokens} />
              <TokenLine label="Total" value={run.totalTokens} />
            </RailItem>
            <RailItem term="Custo estimado">
              <span className="font-medium tabular-nums">
                {formatCostUsd(run.costUsd)}
              </span>
            </RailItem>
          </dl>
        </aside>
      </div>
    </>
  );
}

const STEP_LABELS: Record<Run['steps'][number]['type'], string> = {
  model: 'Modelo',
  tool_call: 'Chamada de ferramenta',
  tool_result: 'Resultado de ferramenta',
  error: 'Erro',
};

function RailItem({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 p-4">
      <dt className="text-xs font-medium text-muted-foreground">{term}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function DateLine({ label, value }: { label: string; value: string | null }) {
  return (
    <p className="flex justify-between gap-3 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      {value ? (
        <time dateTime={value}>{formatDateTime(value)}</time>
      ) : (
        <span aria-label="ainda não">—</span>
      )}
    </p>
  );
}

function TokenLine({ label, value }: { label: string; value: number | null }) {
  return (
    <p className="flex justify-between gap-3 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      <span>{formatTokens(value)}</span>
    </p>
  );
}

function RunSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <span className="sr-only">Carregando execução…</span>
      <Skeleton className="h-8 w-64 max-w-full" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,68ch)_320px]">
        <div className="order-2 flex flex-col gap-3 lg:order-1">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-4 w-full" />
          ))}
        </div>
        <Skeleton className="order-1 h-64 rounded-xl lg:order-2" />
      </div>
    </div>
  );
}
