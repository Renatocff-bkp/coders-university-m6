import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

import type {
  GoalStatus,
  LoopState,
  LoopTransitionEvent,
  RunLoop,
  RunHandoff,
  RunTransition,
} from '../types';

export const LOOP_STATE_LABELS: Record<LoopState, string> = {
  idle: 'Aguardando',
  perceiving: 'Percebendo',
  reasoning: 'Raciocinando',
  acting: 'Agindo',
  observing: 'Observando',
  waiting_user: 'Aguardando você',
  waiting_approval: 'Aguardando aprovação',
  completed: 'Concluído',
  stopped: 'Interrompido',
  failed: 'Falhou',
};

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  pending: 'Pendente',
  in_progress: 'Em andamento',
  achieved: 'Alcançado',
  blocked: 'Bloqueado',
};

const GOAL_VARIANTS = {
  pending: 'secondary',
  in_progress: 'info',
  achieved: 'success',
  blocked: 'destructive',
} as const satisfies Record<GoalStatus, string>;

const EVENT_LABELS: Record<LoopTransitionEvent, string> = {
  start: 'início',
  iterate: 'nova volta',
  perceived: 'percebeu',
  tool_chosen: 'escolheu ferramenta',
  answered: 'respondeu',
  forced_stop: 'parada forçada',
  acted: 'agiu',
  asked: 'perguntou',
  resumed: 'retomou',
  error: 'erro',
  plan_proposed: 'propôs plano',
  approved: 'plano aprovado',
  revision_requested: 'ajustes pedidos',
  cancelled: 'cancelada',
  tool_refused: 'ferramenta recusada',
};

const FINAL_STATES: readonly LoopState[] = ['completed', 'stopped', 'failed'];

/** Estado atual do loop e objetivo; atualiza sozinho enquanto a Run roda. */
export function RunLoopState({
  loop,
  active,
}: {
  loop: RunLoop;
  active: boolean;
}) {
  const live = active && !FINAL_STATES.includes(loop.state);

  return (
    <section
      aria-labelledby="run-loop"
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <h2 id="run-loop" className="text-xl font-semibold">
        Estado atual
      </h2>
      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <dt className="text-xs font-medium text-muted-foreground">Estado</dt>
          <dd className="flex items-center gap-2 font-medium">
            {live && (
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse"
              />
            )}
            {LOOP_STATE_LABELS[loop.state]}
          </dd>
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className="text-xs font-medium text-muted-foreground">
            Objetivo
          </dt>
          <dd>
            <Badge variant={GOAL_VARIANTS[loop.goalStatus]}>
              {GOAL_STATUS_LABELS[loop.goalStatus]}
            </Badge>
          </dd>
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <dt className="text-xs font-medium text-muted-foreground">
            O que conta como terminado
          </dt>
          <dd className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {loop.objective || '—'}
          </dd>
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <dt className="text-xs font-medium text-muted-foreground">
            Progresso
          </dt>
          <dd
            className={cn(
              'whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
              !loop.progress && 'text-muted-foreground',
            )}
          >
            {loop.progress || 'Nenhum progresso registrado ainda.'}
          </dd>
        </div>
      </dl>
      {/* Anuncia mudanças de estado para leitores de tela. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        Estado do agente: {LOOP_STATE_LABELS[loop.state]}. Objetivo:{' '}
        {GOAL_STATUS_LABELS[loop.goalStatus]}.
      </p>
    </section>
  );
}

/** Transições vindas do acionamento de outros agentes (fora do loop). */
function handoffRows(handoffs: RunHandoff[], iteration: number) {
  return handoffs.flatMap((handoff) => {
    const sent = {
      key: `h-${handoff.runId}-sent`,
      iteration,
      from: 'Concluído',
      to: 'Aguardando agente',
      event: 'acionou agente',
      reason: `Enviou a saída para ${handoff.agent.name}`,
      failed: false,
    };
    if (handoff.finishedAt === null) return [sent];
    const failed = handoff.status === 'failed';
    return [
      sent,
      {
        key: `h-${handoff.runId}-back`,
        iteration,
        from: 'Aguardando agente',
        to: 'Concluído',
        event: 'agente devolveu',
        reason: failed
          ? `${handoff.agent.name} falhou${handoff.error ? `: ${handoff.error}` : ''}`
          : `${handoff.agent.name} terminou e devolveu a resposta`,
        failed,
      },
    ];
  });
}

/** Transições da máquina de estados, em ordem. */
export function RunTransitions({
  transitions,
  handoffs = [],
}: {
  transitions: RunTransition[];
  /** Acionamentos de agentes: entram depois do fim do loop. */
  handoffs?: RunHandoff[];
}) {
  const last = transitions.at(-1);
  const extra = handoffRows(handoffs, last?.iteration ?? 0);
  return (
    <section aria-labelledby="run-transitions">
      <h2 id="run-transitions" className="mb-3 text-xl font-semibold">
        Transições
      </h2>
      <ol className="flex flex-col divide-y rounded-xl border bg-card text-sm">
        {transitions.map((transition) => (
          <li
            key={transition.index}
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4"
          >
            <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">
              {transition.iteration > 0
                ? `Iteração ${transition.iteration}`
                : 'Início'}
            </span>
            <span className="shrink-0 font-medium">
              {LOOP_STATE_LABELS[transition.from]} →{' '}
              <span
                className={cn(transition.to === 'failed' && 'text-destructive')}
              >
                {LOOP_STATE_LABELS[transition.to]}
              </span>
            </span>
            <span className="text-muted-foreground">
              <span className="sr-only">Evento: </span>
              {EVENT_LABELS[transition.event]}
              {transition.reason && ` · ${transition.reason}`}
            </span>
          </li>
        ))}
        {extra.map((row) => (
          <li
            key={row.key}
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4"
          >
            <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">
              {row.iteration > 0 ? `Iteração ${row.iteration}` : 'Depois'}
            </span>
            <span className="shrink-0 font-medium">
              {row.from} →{' '}
              <span className={cn(row.failed && 'text-destructive')}>
                {row.to}
              </span>
            </span>
            <span className="text-muted-foreground">
              <span className="sr-only">Evento: </span>
              {row.event} · {row.reason}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
