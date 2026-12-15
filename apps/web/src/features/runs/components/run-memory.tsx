import { Link } from 'react-router';

/**
 * Notas da execução (memória de curto prazo, spec 004): o bloco de notas que
 * o agente mantém só durante esta execução. Atualiza com o polling da página.
 */
export function RunNotes({
  notes,
  active,
}: {
  notes: Record<string, string>;
  active: boolean;
}) {
  const entries = Object.entries(notes);
  if (entries.length === 0 && !active) return null;
  return (
    <section aria-labelledby="run-notes" aria-busy={active || undefined}>
      <h2 id="run-notes" className="mb-1 text-xl font-semibold">
        Notas da execução
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">
        O bloco de notas do agente nesta execução. Não é usado em outras.
      </p>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          O agente ainda não anotou nada.
        </p>
      ) : (
        <dl className="flex flex-col divide-y rounded-xl border bg-card text-sm">
          {entries.map(([key, value]) => (
            <div
              key={key}
              className="grid gap-1 p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="font-mono text-xs break-all text-muted-foreground sm:pt-0.5">
                {key}
              </dt>
              <dd className="min-w-0 break-words whitespace-pre-wrap">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Memórias de longo prazo que esta execução gravou (ainda existentes). */
export function RunSavedMemories({
  agentId,
  memories,
}: {
  agentId: string;
  memories: { id: string; content: string }[];
}) {
  if (memories.length === 0) return null;
  return (
    <section aria-labelledby="run-memories">
      <h2 id="run-memories" className="mb-1 text-xl font-semibold">
        Memórias gravadas nesta execução
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">
        O agente vai lembrar disto nas próximas execuções.{' '}
        <Link
          to={`/agents/${agentId}/memory`}
          className="text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
        >
          Ver toda a memória
        </Link>
      </p>
      <ul className="flex flex-col divide-y rounded-xl border bg-card text-sm">
        {memories.map((memory) => (
          <li key={memory.id} className="p-3 break-words whitespace-pre-wrap">
            {memory.content}
          </li>
        ))}
      </ul>
    </section>
  );
}
