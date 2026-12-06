import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export interface Crumb {
  label: string;
  /** Sem `to`, é a página atual. */
  to?: string;
}

const SetCrumbsContext = createContext<((crumbs: Crumb[]) => void) | null>(
  null,
);
const CrumbsContext = createContext<Crumb[]>([]);

export function BreadcrumbsProvider({ children }: { children: ReactNode }) {
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  return (
    <SetCrumbsContext value={setCrumbs}>
      <CrumbsContext value={crumbs}>{children}</CrumbsContext>
    </SetCrumbsContext>
  );
}

/** Define o breadcrumb do cabeçalho a partir da página. */
export function useBreadcrumbs(crumbs: Crumb[]) {
  const setCrumbs = useContext(SetCrumbsContext);
  const key = JSON.stringify(crumbs);
  useEffect(() => {
    setCrumbs?.(JSON.parse(key) as Crumb[]);
  }, [key, setCrumbs]);
}

export function useCurrentBreadcrumbs(): Crumb[] {
  return useContext(CrumbsContext);
}
