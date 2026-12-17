import type { Run, RunPage, RunSummary } from '../../../run.types.js';
import type {
  RunPageResponse,
  RunResponse,
  RunSummaryResponse,
} from './dto/run-response.dto.js';

type RunBase = Omit<RunSummary, 'inputPreview' | 'outputPreview'>;

function presentBase(run: RunBase) {
  return {
    id: run.id,
    agentId: run.agentId,
    status: run.status,
    trigger: run.trigger,
    version: run.version,
    error: run.error,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    costUsd: run.costUsd,
    durationMs: run.durationMs,
    scheduledFor: iso(run.scheduledFor),
    parentRunId: run.parentRunId,
    chainDepth: run.chainDepth,
    createdAt: run.createdAt.toISOString(),
    startedAt: iso(run.startedAt),
    finishedAt: iso(run.finishedAt),
  };
}

export function presentRunSummary(run: RunSummary): RunSummaryResponse {
  return {
    ...presentBase(run),
    inputPreview: run.inputPreview,
    outputPreview: run.outputPreview,
  };
}

export function presentRunPage(page: RunPage): RunPageResponse {
  return {
    items: page.items.map(presentRunSummary),
    total: page.total,
    limit: page.limit,
    offset: page.offset,
  };
}

export function presentRun(run: Run): RunResponse {
  return {
    ...presentBase(run),
    input: run.input,
    output: run.output,
    finishReason: run.finishReason,
    totalTokens: run.totalTokens,
    model: run.model,
    agent: run.agent,
    steps: run.steps.map((step) => ({ ...step })),
    loop: run.loop ? { ...run.loop } : null,
    transitions: run.transitions.map((transition) => ({ ...transition })),
    parentRun: run.parentRun
      ? { id: run.parentRun.id, agent: { ...run.parentRun.agent } }
      : null,
    notes: { ...run.notes },
    memoriesSaved: run.memoriesSaved.map((memory) => ({ ...memory })),
    handoffs: run.handoffs.map((handoff) => ({
      ...handoff,
      agent: { ...handoff.agent },
      createdAt: handoff.createdAt.toISOString(),
      startedAt: iso(handoff.startedAt),
      finishedAt: iso(handoff.finishedAt),
    })),
    questions: run.questions.map((question) => ({
      ...question,
      options: [...question.options],
      answeredAt: iso(question.answeredAt),
    })),
    approvals: run.approvals.map((approval) => ({
      round: approval.round,
      summary: approval.summary,
      steps: approval.steps.map((step) => ({
        description: step.description,
        tools: [...step.tools],
      })),
      decision: approval.decision,
      feedback: approval.feedback,
      decidedAt: iso(approval.decidedAt),
      createdAt: approval.createdAt.toISOString(),
    })),
  };
}

function iso(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}
