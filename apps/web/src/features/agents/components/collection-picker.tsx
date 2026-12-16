import { CheckIcon, ChevronsUpDownIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { FieldLabel } from '@/components/ui/field';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { useCollections } from '@/features/knowledge/hooks';
import { formatCount } from '@/lib/format';
import { cn } from '@/lib/utils';

import { MAX_KNOWLEDGE_COLLECTIONS } from '../tools';
import { FieldMessage } from './field-message';

interface CollectionPickerProps {
  value: string[];
  onChange: (ids: string[]) => void;
  onBlur?: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
  error?: string;
}

/** Seletor múltiplo das coleções da tool `knowledge_search` (RF28). */
export function CollectionPicker({
  value,
  onChange,
  onBlur,
  buttonRef,
  error,
}: CollectionPickerProps) {
  const id = useId();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const query = useCollections();
  const collections = query.data?.items ?? [];
  const names = new Map(collections.map((c) => [c.id, c.name]));
  const selected = new Set(value);

  function toggle(collectionId: string) {
    onChange(
      selected.has(collectionId)
        ? value.filter((item) => item !== collectionId)
        : [...value, collectionId],
    );
  }

  if (query.isSuccess && collections.length === 0 && value.length === 0) {
    return (
      <div className="mt-2 flex flex-col gap-1 rounded-lg border border-dashed p-3 text-sm">
        <p>Nenhuma coleção criada ainda.</p>
        <Link
          to="/rag"
          className="w-fit font-medium underline underline-offset-4"
        >
          Criar uma coleção na Base de conhecimento
        </Link>
        <FieldMessage id={`${id}-error`} message={error} />
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-col gap-2">
      <FieldLabel htmlFor={id}>Coleções consultadas</FieldLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={buttonRef}
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-error`}
            onBlur={onBlur}
            className="w-full justify-between font-normal"
          >
            <span className="truncate">
              {value.length === 0
                ? 'Escolha as coleções…'
                : value.length === 1
                  ? '1 coleção escolhida'
                  : `${value.length} coleções escolhidas`}
            </span>
            <ChevronsUpDownIcon className="opacity-50" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-(--radix-popover-trigger-width) p-0"
          align="start"
        >
          <Command>
            <CommandInput placeholder="Buscar coleção…" />
            <CommandList id={listId} aria-label="Coleções">
              {query.isPending ? (
                <div className="flex justify-center p-4">
                  <Spinner />
                </div>
              ) : (
                <>
                  <CommandEmpty>Nenhuma coleção encontrada.</CommandEmpty>
                  <CommandGroup>
                    {collections.map((collection) => {
                      const checked = selected.has(collection.id);
                      const full =
                        !checked && value.length >= MAX_KNOWLEDGE_COLLECTIONS;
                      return (
                        <CommandItem
                          key={collection.id}
                          value={`${collection.name} ${collection.id}`}
                          disabled={full}
                          onSelect={() => toggle(collection.id)}
                          aria-selected={checked}
                        >
                          <CheckIcon
                            className={cn(
                              checked ? 'opacity-100' : 'opacity-0',
                            )}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {collection.name}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatCount(collection.documents.ready)} docs
                          </span>
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value.length > 0 && (
        <ul aria-label="Coleções escolhidas" className="flex flex-wrap gap-1.5">
          {value.map((collectionId) => {
            const name = names.get(collectionId);
            return (
              <li key={collectionId}>
                <Badge variant="outline" className="gap-1 pr-1">
                  <span
                    className={cn(
                      !name && query.isSuccess && 'text-destructive',
                    )}
                  >
                    {name ?? (query.isSuccess ? 'Coleção excluída' : '…')}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggle(collectionId)}
                    aria-label={`Remover ${name ?? 'coleção'}`}
                    className="rounded-full p-0.5 hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <XIcon className="size-3" aria-hidden="true" />
                  </button>
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      <FieldMessage id={`${id}-error`} message={error} />
    </div>
  );
}
