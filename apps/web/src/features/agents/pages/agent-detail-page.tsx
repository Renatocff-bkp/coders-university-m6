import { cn } from '@/lib/utils';
import { ArchiveIcon, EllipsisIcon, PencilIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, Outlet, useOutletContext, useParams } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatDateTime } from '@/lib/format';

import {
  AgentDetailSkeleton,
  AgentNotFound,
  ArchivedNotice,
  isAgentNotFound,
} from '../components/agent-states';
import { AgentStatusBadge } from '../components/agent-status-badge';
import { AgentTabs } from '../components/agent-tabs';
import { ArchiveAgentDialog } from '../components/archive-agent-dialog';
import { ModelName } from '../components/model-name';
import { RunAgentButton } from '../components/run-agent-button';
import { RunModeTag } from '../components/run-modes';
import { SchedulePreview } from '../components/schedule-preview';
import { ToolList } from '../components/tool-list';
import { useAgent } from '../hooks';
import { isKnownModel } from '../models';
import { EXECUTION_MODE_LABELS, formatTemperature, type Agent } from '../types';

/** O que as abas recebem do layout do detalhe. */
export interface AgentOutletContext {
  agent: Agent;
}

export function useAgentOutlet(): AgentOutletContext {
  return useOutletContext<AgentOutletContext>();
}

/**
 * Layout do detalhe (spec 002, RF22): carrega o agente, mostra o cabeçalho e
 * as abas Configuração, Execuções e Versões, que são rotas filhas.
 */
export function AgentDetailLayout() {
  const { id = '' } = useParams();
  const query = useAgent(id);
  const agent = query.data;

  useBreadcrumbs([
    { label: 'Agentes', to: '/agents' },
    {
      label:
        agent?.name ?? (query.isError ? 'Agente não encontrado' : 'Agente'),
    },
  ]);

  if (query.isPending) {
    return (
      <PageFrame>
        <title>{pageTitle()}</title>
        <AgentDetailSkeleton />
      </PageFrame>
    );
  }
  if (query.isError) {
    if (isAgentNotFound(query.error)) {
      return (
        <PageFrame>
          <title>{pageTitle('Agente não encontrado')}</title>
          <AgentNotFound />
        </PageFrame>
      );
    }
    return (
      <PageFrame>
        <title>{pageTitle()}</title>
        <QueryError
          title="Não foi possível carregar o agente."
          description="Verifique se a API está rodando e tente de novo."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </PageFrame>
    );
  }

  return (
    <PageFrame>
      <AgentHeader agent={query.data} />
      {query.data.status === 'archived' && <ArchivedNotice />}
      <AgentTabs agentId={query.data.id} />
      <Outlet context={{ agent: query.data } satisfies AgentOutletContext} />
    </PageFrame>
  );
}

/** Aba Configuração: o conteúdo do detalhe da 003, mais a versão no trilho. */
export function AgentConfigTab() {
  const { agent } = useAgentOutlet();
  return (
    <>
      <title>{pageTitle(agent.name)}</title>
      <AgentConfig agent={agent} />
    </>
  );
}

function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      {children}
    </div>
  );
}

function AgentHeader({ agent }: { agent: Agent }) {
  const [archiveOpen, setArchiveOpen] = useState(false);
  const archived = agent.status === 'archived';

  return (
    <>
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-3xl font-semibold tracking-tight break-words">
              {agent.name}
            </h1>
            <AgentStatusBadge status={agent.status} />
          </div>
          {agent.description && (
            <p className="max-w-[68ch] text-base text-muted-foreground break-words">
              {agent.description}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <RunAgentButton agent={agent} />
          {!archived && (
            <>
              <Button asChild>
                <Link to={`/agents/${agent.id}/edit`}>
                  <PencilIcon data-icon="inline-start" aria-hidden="true" />
                  Editar
                </Link>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Mais ações">
                    <EllipsisIcon aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setArchiveOpen(true)}
                    >
                      <ArchiveIcon aria-hidden="true" />
                      Arquivar agente
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </header>

      <ArchiveAgentDialog
        agent={agent}
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
      />
    </>
  );
}

function AgentConfig({ agent }: { agent: Agent }) {
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,68ch)_320px] lg:gap-12">
      <section
        aria-labelledby="instructions-heading"
        className="order-2 min-w-0 lg:order-1"
      >
        <h2 id="instructions-heading" className="mb-4 text-xl font-semibold">
          Instruções
        </h2>
        <div className="max-w-[68ch] font-serif text-[17px] leading-[1.65] whitespace-pre-wrap break-words text-foreground [overflow-wrap:anywhere]">
          {agent.instructions}
        </div>
        <h3 className="mt-10 mb-2 text-base font-semibold">Objetivo</h3>
        <p
          className={cn(
            'max-w-[68ch] whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
            !agent.objective && 'text-muted-foreground',
          )}
        >
          {agent.objective ||
            'Sem objetivo definido: a entrada de cada execução é o objetivo.'}
        </p>
      </section>

      <aside
        aria-label="Configuração"
        className="order-1 lg:order-2 lg:sticky lg:top-20"
      >
        <dl className="flex flex-col divide-y rounded-xl border bg-card">
          <RailItem term="Modelo">
            <ModelName model={agent.model} className="font-medium" />
            {!isKnownModel(agent.model) && (
              <p className="mt-1 text-xs text-destructive">
                Este modelo não está mais disponível. Escolha outro ao editar o
                agente.
              </p>
            )}
          </RailItem>
          <RailItem term="Temperatura">
            <span
              className={cn(
                'tabular-nums',
                agent.temperature === null && 'text-muted-foreground',
              )}
            >
              {formatTemperature(agent.temperature)}
            </span>
          </RailItem>
          <RailItem term="Modo de execução">
            <span className="font-medium">
              {EXECUTION_MODE_LABELS[agent.executionMode]}
            </span>
          </RailItem>
          <RailItem term="Ferramentas">
            <ToolList tools={agent.tools} />
            {agent.executionMode === 'single_shot' &&
              agent.tools.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Não usadas no modo single shot.
                </p>
              )}
            {agent.requiresApproval && (
              <p className="mt-1.5 text-xs font-medium">
                Exige aprovação
                {agent.executionMode === 'single_shot' && (
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    (não vale no modo single shot)
                  </span>
                )}
              </p>
            )}
          </RailItem>
          <RailItem term="Versão">
            <Link
              to={`/agents/${agent.id}/versions`}
              className="font-medium text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
            >
              Versão {agent.currentVersion}
            </Link>
          </RailItem>
          <RailItem term="Execução manual">
            {agent.triggers.endpoint.enabled ? (
              <RunModeTag kind="manual" label="Permitida" />
            ) : (
              <span className="text-muted-foreground">Desligada</span>
            )}
          </RailItem>
          <RailItem term="Agenda">
            {agent.triggers.cron.enabled && agent.triggers.cron.expression ? (
              <SchedulePreview
                expression={agent.triggers.cron.expression}
                timeZone={agent.triggers.cron.timezone}
                showExpression
              />
            ) : (
              <span className="text-muted-foreground">Sem agenda</span>
            )}
          </RailItem>
          <RailItem term="Ao terminar">
            <AgentChain chain={agent.triggers.agent} />
          </RailItem>
          <RailItem term="Datas">
            <DateLine label="Criado" value={agent.createdAt} />
            <DateLine label="Atualizado" value={agent.updatedAt} />
            {agent.archivedAt && (
              <DateLine label="Arquivado" value={agent.archivedAt} />
            )}
          </RailItem>
        </dl>
      </aside>
    </div>
  );
}

/** Agente disparado ao fim de cada execução com sucesso (trigger Agent). */
function AgentChain({ chain }: { chain: Agent['triggers']['agent'] }) {
  if (!chain.enabled || !chain.target) {
    return (
      <span className="text-muted-foreground">Não dispara outro agente</span>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="inline-flex flex-wrap items-center gap-x-2">
        <RunModeTag kind="agent" label="Dispara" />
        <Link
          to={`/agents/${chain.target.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
        >
          {chain.target.name}
        </Link>
      </span>
      {chain.target.status === 'archived' && (
        <p className="text-xs text-destructive">
          Este agente foi arquivado e não será executado. Escolha outro ao
          editar.
        </p>
      )}
    </div>
  );
}

function RailItem({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 p-4">
      <dt className="text-xs font-medium text-muted-foreground">{term}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function DateLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-3 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      <time dateTime={value}>{formatDateTime(value)}</time>
    </p>
  );
}
