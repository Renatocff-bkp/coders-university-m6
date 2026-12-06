import { cn } from '@/lib/utils';

import { findTool } from '../tools';

/** Nomes das tools habilitadas, ou "Nenhuma". Ids desconhecidos aparecem crus. */
export function ToolList({
  tools,
  className,
}: {
  tools: readonly string[];
  className?: string;
}) {
  if (tools.length === 0) {
    return (
      <span className={cn('text-muted-foreground', className)}>Nenhuma</span>
    );
  }
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)}>
      {tools.map((id) => (
        <li
          key={id}
          className="rounded-md border bg-canvas px-2 py-0.5 text-xs font-medium"
        >
          {findTool(id)?.label ?? id}
        </li>
      ))}
    </ul>
  );
}
