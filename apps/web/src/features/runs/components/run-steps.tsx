import { Link } from 'react-router';

import { Markdown } from '@/components/markdown';
import { formatDuration, formatTokens } from '@/lib/format';
import { cn } from '@/lib/utils';

import {
  isActiveRun,
  type LoopPhase,
  type RunHandoff,
  type RunStep,
} from '../types';
import { RunStatusBadge } from './run-status-badge';

const STEP_LABELS: Record<RunStep['type'], string> = {
  perception: 'Percepção',
  model: 'Modelo',
  tool_call: 'Chamada de ferramenta',
  tool_result: 'Resultado de ferramenta',
  error: 'Erro',
};

const PHASE_LABELS: Record<LoopPhase, string> = {
  perceive: 'Perceber',
  reason: 'Raciocinar',
  act: 'Agir',
  observe: 'Observar',
};

interface Iteration {
  number: number;
  steps: RunStep[];
}

/** Agrupa passos consecutivos da mesma volta do loop. */
export function groupByIteration(steps: RunStep[]): Iteration[] {
  const groups: Iteration[] = [];
  for (const step of steps) {
    const number = step.iteration ?? 0;
    const last = groups.at(-1);
    if (last && last.number === number) {
      last.steps.push(step);
    } else {
      groups.push({ number, steps: [step] });
    }
  }
  return groups;
}

/**
 * Passos da Run. Execuções pelo loop (passos com `iteration`) aparecem
 * agrupadas por volta, com a fase de cada passo; as antigas, em lista simples.
 */
export function RunSteps({
  steps,
  handoffs = [],
}: {
  steps: RunStep[];
  /** Agentes acionados ao terminar: entram no fim do rastreamento. */
  handoffs?: RunHandoff[];
}) {
  const looped = steps.some((step) => step.iteration !== null);
  const iterations = groupByIteration(steps);

  return (
    <section aria-labelledby="run-steps">
      <h2 id="run-steps" className="mb-3 text-xl font-semibold">
        Passos
      </h2>
      {looped ? (
        <ol className="flex flex-col gap-5">
          {iterations.map((iteration) => (
            <li
              key={`${iteration.number}-${iteration.steps[0].index}`}
              aria-labelledby={`iteration-${iteration.steps[0].index}`}
            >
              <h3
                id={`iteration-${iteration.steps[0].index}`}
                className="mb-2 text-sm font-semibold text-muted-foreground"
              >
                {iteration.number > 0
                  ? `Iteração ${iteration.number}`
                  : 'Fora do loop'}
              </h3>
              <StepList steps={iteration.steps} />
            </li>
          ))}
        </ol>
      ) : (
        <StepList steps={steps} />
      )}
      {handoffs.length > 0 && (
        <section
          aria-labelledby="run-handoffs"
          className={cn(steps.length > 0 && 'mt-5')}
        >
          <h3
            id="run-handoffs"
            className="mb-2 text-sm font-semibold text-muted-foreground"
          >
            Acionamento de agentes
          </h3>
          <ol className="flex flex-col gap-2">
            {handoffs.map((handoff, i) => (
              <HandoffItems
                key={handoff.runId}
                handoff={handoff}
                firstNumber={steps.length + 2 * i + 1}
              />
            ))}
          </ol>
        </section>
      )}
    </section>
  );
}

/** Dois passos por acionamento: o envio ao agente e o que ele devolveu. */
function HandoffItems({
  handoff,
  firstNumber,
}: {
  handoff: RunHandoff;
  firstNumber: number;
}) {
  const running = isActiveRun(handoff);
  const duration =
    handoff.startedAt && handoff.finishedAt
      ? Date.parse(handoff.finishedAt) - Date.parse(handoff.startedAt)
      : null;
  const runLink = (
    <Link
      to={`/runs/${handoff.runId}`}
      className="text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
    >
      Ver execução{' '}
      <span className="font-mono">{handoff.runId.slice(0, 8)}</span>
    </Link>
  );

  return (
    <>
      <li className="rounded-xl border bg-card">
        <details>
          <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <span className="font-medium tabular-nums">
              Passo {firstNumber}
            </span>
            <span className="font-medium">Acionar agente</span>
            <span className="text-muted-foreground">
              Enviou a saída para {handoff.agent.name}
            </span>
          </summary>
          <div className="flex flex-col gap-2 border-t px-4 py-3 text-sm">
            <p className="text-xs font-medium text-muted-foreground">
              Entrada enviada
            </p>
            <Markdown className="rounded-lg bg-muted/40 p-3">
              {handoff.input}
            </Markdown>
            {runLink}
          </div>
        </details>
      </li>
      <li className="rounded-xl border bg-card">
        <details>
          <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <span className="font-medium tabular-nums">
              Passo {firstNumber + 1}
            </span>
            <span className="font-medium">Retorno do agente</span>
            <span className="text-muted-foreground">{handoff.agent.name}</span>
            <RunStatusBadge status={handoff.status} />
            {duration !== null && (
              <span className="text-muted-foreground tabular-nums">
                {formatDuration(duration)}
              </span>
            )}
          </summary>
          <div className="flex flex-col gap-2 border-t px-4 py-3 text-sm">
            {handoff.status === 'failed' ? (
              <p className="text-destructive whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {handoff.error ?? 'O agente falhou.'}
              </p>
            ) : handoff.output !== null ? (
              <>
                <p className="text-xs font-medium text-muted-foreground">
                  O que {handoff.agent.name} devolveu
                </p>
                <Markdown>{handoff.output}</Markdown>
              </>
            ) : (
              <p className="text-muted-foreground">
                {running
                  ? `Aguardando ${handoff.agent.name} terminar…`
                  : handoff.status === 'waiting_input'
                    ? `${handoff.agent.name} está esperando respostas.`
                    : handoff.status === 'waiting_approval'
                      ? `${handoff.agent.name} está aguardando a aprovação do plano.`
                      : 'Sem retorno.'}
              </p>
            )}
            {runLink}
          </div>
        </details>
      </li>
    </>
  );
}

function StepList({ steps }: { steps: RunStep[] }) {
  return (
    <ol className="flex flex-col gap-2">
      {steps.map((step) => (
        <li key={step.index} className="rounded-xl border bg-card">
          <StepItem step={step} />
        </li>
      ))}
    </ol>
  );
}

function StepItem({ step }: { step: RunStep }) {
  const hasTokens = step.inputTokens !== null || step.outputTokens !== null;
  const failed = step.type === 'error';

  return (
    <details>
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <span className="font-medium tabular-nums">Passo {step.index + 1}</span>
        {step.phase ? (
          <>
            <span className="font-medium">{PHASE_LABELS[step.phase]}</span>
            <span
              className={cn(
                'text-muted-foreground',
                failed && 'font-medium text-destructive',
              )}
            >
              {STEP_LABELS[step.type]}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            {STEP_LABELS[step.type]}
          </span>
        )}
        {(hasTokens || !step.phase) && (
          <span className="text-muted-foreground tabular-nums">
            {formatTokens(step.inputTokens)} entrada ·{' '}
            {formatTokens(step.outputTokens)} saída
          </span>
        )}
      </summary>
      <div className="border-t px-4 py-3 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
        {step.text || '—'}
      </div>
    </details>
  );
}
