import { LibraryIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCount, formatDateTime, formatRelative } from '@/lib/format';

import { CollectionDialog } from '../components/collection-dialog';
import { IndexStatusBanner } from '../components/index-status-banner';
import { useCollections } from '../hooks';
import type { KnowledgeCollection } from '../types';

/** `/rag`: coleções da base de conhecimento (RF23). */
export function CollectionsPage() {
  useBreadcrumbs([{ label: 'Base de conhecimento' }]);
  const query = useCollections();
  const [creating, setCreating] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
      <title>{pageTitle('Base de conhecimento')}</title>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">
            Base de conhecimento
          </h1>
          <p className="max-w-prose text-muted-foreground">
            Documentos da equipe que os agentes consultam com a ferramenta “Base
            de conhecimento”.
          </p>
        </div>
        <Button type="button" onClick={() => setCreating(true)}>
          <PlusIcon data-icon="inline-start" aria-hidden="true" />
          Nova coleção
        </Button>
      </div>

      <IndexStatusBanner />

      <Body query={query} onCreate={() => setCreating(true)} />

      <CollectionDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function Body({
  query,
  onCreate,
}: {
  query: ReturnType<typeof useCollections>;
  onCreate: () => void;
}) {
  if (query.isPending) {
    return (
      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        aria-busy="true"
      >
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-36 rounded-xl" />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return (
      <QueryError
        title="Não foi possível carregar as coleções."
        description="Verifique se a API está rodando e tente de novo."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (query.data.items.length === 0) {
    return (
      <Empty className="border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LibraryIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>
            <h2 className="text-base font-semibold">Nenhuma coleção ainda</h2>
          </EmptyTitle>
          <EmptyDescription>
            Crie uma coleção, cole textos ou envie arquivos (.md, .txt, .pdf,
            .docx, .doc) e ligue a coleção a um agente. Ele passa a buscar
            respostas nesses documentos.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button type="button" onClick={onCreate}>
            <PlusIcon data-icon="inline-start" aria-hidden="true" />
            Nova coleção
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {query.data.items.map((collection) => (
        <li key={collection.id}>
          <CollectionCard collection={collection} />
        </li>
      ))}
    </ul>
  );
}

function CollectionCard({ collection }: { collection: KnowledgeCollection }) {
  const { documents } = collection;
  const working = documents.pending + documents.processing;
  return (
    <article className="relative flex h-full flex-col gap-3 rounded-xl border bg-card p-5 transition-colors has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50 hover:bg-muted/40">
      <div className="min-w-0">
        <h2 className="truncate text-base font-semibold">
          <Link
            to={`/rag/${collection.id}`}
            className="outline-none after:absolute after:inset-0 after:rounded-xl"
          >
            {collection.name}
          </Link>
        </h2>
        <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
          {collection.description || 'Sem descrição.'}
        </p>
      </div>
      <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Documentos</dt>
        <dd className="text-right tabular-nums">
          {formatCount(documents.ready)}
          {documents.total !== documents.ready && (
            <span className="text-muted-foreground">
              {' '}
              / {formatCount(documents.total)}
            </span>
          )}
        </dd>
        <dt className="text-muted-foreground">Trechos</dt>
        <dd className="text-right tabular-nums">
          {formatCount(collection.chunkCount)}
        </dd>
      </dl>
      <p className="text-xs text-muted-foreground">
        {working > 0 ? (
          <span className="text-cobalt">
            {formatCount(working)} em processamento
          </span>
        ) : documents.failed > 0 ? (
          <span className="text-destructive">
            {formatCount(documents.failed)}{' '}
            {documents.failed === 1 ? 'falhou' : 'falharam'}
          </span>
        ) : collection.lastIngestedAt ? (
          <time
            dateTime={collection.lastIngestedAt}
            title={formatDateTime(collection.lastIngestedAt)}
          >
            Atualizada {formatRelative(collection.lastIngestedAt)}
          </time>
        ) : (
          'Sem documentos'
        )}
      </p>
    </article>
  );
}
