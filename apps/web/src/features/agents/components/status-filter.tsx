import { Link } from 'react-router';

import { cn } from '@/lib/utils';

import type { AgentStatusFilter } from '../types';
import { buildListSearch } from '../search-params';

const FILTERS: Array<{ value: AgentStatusFilter; label: string }> = [
  { value: 'active', label: 'Ativos' },
  { value: 'archived', label: 'Arquivados' },
  { value: 'all', label: 'Todos' },
];

/**
 * Filtro de status em segmentos. São links (o filtro vive na URL), então
 * recarregar, compartilhar e Ctrl/Cmd+clique funcionam.
 */
export function StatusFilter({ value }: { value: AgentStatusFilter }) {
  return (
    <nav aria-label="Filtrar por status">
      <ul className="inline-flex items-center gap-1 rounded-lg bg-muted p-1">
        {FILTERS.map((filter) => {
          const active = filter.value === value;
          return (
            <li key={filter.value}>
              <Link
                to={{
                  search: buildListSearch({ status: filter.value, page: 1 }),
                }}
                aria-current={active ? 'page' : undefined}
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
