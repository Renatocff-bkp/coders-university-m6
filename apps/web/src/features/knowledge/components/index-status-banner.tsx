import { AlertTriangleIcon, RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { isApiError } from '@/lib/api-client';
import { formatCount } from '@/lib/format';

import { useKnowledgeStatus, useReindex } from '../hooks';

/** Faixa de status da base (RF27). Some quando está tudo certo. */
export function IndexStatusBanner() {
  const { data: status } = useKnowledgeStatus();
  const reindex = useReindex();
  if (!status) return null;

  if (!status.vectorStore.reachable) {
    return (
      <Alert variant="destructive">
        <AlertTriangleIcon aria-hidden="true" />
        <AlertTitle>O Pinecone não está respondendo</AlertTitle>
        <AlertDescription>
          <p>
            Suba a infraestrutura local com <code>bun run infra:up</code>. Até
            lá não dá para adicionar conteúdo nem buscar.
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  if (!status.embedding.configured) {
    return (
      <Alert variant="destructive">
        <AlertTriangleIcon aria-hidden="true" />
        <AlertTitle>Falta a chave da OpenAI</AlertTitle>
        <AlertDescription>
          <p>
            Defina <code>OPENAI_API_KEY</code> no <code>.env</code> da API e
            reinicie. Ela gera os embeddings ({status.embedding.model}).
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  if (!status.diverged && !status.reindexing) return null;

  function run() {
    reindex.mutate(undefined, {
      onSuccess: () => toast.success('Reindexação iniciada'),
      onError: (error) =>
        toast.error(
          isApiError(error) && error.status === 409
            ? 'Já existe uma reindexação em andamento.'
            : 'Não foi possível reindexar. Tente de novo.',
        ),
    });
  }

  return (
    <Alert>
      <AlertTriangleIcon aria-hidden="true" />
      <AlertTitle>
        {status.reindexing
          ? 'Reindexando a base…'
          : 'O índice vetorial está diferente do banco'}
      </AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>
          {formatCount(status.chunks)} trechos no banco e{' '}
          {status.vectors === null ? '?' : formatCount(status.vectors)} vetores
          no Pinecone. Reindexar reenvia os vetores guardados, sem gerar
          embeddings de novo.
        </p>
        {!status.reindexing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={run}
            disabled={reindex.isPending}
          >
            {reindex.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCwIcon data-icon="inline-start" aria-hidden="true" />
            )}
            Reindexar
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
