import {
  AgentLoopError,
  PLAN_STEP_LIMIT,
  PLAN_SUMMARY_LIMIT,
  type AgentLoopConfig,
  type ClarifyingQuestion,
  type LoopCheckpoint,
  type LoopResume,
  type CurrentState,
  type Decision,
  type Goal,
  type LoopAction,
  type LoopIteration,
  type LoopPhaseKind,
  type LoopProgress,
  type LoopResult,
  type LoopStep,
  type LoopStopReason,
  type AgentMemory,
  type LoopUsage,
  type MustAnswerReason,
  type Observation,
  type Perception,
  type PlanRevision,
  type ProposedPlan,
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
  /** Continua uma execução pausada com as respostas ou a decisão do plano. */
  resume?: LoopResume;
  /** Memória do agente (spec 004); ausente: sem tools nem seções de memória. */
  memory?: AgentMemory;
  /**
   * Exige aprovação (spec 007): começa na fase de planejamento, sem tools, e
   * pausa com o plano proposto. Só vale no início; a retomada segue o checkpoint.
   */
  requiresApproval?: boolean;
}

/** Recusa devolvida ao modelo quando quer agir na fase de planejamento. */
export const PLANNING_TOOL_REFUSAL =
  'Fase de planejamento: proponha um plano (action "propose_plan"), não use ferramentas. Nada foi executado.';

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
 * e depois continua (`resume`) com as respostas, de onde parou. Termina em
 * `completed` (objetivo alcançado ou bloqueado), `stopped` (precisava
 * responder e não respondeu) ou `failed`.
 *
 * Com **aprovação** (spec 007), a execução começa na fase de planejamento: o
 * modelo não recebe tools e, se tentar usar uma, o loop recusa sem chamar o
 * `ToolBox`. Ao propor um plano, pausa em `waiting_approval`; aprovado, volta
 * na fase de execução com as tools; com ajustes pedidos, planeja de novo.
 * Cada fase (e cada rodada de planejamento) tem `maxIterations` voltas.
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
    requiresApproval = false,
  }: AgentLoopRun): Promise<LoopResult> {
    const firstIteration = resume ? resume.checkpoint.iteration + 1 : 1;
    const run = resume
      ? RunState.fromCheckpoint(resume, firstIteration)
      : new RunState(
          {
            objective: objective?.trim() || task,
            status: 'pending',
            progress: '',
          },
          requiresApproval ? 'planning' : 'executing',
        );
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
            from: resume.approval ? 'waiting_approval' : 'waiting_user',
            firstIndex: resume.checkpoint.transitionCount,
          }
        : {},
    );
    const result = (answer: string, stopReason: LoopStopReason, n: number) =>
      run.result(answer, stopReason, n, machine);
    const lastIteration = run.phaseStart + this.config.maxIterations - 1;
    let mustAnswer: MustAnswerReason | null = null;

    for (
      let iteration = firstIteration;
      iteration <= lastIteration;
      iteration++
    ) {
      const last = iteration === lastIteration;
      mustAnswer ??= last ? 'iteration_limit' : null;
      const planning = run.phase === 'planning';

      try {
        // 1. Perceber
        throwIfAborted(signal);
        if (resume && iteration === firstIteration) {
          if (resume.approval?.decision === 'approve') {
            machine.transition(
              'approved',
              iteration,
              'Plano aprovado: executar com as ferramentas.',
            );
          } else if (resume.approval?.decision === 'revise') {
            machine.transition(
              'revision_requested',
              iteration,
              `Ajustes pedidos no plano: ${clipReason(resume.approval.feedback ?? '')}`,
            );
          } else {
            machine.transition(
              'resumed',
              iteration,
              'Usuário respondeu: continuar com as respostas.',
            );
          }
        } else {
          machine.transition(
            iteration === 1 ? 'start' : 'iterate',
            iteration,
            iteration === 1
              ? planning
                ? 'Início: planejar antes de executar (exige aprovação).'
                : 'Início: perceber a tarefa e o objetivo.'
              : describeIterate(run, mustAnswer),
          );
        }
        const perception = this.perceive(
          task,
          iteration,
          lastIteration,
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
          planning
            ? 'Percepção pronta: propor um plano, sem ferramentas.'
            : perception.tools.length > 0
              ? 'Percepção pronta: decidir o próximo passo.'
              : 'Percepção pronta, sem ferramentas: precisa responder.',
        );

        // 2. Raciocinar
        const reasoning = await reasoner.reason(perception, signal);
        run.addUsage(reasoning.usage);
        const { decision, dropped } = adaptDecision(
          reasoning.decision,
          planning,
          toolIds(allTools),
        );
        run.assess(decision);
        run.step(iteration, 'reason', describeDecision(decision, dropped), {
          usage: reasoning.usage,
          finishReason: reasoning.finishReason,
        });

        if (decision.kind === 'propose_plan') {
          // Pausa: nada roda antes de alguém revisar o plano.
          run.planRounds++;
          run.pendingPlan = decision.plan;
          run.history.push({
            index: iteration,
            thought: decision.thought,
            action: null,
            observation: null,
            plan: structuredClone(decision.plan),
          });
          machine.transition(
            'plan_proposed',
            iteration,
            `Plano proposto (rodada ${run.planRounds}, ${decision.plan.steps.length} ${decision.plan.steps.length === 1 ? 'passo' : 'passos'}): aguardando aprovação.`,
          );
          return run.pauseResult({ plan: decision.plan }, iteration, machine);
        }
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
            return run.pauseResult(
              { questions: decision.questions },
              iteration,
              machine,
            );
          }
          machine.transition(
            'forced_stop',
            iteration,
            mustAnswer
              ? `Precisava ${planning ? 'propor o plano' : 'responder'} (${MUST_ANSWER_LABELS[mustAnswer]}), mas quis perguntar ao usuário.`
              : 'Limite de rodadas de perguntas atingido, mas quis perguntar de novo.',
          );
          return result(
            planning
              ? ''
              : fallbackAnswer(
                  [
                    decision.thought,
                    ...decision.questions.map((q) => `- ${q.question}`),
                  ].join('\n'),
                  iteration,
                ),
            planning ? 'no_plan' : 'max_iterations',
            iteration,
          );
        }
        if (mustAnswer) {
          // O modelo insistiu em agir quando precisava responder: encerra.
          machine.transition(
            'forced_stop',
            iteration,
            `Precisava ${planning ? 'propor o plano' : 'responder'} (${MUST_ANSWER_LABELS[mustAnswer]}), mas escolheu ${decision.tool}.`,
          );
          return planning
            ? result('', 'no_plan', iteration)
            : result(
                fallbackAnswer(decision.thought, iteration),
                'max_iterations',
                iteration,
              );
        }
        if (planning) {
          // Garantia da aprovação (spec 007, RNF1): o ToolBox não é chamado.
          const action: LoopAction = {
            tool: decision.tool,
            input: decision.input,
          };
          machine.transition(
            'tool_refused',
            iteration,
            `Quis usar ${action.tool} no planejamento: recusado, nada foi executado.`,
          );
          const observation: Observation = {
            tool: action.tool,
            ok: false,
            content: PLANNING_TOOL_REFUSAL,
            durationMs: 0,
            repeated: false,
          };
          run.step(
            iteration,
            'observe',
            clip(describeObservation(observation)),
            { ok: false },
          );
          run.history.push({
            index: iteration,
            thought: decision.thought,
            action,
            observation,
          });
          continue;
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
    lastIteration: number,
    tools: ToolBox,
    run: RunState,
    machine: LoopStateMachine,
    mustAnswer: MustAnswerReason | null,
    memory: AgentMemory | undefined,
  ): Perception {
    const planning = run.phase === 'planning';
    return {
      task,
      objective: run.goal.objective,
      current: run.current(machine),
      iteration,
      maxIterations: lastIteration,
      tools: mustAnswer || planning ? [] : tools.specs(),
      history: [...run.history],
      mustAnswer,
      canAsk: !mustAnswer && run.questionRounds < this.config.maxQuestionRounds,
      memory: memory
        ? { items: memory.items, total: memory.total, notes: { ...run.notes } }
        : null,
      planning: planning
        ? {
            round: run.planRounds + 1,
            revision: run.revision,
            availableTools: tools.specs(),
          }
        : null,
      approvedPlan: run.approvedPlan,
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

/** Ids das tools da versão (e de memória), para conferir o plano. */
function toolIds(tools: ToolBox): Set<string> {
  return new Set(tools.specs().map((spec) => spec.id));
}

/**
 * Ajusta a decisão à fase: no planejamento, resposta final vira plano (nada
 * termina sem revisão) e o plano só cita tools da versão; na execução, um
 * plano inesperado vira resposta final.
 */
function adaptDecision(
  decision: Decision,
  planning: boolean,
  known: Set<string>,
): { decision: Decision; dropped: string[] } {
  if (planning && decision.kind === 'final_answer') {
    const summary = limit(
      decision.answer.trim() || decision.thought.trim() || 'Plano',
      PLAN_SUMMARY_LIMIT,
    );
    const description = limit(
      decision.thought.trim() || summary,
      PLAN_STEP_LIMIT,
    );
    return {
      decision: {
        kind: 'propose_plan',
        thought: decision.thought,
        plan: { summary, steps: [{ description, tools: [] }] },
        goal: decision.goal,
      },
      dropped: [],
    };
  }
  if (decision.kind !== 'propose_plan') {
    return { decision, dropped: [] };
  }
  if (!planning) {
    return {
      decision: {
        kind: 'final_answer',
        thought: decision.thought,
        answer: renderPlanText(decision.plan),
        goal: decision.goal,
      },
      dropped: [],
    };
  }
  const dropped = new Set<string>();
  const steps = decision.plan.steps.map((step) => ({
    description: step.description,
    tools: step.tools.filter((tool) => {
      if (known.has(tool)) return true;
      dropped.add(tool);
      return false;
    }),
  }));
  return {
    decision: { ...decision, plan: { summary: decision.plan.summary, steps } },
    dropped: [...dropped].sort(),
  };
}

/** Plano em texto corrido (para logs e respostas). */
export function renderPlanText(plan: ProposedPlan): string {
  return [
    plan.summary,
    ...plan.steps.map(
      (step, index) =>
        `${index + 1}. ${step.description}${step.tools.length > 0 ? ` [${step.tools.join(', ')}]` : ''}`,
    ),
  ].join('\n');
}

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
  /** Primeira volta da fase atual (spec 007): o orçamento conta daqui. */
  phaseStart = 1;
  planRounds = 0;
  pendingPlan: ProposedPlan | null = null;
  approvedPlan: ProposedPlan | null = null;
  revision: PlanRevision | null = null;
  private usage: LoopUsage = {
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
  };

  constructor(
    readonly goal: Goal,
    public phase: LoopPhaseKind = 'executing',
  ) {}

  /**
   * Restaura uma execução pausada: grava as respostas na volta da pergunta ou
   * aplica a decisão sobre o plano, que abre uma fase nova (aprovado: execução;
   * ajustes: outra rodada de planejamento) a partir de `firstIteration`.
   */
  static fromCheckpoint(
    { checkpoint, answers, approval }: LoopResume,
    firstIteration: number,
  ): RunState {
    const run = new RunState(
      { ...checkpoint.goal },
      checkpoint.phase ?? 'executing',
    );
    run.history.push(...structuredClone(checkpoint.history));
    run.repeatedActions = checkpoint.repeatedActions;
    run.lastActionKey = checkpoint.lastActionKey;
    run.toolCalls = checkpoint.toolCalls;
    run.failedToolCalls = checkpoint.failedToolCalls;
    run.questionRounds = checkpoint.questionRounds;
    run.notes = { ...checkpoint.notes };
    run.usage = { ...checkpoint.usage };
    run.phaseStart = checkpoint.phaseStartIteration ?? 1;
    run.planRounds = checkpoint.planRounds ?? 0;
    run.pendingPlan = checkpoint.pendingPlan ?? null;
    run.approvedPlan = checkpoint.approvedPlan ?? null;
    run.revision = checkpoint.revision ?? null;

    if (approval) {
      const plan = run.pendingPlan;
      if (!plan) {
        throw new Error('Checkpoint sem plano pendente: não dá para aprovar.');
      }
      run.pendingPlan = null;
      run.phaseStart = firstIteration;
      if (approval.decision === 'approve') {
        run.phase = 'executing';
        run.approvedPlan = plan;
        run.revision = null;
      } else {
        run.phase = 'planning';
        run.revision = {
          plan,
          feedback: approval.feedback?.trim() || '(sem comentário)',
        };
      }
      return run;
    }

    const asked = run.history.at(-1)?.questions ?? [];
    asked.forEach((question, index) => {
      question.answer = answers[index]?.trim() || '(sem resposta)';
    });
    return run;
  }

  pauseResult(
    pause: { questions?: ClarifyingQuestion[]; plan?: ProposedPlan },
    iteration: number,
    machine: LoopStateMachine,
  ): LoopResult {
    const awaiting = pause.plan ? 'approval' : 'answers';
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
      phase: this.phase,
      awaiting,
      phaseStartIteration: this.phaseStart,
      planRounds: this.planRounds,
      pendingPlan: this.pendingPlan ? structuredClone(this.pendingPlan) : null,
      approvedPlan: this.approvedPlan
        ? structuredClone(this.approvedPlan)
        : null,
      revision: this.revision ? structuredClone(this.revision) : null,
    };
    return {
      ...this.result(
        '',
        awaiting === 'approval' ? 'needs_approval' : 'needs_input',
        iteration,
        machine,
      ),
      pause: {
        questions: pause.questions ?? [],
        ...(pause.plan ? { plan: structuredClone(pause.plan) } : {}),
        checkpoint,
      },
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
  if (perception.planning) {
    parts.push(`fase de planejamento (rodada ${perception.planning.round})`);
  }
  if (perception.approvedPlan) {
    parts.push('com plano aprovado');
  }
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

function describeDecision(decision: Decision, dropped: string[]): string {
  const thought = decision.thought.trim();
  const next =
    decision.kind === 'final_answer'
      ? 'Decisão: responder.'
      : decision.kind === 'propose_plan'
        ? [
            'Decisão: propor o plano para aprovação.',
            renderPlanText(decision.plan),
            ...(dropped.length > 0
              ? [
                  `Ferramentas fora da versão descartadas do plano: ${dropped.join(', ')}.`,
                ]
              : []),
          ].join('\n')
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

/** Texto curto, de uma linha, para o motivo de uma transição. */
function clipReason(text: string): string {
  return limit(text.replace(/\s+/g, ' ').trim() || '(sem comentário)', 200);
}

function sum(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}
