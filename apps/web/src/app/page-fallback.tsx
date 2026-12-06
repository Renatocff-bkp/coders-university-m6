import { Skeleton } from '@/components/ui/skeleton';

/** Enquanto o código de uma rota carregada sob demanda chega. */
export function PageFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-[1200px] flex-col gap-4"
      aria-busy="true"
    >
      <span className="sr-only">Carregando…</span>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <Skeleton className="mt-4 h-64 w-full rounded-xl" />
    </div>
  );
}
