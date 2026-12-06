import { RunModeTag } from '@/features/agents/components/run-modes';
import { formatRunInZone } from '@/lib/format';

import type { RunTrigger } from '../types';

/** "Manual" ou "Agendado para {data no fuso do agente}" (RF25). */
export function RunOrigin({
  trigger,
  scheduledFor,
  timeZone,
  compact = false,
}: {
  trigger: RunTrigger;
  scheduledFor: string | null;
  /** Fuso do agente; sem ele, usa o do navegador. */
  timeZone?: string;
  compact?: boolean;
}) {
  if (trigger === 'manual' || !scheduledFor) {
    return <RunModeTag kind="manual" />;
  }
  if (compact) {
    return <RunModeTag kind="scheduled" />;
  }
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <RunModeTag
      kind="scheduled"
      label={`Agendado para ${formatRunInZone(new Date(scheduledFor), zone)}`}
    />
  );
}
