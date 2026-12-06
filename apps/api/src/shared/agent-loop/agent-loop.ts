import {
  AgentLoopError,
  type AgentLoopConfig,
  type Decision,
  type LoopAction,
  type LoopIteration,
  type LoopResult,
  type LoopStep,
  type LoopStopReason,
  type LoopUsage,
  type MustAnswerReason,
  type Observation,
  type Perception,
  type Reasoner,
  type ToolBox,
  type ToolOutcome,
} from './agent-loop.types.js';

/** Texto de uma observação devolvido ao modelo. */
export const OBSERVATION_LIMIT = 8_000;
/** Texto de um passo gravado na Run. */
export const STEP_TEXT_LIMIT = 4_000;

export interface AgentLoopRun {
  task: string;
  reasoner: Reasoner;
  tools: ToolBox;
  signal: AbortSignal;
}

/**
 * Loop de agente feito por nós, fora da Mastra:
 *
 * 1. **Perceber** — monta o que o modelo precisa saber agora: a tarefa, as
 *    tools disponíveis, o histórico de ações e observações e quanto falta.
 * 2. **Raciocinar** — o `Reasoner` (uma chamada ao modelo) devolve um
 *    pensamento e a decisão: usar uma tool ou dar a resposta final.
 * 3. **Agir** — executa a tool escolhida pelo `ToolBox`.
 * 4. **Observar** — normaliza o resultado (ou o erro), detecta ação repetida e
 *    guarda no histórico.
 * 5. **Iterar** — decide se continua, se força a resposta (limite de voltas ou
 *    ação repetida) ou se termina.
 */
export class AgentLoop {
  constructor(private readonly config: AgentLoopConfig) {}

  async run({
    task,
    reasoner,
    tools,
    signal,
  }: AgentLoopRun): Promise<LoopResult> {
    const state = new LoopState();
    let mustAnswer: MustAnswerReason | null = null;

    for (
      let iteration = 1;
      iteration <= this.config.maxIterations;
      iteration++
    ) {
      const last = iteration === this.config.maxIterations;
      mustAnswer ??= last ? 'iteration_limit' : null;

      try {
        // 1. Perceber
        throwIfAborted(signal);
        const perception = this.perceive(
          task,
          iteration,
          tools,
          state,
          mustAnswer,
        );
        state.step(iteration, 'perceive', describePerception(perception));

        // 2. Raciocinar
        const reasoning = await reasoner.reason(perception, signal);
        state.addUsage(reasoning.usage);
        const decision = reasoning.decision;
        state.step(iteration, 'reason', describeDecision(decision), {
          usage: reasoning.usage,
          finishReason: reasoning.finishReason,
        });

        if (decision.kind === 'final_answer') {
          state.history.push({
            index: iteration,
            thought: decision.thought,
            action: null,
            observation: null,
          });
          return state.result(decision.answer, 'final_answer', iteration);
        }
        if (mustAnswer) {
          // O modelo insistiu em agir quando precisava responder: encerra.
          return state.result(
            fallbackAnswer(decision.thought, iteration),
            'max_iterations',
            iteration,
          );
        }

        // 3. Agir
        throwIfAborted(signal);
        const action: LoopAction = {
          tool: decision.tool,
          input: decision.input,
        };
        state.step(
          iteration,
          'act',
          clip(`${action.tool}(${stringify(action.input)})`),
        );
        const started = Date.now();
        const outcome = await safeExecute(tools, action, signal);

        // 4. Observar
        const observation = this.observe(
          action,
          outcome,
          Date.now() - started,
          state,
        );
        state.step(
          iteration,
          'observe',
          clip(describeObservation(observation)),
          {
            ok: observation.ok,
          },
        );
        state.history.push({
          index: iteration,
          thought: decision.thought,
          action,
          observation,
        });

        // 5. Iterar
        if (state.repeatedActions >= this.config.maxRepeatedActions) {
          mustAnswer = 'repeated_action';
        }
      } catch (error) {
        throw new AgentLoopError(
          error,
          state.result('', 'max_iterations', iteration),
        );
      }
    }

    // Só chega aqui com maxIterations < 1.
    return state.result('', 'max_iterations', 0);
  }

  private perceive(
    task: string,
    iteration: number,
    tools: ToolBox,
    state: LoopState,
    mustAnswer: MustAnswerReason | null,
  ): Perception {
    return {
      task,
      iteration,
      maxIterations: this.config.maxIterations,
      tools: mustAnswer ? [] : tools.specs(),
      history: [...state.history],
      mustAnswer,
    };
  }

  private observe(
    action: LoopAction,
    outcome: ToolOutcome,
    durationMs: number,
    state: LoopState,
  ): Observation {
    const key = `${action.tool}:${stringify(action.input)}`;
    const repeated = state.lastActionKey === key;
    state.repeatedActions = repeated ? state.repeatedActions + 1 : 1;
    state.lastActionKey = key;
    const content = outcome.ok
      ? stringify(outcome.output)
      : outcome.output === undefined
        ? outcome.error
        : `${outcome.error}\n${stringify(outcome.output)}`;
    return {
      tool: action.tool,
      ok: outcome.ok,
      content: limit(content, OBSERVATION_LIMIT),
      durationMs,
      repeated,
    };
  }
}

/** Estado mutável de uma execução do loop. */
class LoopState {
  readonly history: LoopIteration[] = [];
  readonly steps: LoopStep[] = [];
  repeatedActions = 0;
  lastActionKey: string | null = null;
  private usage: LoopUsage = {
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
  };

  step(
    iteration: number,
    phase: LoopStep['phase'],
    text: string,
    extra: Partial<Pick<LoopStep, 'ok' | 'usage' | 'finishReason'>> = {},
  ): void {
    this.steps.push({
      iteration,
      phase,
      text,
      ok: extra.ok ?? true,
      usage: extra.usage ?? null,
      finishReason: extra.finishReason ?? null,
    });
  }

  addUsage(usage: LoopUsage): void {
    this.usage = {
      inputTokens: sum(this.usage.inputTokens, usage.inputTokens),
      outputTokens: sum(this.usage.outputTokens, usage.outputTokens),
      totalTokens: sum(this.usage.totalTokens, usage.totalTokens),
    };
  }

  result(
    answer: string,
    stopReason: LoopStopReason,
    iterations: number,
  ): LoopResult {
    return {
      answer,
      stopReason,
      iterations,
      usage: { ...this.usage },
      steps: [...this.steps],
    };
  }
}

async function safeExecute(
  tools: ToolBox,
  action: LoopAction,
  signal: AbortSignal,
): Promise<ToolOutcome> {
  try {
    return await tools.execute(action.tool, action.input, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return {
      ok: false,
      error: `A ferramenta falhou: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
}

export function describePerception(perception: Perception): string {
  const parts = [
    `Iteração ${perception.iteration} de ${perception.maxIterations}`,
    `${perception.history.length} ${perception.history.length === 1 ? 'observação' : 'observações'} no histórico`,
    perception.tools.length > 0
      ? `ferramentas: ${perception.tools.map((tool) => tool.id).join(', ')}`
      : 'sem ferramentas nesta volta',
  ];
  if (perception.mustAnswer === 'iteration_limit') {
    parts.push('última volta: precisa responder');
  } else if (perception.mustAnswer === 'repeated_action') {
    parts.push('ação repetida: precisa responder');
  }
  return parts.join(' · ');
}

function describeDecision(decision: Decision): string {
  const thought = decision.thought.trim();
  const next =
    decision.kind === 'final_answer'
      ? 'Decisão: responder.'
      : `Decisão: usar ${decision.tool}.`;
  return clip(thought ? `${thought}\n\n${next}` : next);
}

function describeObservation(observation: Observation): string {
  const status = observation.ok ? 'ok' : 'erro';
  const repeated = observation.repeated ? ' · ação repetida' : '';
  return `${observation.tool} → ${status} (${observation.durationMs} ms${repeated})\n${observation.content}`;
}

function fallbackAnswer(thought: string, iterations: number): string {
  const base = `Não cheguei a uma resposta final em ${iterations} ${iterations === 1 ? 'iteração' : 'iterações'}.`;
  return thought.trim() ? `${base}\n\n${thought.trim()}` : base;
}

export function stringify(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '[valor não serializável]';
  }
}

function limit(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function clip(text: string): string {
  return limit(text, STEP_TEXT_LIMIT);
}

function sum(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}
