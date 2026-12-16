import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { FieldMessage } from '@/features/agents/components/field-message';
import { isApiError } from '@/lib/api-client';
import { formatCount } from '@/lib/format';

import { usePasteText } from '../hooks';

interface Errors {
  title?: string;
  content?: string;
}

/** Aba "Colar texto" (RF24). */
export function PasteTextForm({
  collectionId,
  maxChars,
  disabled,
}: {
  collectionId: string;
  maxChars: number;
  disabled: boolean;
}) {
  const paste = usePasteText(collectionId);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const length = content.trim().length;
  const over = length > maxChars;

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    if (!title.trim()) next.title = 'Informe um título.';
    if (length === 0) next.content = 'Cole o texto a adicionar.';
    if (over)
      next.content = `O texto passa de ${formatCount(maxChars)} caracteres.`;
    setErrors(next);
    if (next.title || next.content) return;

    paste.mutate(
      { title: title.trim(), content },
      {
        onSuccess: () => {
          setTitle('');
          setContent('');
          toast.success('Texto na fila de processamento');
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'duplicate') {
            setErrors({ content: 'Esse texto já está nesta coleção.' });
            return;
          }
          if (isApiError(error) && error.fieldErrors?.length) {
            const fromApi: Errors = {};
            for (const issue of error.fieldErrors) {
              if (issue.path === 'title') fromApi.title = issue.message;
              if (issue.path === 'content') fromApi.content = issue.message;
            }
            setErrors(fromApi);
            return;
          }
          toast.error(
            isApiError(error) ? error.message : 'Não foi possível adicionar.',
          );
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="paste-title">Título</FieldLabel>
          <Input
            id="paste-title"
            value={title}
            maxLength={200}
            autoComplete="off"
            disabled={disabled}
            onChange={(event) => {
              setTitle(event.target.value);
              setErrors((current) => ({ ...current, title: undefined }));
            }}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby="paste-title-error"
            placeholder="Ex.: Política de reembolso…"
          />
          <FieldMessage id="paste-title-error" message={errors.title} />
        </Field>
        <Field>
          <div className="flex items-baseline justify-between gap-2">
            <FieldLabel htmlFor="paste-content">Texto</FieldLabel>
            <span
              className={
                over
                  ? 'text-xs text-destructive tabular-nums'
                  : 'text-xs text-muted-foreground tabular-nums'
              }
            >
              {formatCount(length)} / {formatCount(maxChars)}
            </span>
          </div>
          <Textarea
            id="paste-content"
            value={content}
            rows={10}
            disabled={disabled}
            onChange={(event) => {
              setContent(event.target.value);
              setErrors((current) => ({ ...current, content: undefined }));
            }}
            aria-invalid={errors.content || over ? true : undefined}
            aria-describedby="paste-content-error"
            className="max-h-[50vh] font-mono text-sm"
          />
          <FieldMessage id="paste-content-error" message={errors.content} />
        </Field>
      </FieldGroup>
      <div>
        <Button type="submit" disabled={disabled || paste.isPending}>
          {paste.isPending && <Spinner data-icon="inline-start" />}
          Adicionar
        </Button>
      </div>
    </form>
  );
}
