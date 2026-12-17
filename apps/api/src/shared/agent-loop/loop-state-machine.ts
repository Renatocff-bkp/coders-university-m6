// Máquina de estados do loop do agente: os estados possíveis, as transições
// permitidas entre eles e o registro de cada transição feita.

/**
 * Estados do loop. `idle` é o inicial; os três últimos são finais.
 * `waiting_user` é uma pausa: a execução para e volta com as respostas.
 * `waiting_approval` também (spec 007): para até alguém revisar o plano.
 */
export const LOOP_STATES = [
  'idle',
  'perceiving',
  'reasoning',
  'acting',
  'observing',
  'waiting_user',
  'waiting_approval',
  'completed',
  'stopped',
  'failed',
] as const;
export type LoopState = (typeof LOOP_STATES)[number];

export const FINAL_LOOP_STATES = ['completed', 'stopped', 'failed'] as const;

/** Por que uma transição aconteceu. */
export const TRANSITION_EVENTS = [
  /** Começo da execução ou nova volta depois de observar. */
  'start',
  'iterate',
  /** Percepção montada: vai para o modelo. */
  'perceived',
  /** Modelo escolheu usar uma ferramenta. */
  'tool_chosen',
  /** Modelo deu a resposta final. */
  'answered',
  /** Modelo quis agir quando precisava responder (limite ou repetição). */
  'forced_stop',
  /** Ferramenta executada: o resultado vai ser observado. */
  'acted',
  /** Modelo pediu esclarecimento: pausa até o usuário responder. */
  'asked',
  /** Usuário respondeu: a execução continua de onde parou. */
  'resumed',
  /** Erro do provedor, abort ou timeout. */
  'error',
  /** Fase de planejamento (spec 007): o agente propôs um plano para revisão. */
  'plan_proposed',
  /** Plano aprovado: a execução continua, agora com as ferramentas. */
  'approved',
  /** Revisor pediu ajustes: o agente volta a planejar com o comentário. */
  'revision_requested',
  /** Revisor cancelou a execução na revisão do plano. */
  'cancelled',
  /** Modelo quis usar uma ferramenta no planejamento: recusado, sem executar. */
  'tool_refused',
] as const;
export type TransitionEvent = (typeof TRANSITION_EVENTS)[number];

/**
 * Transições permitidas: estado de origem → evento → estado de destino.
 * Qualquer estado não final também pode ir para `failed` com `error`.
 */
export const LOOP_TRANSITIONS = {
  idle: { start: 'perceiving' },
  perceiving: { perceived: 'reasoning' },
  reasoning: {
    tool_chosen: 'acting',
    answered: 'completed',
    forced_stop: 'stopped',
    asked: 'waiting_user',
    plan_proposed: 'waiting_approval',
    tool_refused: 'observing',
  },
  acting: { acted: 'observing' },
  observing: { iterate: 'perceiving' },
  waiting_user: { resumed: 'perceiving' },
  waiting_approval: {
    approved: 'perceiving',
    revision_requested: 'perceiving',
    cancelled: 'stopped',
  },
  completed: {},
  stopped: {},
  failed: {},
} as const satisfies Record<
  LoopState,
  Partial<Record<TransitionEvent, LoopState>>
>;

export interface LoopTransition {
  /** Ordem da transição na execução, a partir de 0. */
  index: number;
  from: LoopState;
  to: LoopState;
  event: TransitionEvent;
  /** Volta em que aconteceu (0 antes da primeira). */
  iteration: number;
  /** Explicação curta, em linguagem natural. */
  reason: string;
}

export class InvalidTransitionError extends Error {
  override name = 'InvalidTransitionError';

  constructor(
    readonly from: LoopState,
    readonly event: TransitionEvent,
  ) {
    super(`Transição inválida no loop: ${from} --${event}-->`);
  }
}

export function isFinalState(state: LoopState): boolean {
  return (FINAL_LOOP_STATES as readonly LoopState[]).includes(state);
}

/** Destino de um evento a partir de um estado, ou null se não é permitido. */
export function nextState(
  from: LoopState,
  event: TransitionEvent,
): LoopState | null {
  if (event === 'error') {
    return isFinalState(from) ? null : 'failed';
  }
  const targets: Partial<Record<TransitionEvent, LoopState>> =
    LOOP_TRANSITIONS[from];
  return targets[event] ?? null;
}

/** Eventos aceitos a partir de um estado (para mostrar ao modelo e na UI). */
export function allowedEvents(from: LoopState): TransitionEvent[] {
  return TRANSITION_EVENTS.filter((event) => nextState(from, event) !== null);
}

/**
 * Guarda o estado atual e só muda por uma transição permitida; cada uma fica
 * registrada e é avisada a quem acompanha a execução.
 */
export class LoopStateMachine {
  private current: LoopState;
  private readonly log: LoopTransition[] = [];
  private readonly firstIndex: number;

  /**
   * `from` e `firstIndex` servem para retomar uma execução pausada: a máquina
   * volta em `waiting_user` (ou `waiting_approval`) e continua a numeração
   * das transições.
   */
  constructor(
    private readonly onTransition?: (transition: LoopTransition) => void,
    {
      from = 'idle',
      firstIndex = 0,
    }: { from?: LoopState; firstIndex?: number } = {},
  ) {
    this.current = from;
    this.firstIndex = firstIndex;
  }

  /** Total de transições, contando as de antes da retomada. */
  get count(): number {
    return this.firstIndex + this.log.length;
  }

  get state(): LoopState {
    return this.current;
  }

  get transitions(): LoopTransition[] {
    return [...this.log];
  }

  can(event: TransitionEvent): boolean {
    return nextState(this.current, event) !== null;
  }

  transition(
    event: TransitionEvent,
    iteration: number,
    reason: string,
  ): LoopTransition {
    const to = nextState(this.current, event);
    if (!to) {
      throw new InvalidTransitionError(this.current, event);
    }
    const transition: LoopTransition = {
      index: this.count,
      from: this.current,
      to,
      event,
      iteration,
      reason,
    };
    this.current = to;
    this.log.push(transition);
    this.onTransition?.(transition);
    return transition;
  }
}
