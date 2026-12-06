import { formatTokens } from '@/lib/format';
import { cn } from '@/lib/utils';

import type { LoopPhase, RunStep } from '../types';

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
export function RunSteps({ steps }: { steps: RunStep[] }) {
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
    </section>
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
