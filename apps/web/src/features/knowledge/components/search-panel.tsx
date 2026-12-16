import { SearchIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { isApiError } from '@/lib/api-client';

import { useSearchKnowledge } from '../hooks';

const scoreFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

/** "Testar busca" (RF26): confere os trechos antes de ligar a um agente. */
export function SearchPanel({
  collectionId,
  defaultTopK,
  disabled,
}: {
  collectionId: string;
  defaultTopK: number;
  disabled: boolean;
}) {
  const search = useSearchKnowledge();
  const [query, setQuery] = useState('');
  const [topK, setTopK] = useState(String(defaultTopK));

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    const k = Math.min(
      20,
      Math.max(1, Number.parseInt(topK, 10) || defaultTopK),
    );
    search.mutate({ query: text, collectionIds: [collectionId], topK: k });
  }

  const items = search.data?.items;

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={submit}
        role="search"
        className="flex flex-wrap items-end gap-3"
      >
        <Field className="min-w-60 flex-1">
          <FieldLabel htmlFor="knowledge-query">Pergunta</FieldLabel>
          <Input
            id="knowledge-query"
            type="search"
            value={query}
            maxLength={1000}
            disabled={disabled}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ex.: qual o prazo de reembolso?…"
          />
        </Field>
        <Field className="w-24">
          <FieldLabel htmlFor="knowledge-topk">Trechos</FieldLabel>
          <Input
            id="knowledge-topk"
            type="number"
            inputMode="numeric"
            min={1}
            max={20}
            value={topK}
            disabled={disabled}
            onChange={(event) => setTopK(event.target.value)}
          />
        </Field>
        <Button
          type="submit"
          variant="outline"
          disabled={disabled || search.isPending || !query.trim()}
        >
          {search.isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <SearchIcon data-icon="inline-start" aria-hidden="true" />
          )}
          Buscar
        </Button>
      </form>

      <div aria-live="polite" className="flex flex-col gap-3">
        {search.isError && (
          <p className="text-sm text-destructive">
            {isApiError(search.error)
              ? search.error.message
              : 'Não foi possível buscar.'}
          </p>
        )}
        {items && items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nenhum trecho encontrado. Só documentos prontos entram na busca.
          </p>
        )}
        {items && items.length > 0 && (
          <ol aria-label="Resultados da busca" className="flex flex-col gap-3">
            {items.map((hit, index) => (
              <li key={hit.chunkId} className="rounded-lg border bg-card p-4">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="min-w-0 text-sm font-medium">
                    <span className="text-muted-foreground tabular-nums">
                      {index + 1}.
                    </span>{' '}
                    <span className="break-words">{hit.documentTitle}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      · trecho {hit.chunkIndex + 1}
                    </span>
                  </p>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    relevância {scoreFormatter.format(hit.score)}
                  </span>
                </div>
                <p className="text-sm whitespace-pre-wrap break-words text-foreground/90">
                  {hit.content}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
