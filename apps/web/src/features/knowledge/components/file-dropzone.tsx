import { FileIcon, UploadIcon, XIcon } from 'lucide-react';
import { useId, useRef, useState, type DragEvent } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { isApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';

import {
  ACCEPT_ATTRIBUTE,
  addFiles,
  formatBytes,
  type SelectedFile,
} from '../files';
import { useUploadFiles } from '../hooks';
import type { RejectedFile } from '../types';

/** Aba "Arquivos" (RF24): arrastar e soltar, conferir e enviar. */
export function FileDropzone({
  collectionId,
  maxFiles,
  maxFileBytes,
  disabled,
}: {
  collectionId: string;
  maxFiles: number;
  maxFileBytes: number;
  disabled: boolean;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadFiles(collectionId);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [rejected, setRejected] = useState<RejectedFile[]>([]);

  const valid = files.filter((item) => item.error === null);
  const tooMany = valid.length > maxFiles;
  const busy = upload.isPending;

  function add(list: FileList | null) {
    if (!list || list.length === 0) return;
    // Copia já: limpar o input esvazia o FileList antes do setState rodar.
    const incoming = Array.from(list);
    setRejected([]);
    setFiles((current) => addFiles(current, incoming, maxFileBytes));
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!disabled && !busy) add(event.dataTransfer.files);
  }

  function send() {
    setProgress(0);
    upload.mutate(
      { files: valid.map((item) => item.file), onProgress: setProgress },
      {
        onSuccess: (result) => {
          setFiles([]);
          setRejected(result.rejected);
          const accepted = result.documents.length;
          if (accepted > 0) {
            toast.success(
              accepted === 1
                ? '1 arquivo na fila de processamento'
                : `${accepted} arquivos na fila de processamento`,
            );
          }
        },
        onError: (error) =>
          toast.error(
            isApiError(error) ? error.message : 'Não foi possível enviar.',
          ),
        onSettled: () => setProgress(null),
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center transition-colors',
          dragging ? 'border-primary bg-primary/5' : 'bg-muted/30',
          disabled && 'opacity-60',
        )}
      >
        <UploadIcon
          className="size-6 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="flex flex-col gap-1">
          <p className="font-medium">Arraste os arquivos para cá</p>
          <p className="text-sm text-muted-foreground">
            .md, .txt, .pdf, .docx ou .doc — até {maxFiles} arquivos de{' '}
            {formatBytes(maxFileBytes)} cada.
          </p>
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          aria-label="Arquivos para enviar"
          className="sr-only"
          tabIndex={-1}
          disabled={disabled || busy}
          onChange={(event) => {
            add(event.target.files);
            event.target.value = '';
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={disabled || busy}
          onClick={() => inputRef.current?.click()}
        >
          Selecionar arquivos
        </Button>
      </div>

      {files.length > 0 && (
        <div className="flex flex-col gap-3">
          <ul
            aria-label="Arquivos selecionados"
            className="divide-y rounded-lg border"
          >
            {files.map((item) => (
              <li key={item.key} className="flex items-center gap-3 px-3 py-2">
                <FileIcon
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {item.file.name}
                  </p>
                  <p
                    className={cn(
                      'text-xs tabular-nums',
                      item.error ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {item.error ?? formatBytes(item.file.size)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  aria-label={`Remover ${item.file.name}`}
                  onClick={() =>
                    setFiles((current) =>
                      current.filter((other) => other.key !== item.key),
                    )
                  }
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          {tooMany && (
            <p className="text-sm text-destructive" role="alert">
              Envie no máximo {maxFiles} arquivos por vez.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={send}
              disabled={disabled || busy || valid.length === 0 || tooMany}
            >
              {busy && <Spinner data-icon="inline-start" />}
              {valid.length === 1
                ? 'Enviar 1 arquivo'
                : `Enviar ${valid.length} arquivos`}
            </Button>
            {progress !== null && (
              <div className="flex min-w-48 flex-1 items-center gap-2">
                <progress
                  className="h-2 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
                  value={progress}
                  max={1}
                  aria-label="Progresso do envio"
                />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {Math.round(progress * 100)}%
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {rejected.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-destructive/30 p-3"
        >
          <p className="text-sm font-medium">Arquivos não aceitos</p>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {rejected.map((item) => (
              <li key={`${item.fileName}-${item.reason}`}>
                <span className="font-medium break-all">{item.fileName}</span>
                <span className="text-muted-foreground"> — {item.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
