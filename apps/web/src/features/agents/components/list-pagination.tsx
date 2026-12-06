import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router';

import { buttonVariants } from '@/components/ui/button';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from '@/components/ui/pagination';
import { cn } from '@/lib/utils';

import type { AgentStatusFilter } from '../types';
import { buildListSearch } from '../search-params';

interface ListPaginationProps {
  status: AgentStatusFilter;
  page: number;
  totalPages: number;
}

export function ListPagination({
  status,
  page,
  totalPages,
}: ListPaginationProps) {
  if (totalPages <= 1) return null;
  const to = (target: number) => ({
    search: buildListSearch({ status, page: target }),
  });
  const pages = visiblePages(page, totalPages);

  return (
    <Pagination className="justify-end">
      <PaginationContent>
        <PaginationItem>
          <PageArrow
            to={page > 1 ? to(page - 1) : undefined}
            direction="previous"
          />
        </PaginationItem>
        {pages.map((item, index) =>
          item === 'gap' ? (
            <PaginationItem key={`gap-${index}`}>
              <PaginationEllipsis />
            </PaginationItem>
          ) : (
            <PaginationItem key={item}>
              <Link
                to={to(item)}
                aria-label={`Página ${item}`}
                aria-current={item === page ? 'page' : undefined}
                className={cn(
                  buttonVariants({
                    variant: item === page ? 'outline' : 'ghost',
                    size: 'icon-sm',
                  }),
                  'tabular-nums',
                )}
              >
                {item}
              </Link>
            </PaginationItem>
          ),
        )}
        <PaginationItem>
          <PageArrow
            to={page < totalPages ? to(page + 1) : undefined}
            direction="next"
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

function PageArrow({
  to,
  direction,
}: {
  to?: { search: string };
  direction: 'previous' | 'next';
}) {
  const label = direction === 'previous' ? 'Página anterior' : 'Próxima página';
  const Icon = direction === 'previous' ? ChevronLeftIcon : ChevronRightIcon;
  const className = buttonVariants({ variant: 'ghost', size: 'icon-sm' });
  if (!to) {
    return (
      <span aria-disabled="true" className={cn(className, 'opacity-50')}>
        <Icon aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <Link to={to} aria-label={label} className={className}>
      <Icon aria-hidden="true" />
    </Link>
  );
}

/** Páginas exibidas: primeira, última e vizinhas da atual, com reticências. */
export function visiblePages(
  page: number,
  total: number,
): Array<number | 'gap'> {
  const set = new Set([1, total, page - 1, page, page + 1]);
  const sorted = [...set]
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const result: Array<number | 'gap'> = [];
  for (const p of sorted) {
    const prev = result.at(-1);
    if (typeof prev === 'number' && p - prev > 1) result.push('gap');
    result.push(p);
  }
  return result;
}
