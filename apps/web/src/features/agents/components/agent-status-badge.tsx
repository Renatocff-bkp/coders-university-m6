import { Badge } from '@/components/ui/badge';

import type { AgentStatus } from '../types';

const LABELS: Record<AgentStatus, string> = {
  active: 'Ativo',
  archived: 'Arquivado',
};

export function AgentStatusBadge({ status }: { status: AgentStatus }) {
  return (
    <Badge variant={status === 'active' ? 'success' : 'outline'}>
      {LABELS[status]}
    </Badge>
  );
}
