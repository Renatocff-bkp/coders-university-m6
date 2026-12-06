import { ArchiveIcon } from 'lucide-react';
import { Link } from 'react-router';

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
import { isApiError } from '@/lib/api-client';

/** `404`, ou id que nem é um UUID (`400`): o agente não existe. */
export function isAgentNotFound(error: unknown): boolean {
  return isApiError(error) && (error.status === 404 || error.status === 400);
}

export function AgentNotFound() {
  return (
    <Empty className="mx-auto mt-6 max-w-lg border bg-card">
      <EmptyHeader>
        <EmptyTitle>
          <h1 className="text-xl font-semibold">Agente não encontrado</h1>
        </EmptyTitle>
        <EmptyDescription>
          O agente não existe ou o endereço está incorreto.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link to="/agents">Ver agentes</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function ArchivedNotice() {
  return (
    <Alert>
      <ArchiveIcon aria-hidden="true" />
      <AlertTitle>Este agente está arquivado e não pode ser editado</AlertTitle>
      <AlertDescription>
        As informações continuam disponíveis para consulta.
      </AlertDescription>
    </Alert>
  );
}

export function AgentDetailSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <span className="sr-only">Carregando agente…</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,68ch)_320px]">
        <div className="order-2 flex flex-col gap-3 lg:order-1">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-4 w-full" />
          ))}
        </div>
        <Skeleton className="order-1 h-64 rounded-xl lg:order-2" />
      </div>
    </div>
  );
}
