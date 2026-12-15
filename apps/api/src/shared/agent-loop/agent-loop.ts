import {
  AgentLoopError,
  type AgentLoopConfig,
  type ClarifyingQuestion,
  type LoopCheckpoint,
  type LoopResume,
  type CurrentState,
  type Decision,
  type Goal,
  type LoopAction,
  type LoopIteration,
  type LoopProgress,
  type LoopResult,
  type LoopStep,
  type LoopStopReason,
  type AgentMemory,
  type LoopUsage,
  type MustAnswerReason,
  type Observation,
  type Perception,
  type Reasoner,
  type ToolBox,
  type ToolOutcome,
} from './agent-loop.types.js';
import { LoopStateMachine } from './loop-state-machine.js';
import { composeToolBoxes, MemoryToolBox } from './memory-tools.js';

/** Texto de uma observação devolvido ao modelo. */
export const OBSERVATION_LIMIT = 8_000;
/** Texto de um passo gravado na Run. */
export const STEP_TEXT_LIMIT = 4_000;
/** Resumo de progresso guardado no estado. */
export const PROGRESS_LIMIT = 2_000;

export interface AgentLoopRun {
  task: string;
  /** O que conta como terminado. Vazio: a própria tarefa é o objetivo. */
  objective?: string | null;
  reasoner: Reasoner;
  tools: ToolBox;
  signal: AbortSignal;
  /** Chamado a cada transição (para gravar o estado atual ao vivo). */
  onProgress?: (progress: LoopProgress) => void;
  /** Continua uma execução pausada com as respostas do usuário. */
  resume?: LoopResume;
  /** Memória do agente (spec 004); ausente: sem tools nem seções de memória. */
  memory?: AgentMemory;
}

/**
 * Loop de agente feito por nós, fora da Mastra, guiado por uma máquina de
 * estados (`LoopStateMachine`) e por um objetivo:
 *
 * 1. **Perceber** (`perceiving`) — monta o que o modelo precisa saber agora:
 *    tarefa, objetivo, estado atual, tools disponíveis e histórico.
 * 2. **Raciocinar** (`reasoning`) — o `Reasoner` devolve um pensamento, a
 *    avaliação do objetivo e a decisão: usar uma tool ou responder.
 * 3. **Agir** (`acting`) — executa a tool escolhida pelo `ToolBox`.
 * 4. **Observar** (`observing`) — normaliza o resultado (ou o erro), detecta
 *    ação repetida e guarda no histórico.
 * 5. **Iterar** — volta a perceber, forçando a resposta no limite de voltas
 *    ou em ação repetida.
 *
 * Se faltar informação, o modelo pode **perguntar ao usuário** (`ask_user`):
 * a execução pausa em `waiting_user` devolvendo as perguntas e um checkpoint,
 * e depois continua (`resume`) com as respostas, de onde parou. Termina em `completed` (objetivo alcançado ou
 *    bloqueado), `stopped` (precisava responder e não respondeu) ou `failed`.
 */
export class AgentLoop {
  constructor(private readonly config: AgentLoopConfig) {}

  async run({
    task,
    objective,
    reasoner,
    tools,
    signal,
    onProgress,
    resume,
    memory,
  }: AgentLoopRun): Promise<LoopResult> {
    const run = resume
      ? RunState.fromCheckpoint(resume)
      : new RunState({
          objective: objective?.trim() || task,
          status: 'pending',
          progress: '',
        });
    const firstIteration = resume ? resume.checkpoint.iteration + 1 : 1;
    // Notas e memória só existem juntas: sem memória, nada de tools nem notas.
    const allTools = memory
      ? composeToolBoxes(tools, new MemoryToolBox(memory, run.notes))
      : tools;
    const machine = new LoopStateMachine(
      (transition) => {
        try {
          onProgress?.({
            notes: { ...run.notes },
            state: transition.to,
            iteration: transition.iteration,
            goal: { ...run.goal },
            transition,
          });
        } catch {
          // Quem acompanha não pode derrubar a execução.
        }
      },
      resume
        ? {
            from: 'waiting_user',
            firstIndex: resume.checkpoint.transitionCount,
          }
        : {},
    );
    const result = (answer: string, stopReason: LoopStopReason, n: number) =>
      run.result(answer, stopReason, n, machine);
    let mustAnswer: MustAnswerReason | null = null;

    for (
      let iteration = firstIteration;
      iteration <= this.config.maxIterations;
      iteration++
    ) {
      const last = iteration === this.config.maxIterations;
      mustAnswer ??= last ? 'iteration_limit' : null;

      try {
        // 1. Perceber
        throwIfAborted(signal);
        if (resume && iteration === firstIteration) {
          machine.transition(
            'resumed',
            iteration,
            'Usuário respondeu: continuar com as respostas.',
          );
        } else {
          machine.transition(
            iteration === 1 ? 'start' : 'iterate',
            iteration,
            iteration === 1
              ? 'Início: perceber a tarefa e o objetivo.'
              : describeIterate(run, mustAnswer),
          );
        }
        const perception = this.perceive(
          task,
          iteration,
          allTools,
          run,
          machine,
          mustAnswer,
          memory,
        );
        run.step(iteration, 'perceive', describePerception(perception));
        machine.transition(
          'perceived',
          iteration,
          perception.tools.length > 0
            ? 'Percepção pronta: decidir o próximo passo.'
            : 'Percepção pronta, sem ferramentas: precisa responder.',
        );

        // 2. Raciocinar
        const reasoning = await reasoner.reason(perception, signal);
        run.addUsage(reasoning.usage);
        const decision = reasoning.decision;
        run.assess(decision);
        run.step(iteration, 'reason', describeDecision(decision), {
          usage: reasoning.usage,
          finishReason: reasoning.finishReason,
        });

        if (decision.kind === 'final_answer') {
          run.history.push({
            index: iteration,
            thought: decision.thought,
            action: null,
            observation: null,
          });
          const blocked = decision.goal.status === 'blocked';
          run.goal.status = blocked ? 'blocked' : 'achieved';
          machine.transition(
            'answered',
            iteration,
            blocked
              ? 'Objetivo bloqueado: a resposta explica o motivo.'
              : 'Objetivo alcançado: resposta final.',
          );
          return result(
            decision.answer,
            blocked ? 'goal_blocked' : 'goal_achieved',
            iteration,
          );
        }
        if (decision.kind === 'ask_user') {
          if (perception.canAsk) {
            // Pausa: devolve as perguntas e o que precisa para continuar.
            run.questionRounds++;
            run.history.push({
              index: iteration,
              thought: decision.thought,
              action: null,
              observation: null,
              questions: decision.questions.map((item) => ({
                question: item.question,
                answer: null,
              })),
            });
            machine.transition(
              'asked',
              iteration,
              `Precisa de esclarecimento: ${decision.questions.length} ${decision.questions.length === 1 ? 'pergunta' : 'perguntas'} ao usuário.`,
            );
            return run.pauseResult(decision.questions, iteration, machine);
          }
          machine.transition(
            'forced_stop',
            iteration,
            mustAnswer
              ? `Precisava responder (${MUST_ANSWER_LABELS[mustAnswer]}), mas quis perguntar ao usuário.`
              : 'Limite de rodadas de perguntas atingido, mas quis perguntar de novo.',
          );
          return result(
            fallbackAnswer(
              [
                decision.thought,
                ...decision.questions.map((q) => `- ${q.question}`),
              ].join('\n'),
              iteration,
            ),
            'max_iterations',
            iteration,
          );
        }
        if (mustAnswer) {
          // O modelo insistiu em agir quando precisava responder: encerra.
          machine.transition(
            'forced_stop',
            iteration,
            `Precisava responder (${MUST_ANSWER_LABELS[mustAnswer]}), mas escolheu ${decision.tool}.`,
          );
          return result(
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
        machine.transition(
          'tool_chosen',
          iteration,
          `Usar ${action.tool} para avançar no objetivo.`,
        );
        run.step(
          iteration,
          'act',
          clip(`${action.tool}(${stringify(action.input)})`),
        );
        const started = Date.now();
        const outcome = await safeExecute(allTools, action, signal);

        // 4. Observar
        const observation = this.observe(
          action,
          outcome,
          Date.now() - started,
          run,
        );
        machine.transition(
          'acted',
          iteration,
          `${action.tool} ${observation.ok ? 'concluiu' : 'falhou'} em ${observation.durationMs} ms.`,
        );
        run.step(iteration, 'observe', clip(describeObservation(observation)), {
          ok: observation.ok,
        });
        run.history.push({
          index: iteration,
          thought: decision.thought,
          action,
          observation,
        });

        // 5. Iterar
        if (run.repeatedActions >= this.config.maxRepeatedActions) {
          mustAnswer = 'repeated_action';
        }
      } catch (error) {
        if (machine.can('error')) {
          machine.transition(
            'error',
            iteration,
            signal.aborted
              ? 'Execução interrompida (timeout ou desligamento).'
              : 'Falha ao falar com o modelo ou ao executar a volta.',
          );
        }
        throw new AgentLoopError(
          error,
          result('', 'max_iterations', iteration),
        );
      }
    }

    // Só chega aqui com maxIterations < 1.
    return result('', 'max_iterations', 0);
  }

  private perceive(
    task: string,
    iteration: number,
    tools: ToolBox,
    run: RunState,
    machine: LoopStateMachine,
    mustAnswer: MustAnswerReason | null,
    memory: AgentMemory | undefined,
  ): Perception {
    return {
      task,
      objective: run.goal.objective,
      current: run.current(machine),
      iteration,
      maxIterations: this.config.maxIterations,
      tools: mustAnswer ? [] : tools.specs(),
      history: [...run.history],
      mustAnswer,
      canAsk: !mustAnswer && run.questionRounds < this.config.maxQuestionRounds,
      memory: memory
        ? { items: memory.items, total: memory.total, notes: { ...run.notes } }
        : null,
    };
  }

  private observe(
    action: LoopAction,
    outcome: ToolOutcome,
    durationMs: number,
    run: RunState,
  ): Observation {
    const key = `${action.tool}:${stringify(action.input)}`;
    const repeated = run.lastActionKey === key;
    run.repeatedActions = repeated ? run.repeatedActions + 1 : 1;
    run.lastActionKey = key;
    run.toolCalls++;
    if (!outcome.ok) run.failedToolCalls++;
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

const MUST_ANSWER_LABELS: Record<MustAnswerReason, string> = {
  iteration_limit: 'última volta',
  repeated_action: 'ação repetida',
};

/** Dados de uma execução do loop: objetivo, histórico, passos e contadores. */
class RunState {
  readonly history: LoopIteration[] = [];
  readonly steps: LoopStep[] = [];
  repeatedActions = 0;
  lastActionKey: string | null = null;
  toolCalls = 0;
  failedToolCalls = 0;
  questionRounds = 0;
  /** Memória de curto prazo: vale só para esta execução (e suas retomadas). */
  notes: Record<string, string> = {};
  private usage: LoopUsage = {
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
  };

  constructor(readonly goal: Goal) {}

  /** Restaura uma execução pausada e grava as respostas na volta da pergunta. */
  static fromCheckpoint({ checkpoint, answers }: LoopResume): RunState {
    const run = new RunState({ ...checkpoint.goal });
    run.history.push(
      ...checkpoint.history.map((item) => ({
        ...item,
        questions: item.questions?.map((question) => ({ ...question })),
      })),
    );
    const asked = run.history.at(-1)?.questions ?? [];
    asked.forEach((question, index) => {
      question.answer = answers[index]?.trim() || '(sem resposta)';
    });
    run.repeatedActions = checkpoint.repeatedActions;
    run.lastActionKey = checkpoint.lastActionKey;
    run.toolCalls = checkpoint.toolCalls;
    run.failedToolCalls = checkpoint.failedToolCalls;
    run.questionRounds = checkpoint.questionRounds;
    run.notes = { ...checkpoint.notes };
    run.usage = { ...checkpoint.usage };
    return run;
  }

  pauseResult(
    questions: ClarifyingQuestion[],
    iteration: number,
    machine: LoopStateMachine,
  ): LoopResult {
    const checkpoint: LoopCheckpoint = {
      version: 1,
      iteration,
      history: structuredClone(this.history),
      goal: { ...this.goal },
      usage: { ...this.usage },
      repeatedActions: this.repeatedActions,
      lastActionKey: this.lastActionKey,
      toolCalls: this.toolCalls,
      failedToolCalls: this.failedToolCalls,
      questionRounds: this.questionRounds,
      transitionCount: machine.count,
      notes: { ...this.notes },
    };
    return {
      ...this.result('', 'needs_input', iteration, machine),
      pause: { questions, checkpoint },
    };
  }

  current(machine: LoopStateMachine): CurrentState {
    return {
      state: machine.state,
      goalStatus: this.goal.status,
      progress: this.goal.progress,
      toolCalls: this.toolCalls,
      failedToolCalls: this.failedToolCalls,
    };
  }

  /** Atualiza o objetivo com a avaliação do modelo. */
  assess(decision: Decision): void {
    this.goal.status = decision.goal.status;
    const progress = decision.goal.progress.trim();
    if (progress) {
      this.goal.progress = limit(progress, PROGRESS_LIMIT);
    }
  }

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
    machine: LoopStateMachine,
  ): LoopResult {
    return {
      answer,
      stopReason,
      iterations,
      usage: { ...this.usage },
      steps: [...this.steps],
      finalState: machine.state,
      goal: { ...this.goal },
      transitions: machine.transitions,
      notes: { ...this.notes },
      pause: null,
    };
  }
}

function describeIterate(
  run: RunState,
  mustAnswer: MustAnswerReason | null,
): string {
  const last = run.history.at(-1)?.observation;
  const parts = [
    last
      ? `Nova volta depois de observar ${last.tool} (${last.ok ? 'ok' : 'erro'})`
      : 'Nova volta',
    `objetivo ${GOAL_STATUS_LABELS[run.goal.status]}`,
  ];
  if (mustAnswer)
    parts.push(`precisa responder (${MUST_ANSWER_LABELS[mustAnswer]})`);
  return `${parts.join('; ')}.`;
}

const GOAL_STATUS_LABELS: Record<Goal['status'], string> = {
  pending: 'pendente',
  in_progress: 'em andamento',
  achieved: 'alcançado',
  blocked: 'bloqueado',
};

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
    `objetivo ${GOAL_STATUS_LABELS[perception.current.goalStatus]}`,
    `${perception.history.length} ${perception.history.length === 1 ? 'observação' : 'observações'} no histórico`,
    perception.tools.length > 0
      ? `ferramentas: ${perception.tools.map((tool) => tool.id).join(', ')}`
      : 'sem ferramentas nesta volta',
  ];
  if (perception.memory) {
    parts.push(
      `memória: ${perception.memory.items.length} de ${perception.memory.total} memórias, ${Object.keys(perception.memory.notes).length} notas`,
    );
  }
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
      : decision.kind === 'ask_user'
        ? [
            'Decisão: perguntar ao usuário.',
            ...decision.questions.map(
              (q) =>
                `- ${q.question}${q.options.length > 0 ? ` (${q.options.join(' | ')})` : ''}`,
            ),
          ].join('\n')
        : `Decisão: usar ${decision.tool}.`;
  const progress = decision.goal.progress.trim();
  const goal = `Objetivo ${GOAL_STATUS_LABELS[decision.goal.status]}${progress ? `: ${progress}` : '.'}`;
  return clip([thought, goal, next].filter(Boolean).join('\n\n'));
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
