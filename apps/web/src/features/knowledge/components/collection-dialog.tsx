import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { FieldMessage } from '@/features/agents/components/field-message';
import { isApiError } from '@/lib/api-client';

import { useCreateCollection, useUpdateCollection } from '../hooks';
import type { KnowledgeCollection } from '../types';

const NAME_MAX = 80;
const DESCRIPTION_MAX = 500;

interface CollectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sem coleção, cria uma nova e abre a página dela. */
  collection?: Pick<KnowledgeCollection, 'id' | 'name' | 'description'>;
}

export function CollectionDialog({
  open,
  onOpenChange,
  collection,
}: CollectionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Remonta o formulário a cada abertura: começa sempre do valor salvo. */}
        {open && (
          <CollectionForm
            collection={collection}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CollectionForm({
  collection,
  onDone,
}: {
  collection?: CollectionDialogProps['collection'];
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const create = useCreateCollection();
  const update = useUpdateCollection(collection?.id ?? '');
  const mutation = collection ? update : create;
  const [name, setName] = useState(collection?.name ?? '');
  const [description, setDescription] = useState(collection?.description ?? '');
  const [errors, setErrors] = useState<{ name?: string; description?: string }>(
    {},
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setErrors({ name: 'Informe um nome.' });
      return;
    }
    const input = { name: trimmed, description: description.trim() };
    mutation.mutate(input, {
      onSuccess: (saved) => {
        onDone();
        if (collection) {
          toast.success('Coleção atualizada');
        } else {
          toast.success('Coleção criada');
          void navigate(`/rag/${saved.id}`);
        }
      },
      onError: (error) => {
        if (isApiError(error) && error.status === 409) {
          setErrors({ name: 'Já existe uma coleção com esse nome.' });
          return;
        }
        if (isApiError(error) && error.fieldErrors?.length) {
          const next: typeof errors = {};
          for (const issue of error.fieldErrors) {
            if (issue.path === 'name') next.name = issue.message;
            if (issue.path === 'description') next.description = issue.message;
          }
          setErrors(next);
          return;
        }
        toast.error('Não foi possível salvar a coleção. Tente de novo.');
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <DialogHeader>
        <DialogTitle>
          {collection ? 'Editar coleção' : 'Nova coleção'}
        </DialogTitle>
        <DialogDescription>
          Uma coleção agrupa documentos sobre um assunto. Cada agente escolhe
          quais coleções consulta.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="collection-name">Nome</FieldLabel>
          <Input
            id="collection-name"
            value={name}
            maxLength={NAME_MAX}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby="collection-name-error"
            placeholder="Ex.: Políticas de RH…"
          />
          <FieldMessage id="collection-name-error" message={errors.name} />
        </Field>
        <Field>
          <FieldLabel htmlFor="collection-description">
            Descrição <span className="text-muted-foreground">(opcional)</span>
          </FieldLabel>
          <Textarea
            id="collection-description"
            value={description}
            maxLength={DESCRIPTION_MAX}
            rows={3}
            onChange={(event) => setDescription(event.target.value)}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby="collection-description-error"
          />
          <FieldMessage
            id="collection-description-error"
            message={errors.description}
          />
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={mutation.isPending}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending && <Spinner data-icon="inline-start" />}
          {collection ? 'Salvar' : 'Criar coleção'}
        </Button>
      </DialogFooter>
    </form>
  );
}
