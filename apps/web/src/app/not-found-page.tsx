import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';

import { useBreadcrumbs } from './breadcrumbs';
import { pageTitle } from './page-title';

export function NotFoundPage() {
  useBreadcrumbs([{ label: 'Página não encontrada' }]);
  return (
    <>
      <title>{pageTitle('Página não encontrada')}</title>
      <Empty className="mx-auto mt-10 max-w-lg border bg-card">
        <EmptyHeader>
          <EmptyTitle>
            <h1 className="text-xl font-semibold">Página não encontrada</h1>
          </EmptyTitle>
          <EmptyDescription>
            O endereço não existe ou mudou de lugar.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link to="/agents">Ver agentes</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </>
  );
}
