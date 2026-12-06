import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';

import { AgentForm } from '../components/agent-form';

export function AgentCreatePage() {
  useBreadcrumbs([
    { label: 'Agentes', to: '/agents' },
    { label: 'Novo agente' },
  ]);
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      <title>{pageTitle('Novo agente')}</title>
      <div className="flex flex-col gap-1 border-b pb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Novo agente</h1>
        <p className="text-muted-foreground">
          Defina o que o agente faz, qual modelo usa e quando ele roda.
        </p>
      </div>
      <AgentForm />
    </div>
  );
}
