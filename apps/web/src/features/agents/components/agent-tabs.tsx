import { NavLink } from 'react-router';

import { cn } from '@/lib/utils';

/**
 * Abas do detalhe como links (mesmo padrão do filtro de status): cada aba é
 * uma URL, então voltar, recarregar e compartilhar funcionam.
 */
export function AgentTabs({ agentId }: { agentId: string }) {
  const tabs = [
    { to: `/agents/${agentId}`, label: 'Configuração', end: true },
    { to: `/agents/${agentId}/runs`, label: 'Execuções', end: false },
    { to: `/agents/${agentId}/versions`, label: 'Versões', end: false },
    { to: `/agents/${agentId}/memory`, label: 'Memória', end: false },
  ];
  return (
    <nav aria-label="Seções do agente" className="-mb-px overflow-x-auto">
      <ul className="flex min-w-max items-center gap-1 border-b">
        {tabs.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                cn(
                  'inline-flex h-10 items-center border-b-2 px-3 text-sm font-medium transition-[color,border-color] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset',
                  isActive
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )
              }
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
