import { ArrowLeftIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';

import { useBreadcrumbs } from '@/app/breadcrumbs';
import { pageTitle } from '@/app/page-title';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ListPagination } from '@/features/agents/components/list-pagination';
import { isApiError } from '@/lib/api-client';
import { formatCount } from '@/lib/format';

import { CollectionDialog } from '../components/collection-dialog';
import { DeleteCollectionDialog } from '../components/delete-collection-dialog';
import {
  DocumentStatusFilter,
  DocumentsTable,
  DocumentsTableSkeleton,
} from '../components/documents-table';
import { FileDropzone } from '../components/file-dropzone';
import { IndexStatusBanner } from '../components/index-status-banner';
import { PasteTextForm } from '../components/paste-text-form';
import { SearchPanel } from '../components/search-panel';
import {
  DOCUMENTS_PAGE_SIZE,
  useCollection,
  useDocuments,
  useKnowledgeStatus,
} from '../hooks';
import { buildDocumentSearch, parseDocumentSearch } from '../search-params';
import { ingestionBlocker } from '../types';

/** Limites padrão até o status da API chegar (os mesmos da API). */
const DEFAULT_LIMITS = {
  maxFileBytes: 25 * 1024 * 1024,
  maxFiles: 20,
  maxTextChars: 200_000,
  searchTopK: 5,
};

/** `/rag/:collectionId`: conteúdo, documentos e busca de teste (RF24–RF26). */
export function CollectionPage() {
  const { collectionId = '' } = useParams();
  const collection = useCollection(collectionId);
  const status = useKnowledgeStatus();
  const name = collection.data?.name;
  useBreadcrumbs([
    { label: 'Base de conhecimento', to: '/rag' },
    { label: name ?? 'Coleção' },
  ]);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (collection.isPending) {
    return (
      <div
        className="mx-auto flex w-full max-w-[1200px] flex-col gap-5"
        aria-busy="true"
      >
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  if (collection.isError) {
    if (isApiError(collection.error) && collection.error.status === 404) {
      return (
        <div className="mx-auto w-full max-w-[1200px]">
          <title>{pageTitle('Coleção não encontrada')}</title>
          <Empty className="border bg-card">
            <EmptyHeader>
              <EmptyTitle>
                <h1 className="text-base font-semibold">
                  Coleção não encontrada
                </h1>
              </EmptyTitle>
              <EmptyDescription>
                Ela pode ter sido excluída.{' '}
                <Link to="/rag" className="underline underline-offset-4">
                  Voltar para a base de conhecimento
                </Link>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      );
    }
    return (
      <div className="mx-auto w-full max-w-[1200px]">
        <QueryError
          title="Não foi possível carregar a coleção."
          description="Verifique se a API está rodando e tente de novo."
          onRetry={() => void collection.refetch()}
          retrying={collection.isFetching}
        />
      </div>
    );
  }

  const data = collection.data;
  const limits = status.data?.limits ?? DEFAULT_LIMITS;
  const blocker = ingestionBlocker(status.data);

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <title>{pageTitle(data.name)}</title>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            to="/rag"
            className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
            Coleções
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight break-words">
            {data.name}
          </h1>
          {data.description && (
            <p className="max-w-prose text-muted-foreground">
              {data.description}
            </p>
          )}
          <p className="text-sm text-muted-foreground tabular-nums">
            {formatCount(data.documents.total)}{' '}
            {data.documents.total === 1 ? 'documento' : 'documentos'} ·{' '}
            {formatCount(data.chunkCount)} trechos
            {data.usage.agents > 0 &&
              ` · usada por ${formatCount(data.usage.agents)} ${data.usage.agents === 1 ? 'agente' : 'agentes'}`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditing(true)}
          >
            <PencilIcon data-icon="inline-start" aria-hidden="true" />
            Editar
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleting(true)}
          >
            <Trash2Icon data-icon="inline-start" aria-hidden="true" />
            Excluir
          </Button>
        </div>
      </div>

      <IndexStatusBanner />

      <section
        aria-labelledby="add-content"
        className="flex flex-col gap-3 rounded-xl border bg-card p-5"
      >
        <h2 id="add-content" className="text-lg font-semibold">
          Adicionar conteúdo
        </h2>
        {blocker && <p className="text-sm text-muted-foreground">{blocker}</p>}
        <Tabs defaultValue="files">
          <TabsList>
            <TabsTrigger value="files">Arquivos</TabsTrigger>
            <TabsTrigger value="text">Colar texto</TabsTrigger>
          </TabsList>
          <TabsContent value="files" className="pt-3">
            <FileDropzone
              collectionId={data.id}
              maxFiles={limits.maxFiles}
              maxFileBytes={limits.maxFileBytes}
              disabled={blocker !== null}
            />
          </TabsContent>
          <TabsContent value="text" className="pt-3">
            <PasteTextForm
              collectionId={data.id}
              maxChars={limits.maxTextChars}
              disabled={blocker !== null}
            />
          </TabsContent>
        </Tabs>
      </section>

      <DocumentsSection
        collectionId={data.id}
        hasDocuments={data.documents.total > 0}
      />

      <section
        aria-labelledby="test-search"
        className="flex flex-col gap-3 rounded-xl border bg-card p-5"
      >
        <div>
          <h2 id="test-search" className="text-lg font-semibold">
            Testar busca
          </h2>
          <p className="text-sm text-muted-foreground">
            Veja quais trechos um agente receberia para uma pergunta.
          </p>
        </div>
        <SearchPanel
          collectionId={data.id}
          defaultTopK={limits.searchTopK}
          disabled={blocker !== null}
        />
      </section>

      <CollectionDialog
        open={editing}
        onOpenChange={setEditing}
        collection={data}
      />
      <DeleteCollectionDialog
        collection={data}
        open={deleting}
        onOpenChange={setDeleting}
      />
    </div>
  );
}

function DocumentsSection({
  collectionId,
  hasDocuments,
}: {
  collectionId: string;
  hasDocuments: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { status, page } = parseDocumentSearch(searchParams);
  const query = useDocuments(collectionId, page, status);
  const pages = query.data
    ? Math.max(1, Math.ceil(query.data.total / DOCUMENTS_PAGE_SIZE))
    : 1;
  const outOfRange =
    query.data !== undefined && !query.isPlaceholderData && page > pages;
  useEffect(() => {
    if (outOfRange) {
      setSearchParams(
        new URLSearchParams(buildDocumentSearch({ status, page: pages })),
        {
          replace: true,
        },
      );
    }
  }, [outOfRange, pages, status, setSearchParams]);

  return (
    <section aria-labelledby="documents" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="documents" className="text-lg font-semibold">
          Documentos
        </h2>
        {hasDocuments && <DocumentStatusFilter value={status} />}
      </div>
      {query.isPending ? (
        <DocumentsTableSkeleton />
      ) : query.isError ? (
        <QueryError
          title="Não foi possível carregar os documentos."
          description="Tente de novo em instantes."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.items.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          {status
            ? 'Nenhum documento com esse status.'
            : 'Nenhum documento ainda. Envie arquivos ou cole um texto acima.'}
        </p>
      ) : (
        <>
          <DocumentsTable
            documents={query.data.items}
            busy={query.isPlaceholderData}
          />
          <ListPagination
            page={Math.min(page, pages)}
            totalPages={pages}
            searchFor={(target) =>
              buildDocumentSearch({ status, page: target })
            }
          />
        </>
      )}
    </section>
  );
}
