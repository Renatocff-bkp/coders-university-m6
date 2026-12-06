import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';

import { AgentForm } from '../components/agent-form';
import {
  AgentDetailSkeleton,
  AgentNotFound,
  ArchivedNotice,
  isAgentNotFound,
} from '../components/agent-states';
import { useAgent } from '../hooks';

export function AgentEditPage() {
  const { id = '' } = useParams();
  const query = useAgent(id);
  const agent = query.data;

  useBreadcrumbs([
    { label: 'Agentes', to: '/agents' },
    ...(agent ? [{ label: agent.name, to: `/agents/${agent.id}` }] : []),
    { label: 'Editar' },
  ]);

  if (query.isPending) {
    return (
      <Frame>
        <title>{pageTitle()}</title>
        <AgentDetailSkeleton />
      </Frame>
    );
  }
  if (query.isError) {
    return (
      <Frame>
        {isAgentNotFound(query.error) ? (
          <>
            <title>{pageTitle('Agente não encontrado')}</title>
            <AgentNotFound />
          </>
        ) : (
          <>
            <title>{pageTitle()}</title>
            <QueryError
              title="Não foi possível carregar o agente."
              description="Verifique se a API está rodando e tente de novo."
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          </>
        )}
      </Frame>
    );
  }

  const loaded = query.data;
  return (
    <Frame>
      <title>{pageTitle(`Editar ${loaded.name}`)}</title>
      <div className="flex flex-col gap-1 border-b pb-6">
        <h1 className="text-3xl font-semibold tracking-tight break-words">
          Editar agente
        </h1>
        <p className="text-muted-foreground break-words">{loaded.name}</p>
      </div>
      {loaded.status === 'archived' ? (
        <div className="flex flex-col items-start gap-4">
          <ArchivedNotice />
          <Button variant="outline" asChild>
            <Link to={`/agents/${loaded.id}`}>Ver detalhes do agente</Link>
          </Button>
        </div>
      ) : (
        <AgentForm key={loaded.id} agent={loaded} />
      )}
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      {children}
    </div>
  );
}
