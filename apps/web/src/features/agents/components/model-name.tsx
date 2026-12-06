import { cn } from '@/lib/utils';

import { findModel } from '../models';

/** Nome amigável do modelo; id cru (mono, sem tradução) se for desconhecido. */
export function ModelName({
  model,
  className,
}: {
  model: string;
  className?: string;
}) {
  const known = findModel(model);
  if (known) {
    return (
      <span translate="no" className={className}>
        {known.label}
      </span>
    );
  }
  return (
    <span
      translate="no"
      className={cn('font-mono text-xs break-all', className)}
    >
      {model}
    </span>
  );
}
