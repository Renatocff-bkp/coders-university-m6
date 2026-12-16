import { FileTextIcon, Trash2Icon, TypeIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatCount, formatDateTime, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

import { formatBytes } from '../files';
import { useDeleteDocument } from '../hooks';
import { buildDocumentSearch } from '../search-params';
import {
  DOCUMENT_STATUSES,
  type DocumentStatus,
  type KnowledgeDocument,
} from '../types';
import {
  DOCUMENT_STATUS_LABELS,
  DocumentStatusBadge,
} from './document-status-badge';

const FILTERS: Array<{ value?: DocumentStatus; label: string }> = [
  { label: 'Todos' },
  ...DOCUMENT_STATUSES.map((value) => ({
    value,
    label: DOCUMENT_STATUS_LABELS[value],
  })),
];

export function DocumentStatusFilter({ value }: { value?: DocumentStatus }) {
  return (
    <nav aria-label="Filtrar documentos por status">
      <ul className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
        {FILTERS.map((filter) => {
          const active = filter.value === value;
          return (
            <li key={filter.label}>
              <Link
                to={{
                  search: buildDocumentSearch({
                    status: filter.value,
                    page: 1,
                  }),
                }}
                aria-current={active ? 'page' : undefined}
                preventScrollReset
                className={cn(
                  'inline-flex h-7 items-center rounded-md px-3 text-sm font-medium transition-[color,background-color] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  active
                    ? 'bg-card text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {filter.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Documentos da coleção (RF25). Tabela com rolagem horizontal no celular. */
export function DocumentsTable({
  documents,
  busy,
}: {
  documents: KnowledgeDocument[];
  busy?: boolean;
}) {
  const [deleting, setDeleting] = useState<KnowledgeDocument | null>(null);
  return (
    <>
      <div
        className="overflow-x-auto rounded-xl border bg-card"
        aria-busy={busy}
      >
        <Table className="min-w-[720px] table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-10 w-[38%] pl-4">Documento</TableHead>
              <TableHead className="h-10 w-[11%] text-right">Tamanho</TableHead>
              <TableHead className="h-10 w-[10%] text-right">Trechos</TableHead>
              <TableHead className="h-10 w-[15%]">Status</TableHead>
              <TableHead className="h-10 w-[16%]">Adicionado</TableHead>
              <TableHead className="h-10 w-[10%] pr-4">
                <span className="sr-only">Ações</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {documents.map((doc) => (
              <TableRow key={doc.id} className="align-top">
                <TableCell className="py-2 pl-4">
                  <div className="flex min-w-0 items-start gap-2">
                    {doc.sourceType === 'file' ? (
                      <FileTextIcon
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-label="Arquivo"
                      />
                    ) : (
                      <TypeIcon
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-label="Texto colado"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium" title={doc.title}>
                        {doc.title}
                      </p>
                      {doc.fileName && (
                        <p className="truncate text-xs text-muted-foreground">
                          {doc.fileName}
                        </p>
                      )}
                      {doc.status === 'failed' && doc.error && (
                        <p className="mt-0.5 text-xs whitespace-normal text-destructive">
                          {doc.error}
                        </p>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="py-2 text-right tabular-nums">
                  {formatBytes(doc.sizeBytes)}
                </TableCell>
                <TableCell className="py-2 text-right tabular-nums">
                  {doc.chunkCount === null ? '—' : formatCount(doc.chunkCount)}
                </TableCell>
                <TableCell className="py-2">
                  <DocumentStatusBadge status={doc.status} />
                </TableCell>
                <TableCell className="py-2 text-muted-foreground">
                  <time
                    dateTime={doc.createdAt}
                    title={formatDateTime(doc.createdAt)}
                  >
                    {formatRelative(doc.createdAt)}
                  </time>
                </TableCell>
                <TableCell className="py-1 pr-4 text-right">
                  <DeleteButton doc={doc} onClick={() => setDeleting(doc)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {deleting && (
        <DeleteDocumentDialog
          document={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function DeleteButton({
  doc,
  onClick,
}: {
  doc: KnowledgeDocument;
  onClick: () => void;
}) {
  const label = `Excluir ${doc.title}`;
  if (doc.status === 'processing') {
    // `aria-disabled` mantém o foco no botão para o tooltip explicar o motivo.
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-disabled="true"
            aria-label={label}
            className="cursor-not-allowed opacity-50"
            onClick={(event) => event.preventDefault()}
          >
            <Trash2Icon aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Aguarde o processamento terminar</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={onClick}
    >
      <Trash2Icon aria-hidden="true" />
    </Button>
  );
}

function DeleteDocumentDialog({
  document,
  onClose,
}: {
  document: KnowledgeDocument;
  onClose: () => void;
}) {
  const remove = useDeleteDocument();
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !remove.isPending) onClose();
      }}
    >
      <AlertDialogContent className="overscroll-contain">
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Excluir “{document.title}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Os trechos dele saem da busca dos agentes. Não dá para desfazer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              event.preventDefault();
              remove.mutate(document.id, {
                onSuccess: () => {
                  onClose();
                  toast.success('Documento excluído');
                },
                onError: () =>
                  toast.error(
                    'Não foi possível excluir o documento. Tente de novo.',
                  ),
              });
            }}
          >
            {remove.isPending && <Spinner data-icon="inline-start" />}
            {remove.isPending ? 'Excluindo…' : 'Excluir documento'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DocumentsTableSkeleton() {
  return (
    <div
      className="flex flex-col gap-2 rounded-xl border bg-card p-4"
      aria-busy="true"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-9 w-full" />
      ))}
    </div>
  );
}
