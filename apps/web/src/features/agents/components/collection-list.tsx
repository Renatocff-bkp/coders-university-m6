import { Link } from 'react-router';

import { useCollections } from '@/features/knowledge/hooks';

/** Coleções de uma versão, com link para cada uma (RF28). */
export function CollectionList({ ids }: { ids: readonly string[] }) {
  const query = useCollections();
  const names = new Map((query.data?.items ?? []).map((c) => [c.id, c.name]));
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1">
      {ids.map((id) => {
        const name = names.get(id);
        return (
          <li key={id}>
            {name ? (
              <Link
                to={`/rag/${id}`}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {name}
              </Link>
            ) : (
              <span className="text-muted-foreground">
                {query.isSuccess ? 'Coleção excluída' : '…'}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
