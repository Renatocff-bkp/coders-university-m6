import { RotateCwIcon } from 'lucide-react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';

import { pageTitle } from './page-title';

/** Erro inesperado de render ou de rota: nunca deixa a tela em branco. */
export function RouteError() {
  return (
    <main
      id="conteudo"
      className="flex min-h-svh items-center justify-center bg-background p-6"
    >
      <title>{pageTitle('Erro')}</title>
      <div className="flex max-w-md flex-col items-start gap-4 rounded-xl border bg-card p-6">
        <h1 className="text-xl font-semibold">
          Algo deu errado ao exibir esta página
        </h1>
        <p className="text-muted-foreground">
          Recarregue a página. Se o erro continuar, volte para a lista de
          agentes.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => window.location.reload()}>
            <RotateCwIcon data-icon="inline-start" aria-hidden="true" />
            Recarregar
          </Button>
          <Button variant="outline" asChild>
            <Link to="/agents" reloadDocument>
              Voltar para agentes
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
