// API interna simulada (contrato das specs 001 e 002) sobre um banco em
// memória. É a mesma lógica para os testes de componente (MSW) e para os E2E
// (Playwright `page.route`), para que os dois testem contra o mesmo
// comportamento.
import type {
  Agent,
  AgentVersion,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '../features/agents/types';
import type { AgentMemory } from '../features/memory/types';
import type { Run } from '../features/runs/types';
import {
  ALL_PROVIDER_KEYS,
  defaultAgents,
  errorBodies,
  fixtureId,
  pageOf,
  runnableOf,
  type ProviderKeys,
} from './fixtures/agents';
import {
  AUTH_ERROR,
  costOf,
  completedLoop,
  loopSteps,
  makeRun,
  MOCK_OUTPUT,
  scheduledAgentRuns,
  toSummary,
  versionsOf,
} from './fixtures/runs';
import { defaultMemories } from './fixtures/memories';
import { MockKnowledgeDb } from './mock-knowledge';

export interface MockRequest {
  method: string;
  /** Caminho sem o prefixo `/api`, ex.: `/agents/123`. */
  path: string;
  query: URLSearchParams;
  body?: unknown;
}

export interface MockResponse {
  status: number;
  body?: unknown;
}

const REFUSALS = {
  endpoint_disabled: 'A execução manual está desligada para este agente.',
  model_not_allowed:
    'O modelo deste agente não está mais disponível. Escolha outro antes de executar.',
  provider_key_missing: (model: string) =>
    `A chave do provedor ${model.startsWith('openai/') ? 'OpenAI' : 'Anthropic'} não está configurada na API.`,
};

export class MockAgentsDb {
  agents: Agent[] = [];
  versions = new Map<string, AgentVersion[]>();
  runs: Run[] = [];
  /** Memórias de longo prazo por agente (mais nova primeiro). */
  memories = new Map<string, AgentMemory[]>();
  providerKeys: ProviderKeys = { ...ALL_PROVIDER_KEYS };
  /** Como as próximas execuções terminam. */
  nextRunOutcome: 'succeeded' | 'failed' = 'succeeded';
  /** `true` para segurar as execuções em `queued` (sem avançar nos GETs). */
  holdRuns = false;
  /** Base de conhecimento simulada (spec 005). */
  readonly knowledge = new MockKnowledgeDb();
  private created = 0;

  constructor(
    agents: Agent[] = defaultAgents,
    runs: Run[] = scheduledAgentRuns,
  ) {
    this.reset(agents, runs);
  }

  reset(agents: Agent[] = defaultAgents, runs: Run[] = scheduledAgentRuns) {
    this.agents = agents.map((agent) => structuredClone(agent));
    this.versions = new Map(
      this.agents.map((agent) => [agent.id, versionsOf(agent)]),
    );
    const ids = new Set(this.agents.map((agent) => agent.id));
    this.runs = runs
      .filter((run) => ids.has(run.agentId))
      .map((run) => structuredClone(run));
    this.memories = new Map(
      [...defaultMemories()].filter(([agentId]) => ids.has(agentId)),
    );
    this.providerKeys = { ...ALL_PROVIDER_KEYS };
    this.nextRunOutcome = 'succeeded';
    this.holdRuns = false;
    this.knowledge.reset();
    this.created = 0;
    this.answers.clear();
    this.approvalDecisions.clear();
  }

  find(id: string) {
    return this.agents.find((agent) => agent.id === id);
  }

  findRun(id: string) {
    return this.runs.find((run) => run.id === id);
  }

  handle(request: MockRequest): MockResponse {
    const { method, path } = request;
    if (path.startsWith('/knowledge/')) {
      return this.knowledge.handle(method, path, request.query, request.body);
    }
    const answersMatch = /^\/runs\/([^/]+)\/answers\/?$/.exec(path);
    if (answersMatch && method === 'POST') {
      return this.answerRun(decodeURIComponent(answersMatch[1]), request.body);
    }
    const approvalMatch = /^\/runs\/([^/]+)\/approval\/?$/.exec(path);
    if (approvalMatch && method === 'POST') {
      return this.decideApproval(
        decodeURIComponent(approvalMatch[1]),
        request.body,
      );
    }
    const runMatch = /^\/runs\/([^/]+)\/?$/.exec(path);
    if (runMatch) {
      if (method !== 'GET') return { status: 404, body: errorBodies.notFound };
      return this.getRun(decodeURIComponent(runMatch[1]));
    }
    const sub =
      /^\/agents\/([^/]+)\/(runs|versions|memories)(?:\/([^/]+))?\/?$/.exec(
        path,
      );
    if (sub) {
      const agent = this.find(decodeURIComponent(sub[1]));
      if (!agent) return { status: 404, body: errorBodies.notFound };
      if (sub[2] === 'memories') {
        return this.handleMemories(
          agent,
          request,
          sub[3] === undefined ? undefined : decodeURIComponent(sub[3]),
        );
      }
      return sub[2] === 'runs'
        ? this.handleRuns(agent, request)
        : this.handleVersions(agent, request, sub[3]);
    }
    return this.handleAgents(request);
  }

  /** Agente como a API devolve, com `runnable` calculado agora. */
  present(agent: Agent): Agent {
    return { ...agent, runnable: runnableOf(agent, this.providerKeys) };
  }

  private handleAgents({
    method,
    path,
    query,
    body,
  }: MockRequest): MockResponse {
    const match = /^\/agents(?:\/([^/]+))?\/?$/.exec(path);
    if (!match) return { status: 404, body: errorBodies.notFound };
    const id = match[1] ? decodeURIComponent(match[1]) : undefined;

    if (!id && method === 'GET') {
      const page = pageOf(this.agents, {
        status: query.get('status') ?? 'active',
        limit: Number(query.get('limit') ?? 20),
        offset: Number(query.get('offset') ?? 0),
      });
      return {
        status: 200,
        body: { ...page, items: page.items.map((a) => this.present(a)) },
      };
    }
    if (!id && method === 'POST')
      return this.create(body as CreateAgentRequest);
    if (!id) return { status: 404, body: errorBodies.notFound };

    const agent = this.find(id);
    if (!agent) return { status: 404, body: errorBodies.notFound };
    if (method === 'GET') return { status: 200, body: this.present(agent) };
    if (method === 'PATCH')
      return this.update(agent, body as UpdateAgentRequest);
    if (method === 'DELETE') {
      if (agent.status === 'active') {
        agent.status = 'archived';
        agent.archivedAt = new Date().toISOString();
      }
      return { status: 204 };
    }
    return { status: 404, body: errorBodies.notFound };
  }

  private handleVersions(
    agent: Agent,
    { method, query }: MockRequest,
    rawNumber?: string,
  ): MockResponse {
    if (method !== 'GET') return { status: 404, body: errorBodies.notFound };
    const versions = this.versions.get(agent.id) ?? [];
    if (rawNumber !== undefined) {
      const number = Number(rawNumber);
      if (!Number.isInteger(number) || number < 1) {
        return {
          status: 400,
          body: errorBodies.badRequest([
            { path: 'number', message: 'número inválido' },
          ]),
        };
      }
      const version = versions.find((v) => v.number === number);
      return version
        ? { status: 200, body: version }
        : {
            status: 404,
            body: { ...errorBodies.notFound, message: 'Versão não encontrada' },
          };
    }
    const limit = Number(query.get('limit') ?? 20);
    const offset = Number(query.get('offset') ?? 0);
    const sorted = [...versions].sort((a, b) => b.number - a.number);
    return {
      status: 200,
      body: {
        items: sorted
          .slice(offset, offset + limit)
          .map(({ instructions: _instructions, ...summary }) => summary),
        total: sorted.length,
        limit,
        offset,
      },
    };
  }

  private handleMemories(
    agent: Agent,
    { method, query }: MockRequest,
    memoryId?: string,
  ): MockResponse {
    const memories = this.memories.get(agent.id) ?? [];
    if (memoryId !== undefined) {
      if (method !== 'DELETE') {
        return { status: 404, body: errorBodies.notFound };
      }
      const kept = memories.filter((memory) => memory.id !== memoryId);
      if (kept.length === memories.length) {
        return {
          status: 404,
          body: { ...errorBodies.notFound, message: 'Memória não encontrada' },
        };
      }
      this.memories.set(agent.id, kept);
      return { status: 204 };
    }
    if (method !== 'GET') return { status: 404, body: errorBodies.notFound };
    const limit = Number(query.get('limit') ?? 20);
    const offset = Number(query.get('offset') ?? 0);
    const sorted = [...memories].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return {
      status: 200,
      body: {
        items: sorted.slice(offset, offset + limit),
        total: sorted.length,
        limit,
        offset,
      },
    };
  }

  private handleRuns(
    agent: Agent,
    { method, query, body }: MockRequest,
  ): MockResponse {
    if (method === 'GET') {
      const limit = Number(query.get('limit') ?? 20);
      const offset = Number(query.get('offset') ?? 0);
      const runs = this.runs
        .filter((run) => run.agentId === agent.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      runs.forEach((run) => this.advance(run));
      return {
        status: 200,
        body: {
          items: runs.slice(offset, offset + limit).map(toSummary),
          total: runs.length,
          limit,
          offset,
        },
      };
    }
    if (method !== 'POST') return { status: 404, body: errorBodies.notFound };

    const rawInput = (body as { input?: unknown } | undefined)?.input;
    const input = typeof rawInput === 'string' ? rawInput.trim() : '';
    if (input.length > 20_000) {
      return {
        status: 400,
        body: errorBodies.badRequest([
          {
            path: 'input',
            message:
              'Muito grande: esperado que string tenha <=20000 caracteres',
          },
        ]),
      };
    }
    const runnable = runnableOf(agent, this.providerKeys);
    if (runnable.reason === 'archived') {
      return { status: 409, body: errorBodies.archivedConflict };
    }
    if (runnable.reason !== null) {
      const refusal = REFUSALS[runnable.reason];
      return {
        status: 422,
        body: {
          statusCode: 422,
          error: 'Unprocessable Entity',
          message:
            typeof refusal === 'function' ? refusal(agent.model) : refusal,
          reason: runnable.reason,
        },
      };
    }
    this.created += 1;
    const now = new Date().toISOString();
    const run = makeRun(agent, {
      id: fixtureId(30_000 + this.created),
      status: 'queued',
      input: input || 'Execute sua tarefa conforme as suas instruções.',
      output: null,
      error: null,
      finishReason: null,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      costUsd: null,
      durationMs: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      steps: [],
      loop: null,
      transitions: [],
      questions: [],
      parentRun: null,
      handoffs: [],
    });
    this.runs.unshift(run);
    return { status: 202, body: toSummary(run) };
  }

  /** Respostas recebidas por Run, para os testes conferirem. */
  answers = new Map<string, string[]>();

  private answerRun(id: string, body: unknown): MockResponse {
    const run = this.findRun(id);
    if (!run) return { status: 404, body: errorBodies.notFound };
    if (run.status !== 'waiting_input') {
      return {
        status: 409,
        body: {
          statusCode: 409,
          error: 'Conflict',
          message: 'A execução não está esperando respostas.',
        },
      };
    }
    const answers = (body as { answers?: unknown } | undefined)?.answers;
    const open = run.questions.filter((question) => question.answer === null);
    if (
      !Array.isArray(answers) ||
      answers.length !== open.length ||
      answers.some((answer) => typeof answer !== 'string' || !answer.trim())
    ) {
      return {
        status: 400,
        body: errorBodies.badRequest([
          { path: 'answers', message: 'Responda todas as perguntas.' },
        ]),
      };
    }
    const now = new Date().toISOString();
    open.forEach((question, i) =>
      Object.assign(question, {
        answer: (answers[i] as string).trim(),
        answeredAt: now,
      }),
    );
    this.answers.set(id, answers as string[]);
    Object.assign(run, { status: 'queued' });
    return { status: 202, body: run };
  }

  /** Decisões sobre o plano recebidas por Run (spec 007). */
  approvalDecisions = new Map<
    string,
    { decision: string; feedback?: string }[]
  >();

  private decideApproval(id: string, body: unknown): MockResponse {
    const run = this.findRun(id);
    if (!run) return { status: 404, body: errorBodies.notFound };
    const pending = run.approvals.at(-1);
    if (run.status !== 'waiting_approval' || !pending || pending.decision) {
      return {
        status: 409,
        body: {
          statusCode: 409,
          error: 'Conflict',
          message: 'Esta execução não está aguardando aprovação.',
        },
      };
    }
    const { decision, feedback } = (body ?? {}) as {
      decision?: string;
      feedback?: string;
    };
    if (
      decision !== 'approve' &&
      decision !== 'revise' &&
      decision !== 'cancel'
    ) {
      return {
        status: 400,
        body: errorBodies.badRequest([
          { path: 'decision', message: 'Decisão inválida.' },
        ]),
      };
    }
    const comment = feedback?.trim() ?? '';
    if (decision === 'revise' && !comment) {
      return {
        status: 400,
        body: errorBodies.badRequest([
          {
            path: 'feedback',
            message: 'Escreva o que precisa mudar no plano.',
          },
        ]),
      };
    }
    const now = new Date().toISOString();
    Object.assign(pending, {
      decision,
      feedback: comment || null,
      decidedAt: now,
    });
    const list = this.approvalDecisions.get(id) ?? [];
    list.push({ decision, ...(feedback === undefined ? {} : { feedback }) });
    this.approvalDecisions.set(id, list);
    Object.assign(
      run,
      decision === 'cancel'
        ? {
            status: 'cancelled',
            error: 'Cancelada na revisão do plano.',
            finishedAt: now,
          }
        : { status: 'queued' },
    );
    return { status: 200, body: run };
  }

  private getRun(id: string): MockResponse {
    const run = this.findRun(id);
    if (!run) {
      return /^[0-9a-f-]{36}$/i.test(id)
        ? {
            status: 404,
            body: {
              ...errorBodies.notFound,
              message: 'Execução não encontrada',
            },
          }
        : {
            status: 400,
            body: errorBodies.badRequest([
              { path: 'id', message: 'UUID inválido' },
            ]),
          };
    }
    this.advance(run);
    return { status: 200, body: run };
  }

  /** Cada leitura avança uma etapa: queued → running → terminada. */
  private advance(run: Run) {
    if (this.holdRuns) return;
    const now = new Date().toISOString();
    if (run.status === 'queued') {
      Object.assign(run, { status: 'running', startedAt: now });
      return;
    }
    if (run.status !== 'running') return;
    const durationMs = 3_400;
    if (this.nextRunOutcome === 'failed') {
      Object.assign(run, {
        status: 'failed',
        error: AUTH_ERROR,
        finishedAt: now,
        durationMs,
      });
      return;
    }
    const inputTokens = 1200;
    const outputTokens = 350;
    Object.assign(run, {
      status: 'succeeded',
      output: MOCK_OUTPUT,
      finishReason: 'stop',
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      costUsd: costOf(run.model, inputTokens, outputTokens),
      finishedAt: now,
      durationMs,
      steps: loopSteps(MOCK_OUTPUT, inputTokens, outputTokens),
      ...completedLoop(run.input),
    });
  }

  private chainOf(
    enabled: boolean,
    targetAgentId: string | null,
  ): Agent['triggers']['agent'] {
    const target = this.agents.find((item) => item.id === targetAgentId);
    return {
      enabled,
      targetAgentId,
      target: target
        ? { id: target.id, name: target.name, status: target.status }
        : null,
    };
  }

  private nameTaken(name: string, exceptId?: string) {
    return this.agents.some(
      (agent) =>
        agent.status === 'active' &&
        agent.id !== exceptId &&
        agent.name.toLowerCase() === name.trim().toLowerCase(),
    );
  }

  private create(body: CreateAgentRequest): MockResponse {
    if (this.nameTaken(body.name))
      return { status: 409, body: errorBodies.nameConflict };
    this.created += 1;
    const now = new Date().toISOString();
    const agent: Agent = {
      id: fixtureId(9000 + this.created),
      name: body.name,
      description: body.description ?? '',
      status: 'active',
      instructions: body.instructions,
      objective: (body.objective ?? '').trim(),
      temperature: body.temperature ?? null,
      executionMode: body.executionMode ?? 'loop',
      model: body.model,
      currentVersion: 1,
      tools: [...(body.tools ?? [])],
      knowledgeCollectionIds: [...(body.knowledgeCollectionIds ?? [])].sort(),
      requiresApproval: body.requiresApproval ?? false,
      runnable: { manual: true, reason: null },
      memory: { enabled: body.memory?.enabled ?? true },
      triggers: {
        endpoint: { enabled: body.triggers?.endpoint?.enabled ?? true },
        cron: {
          enabled: body.triggers?.cron?.enabled ?? false,
          expression: body.triggers?.cron?.expression ?? null,
          timezone: body.triggers?.cron?.timezone ?? 'UTC',
        },
        agent: this.chainOf(
          body.triggers?.agent?.enabled ?? false,
          body.triggers?.agent?.targetAgentId ?? null,
        ),
      },
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
    };
    this.agents.unshift(agent);
    this.versions.set(agent.id, versionsOf(agent));
    return { status: 201, body: this.present(agent) };
  }

  private update(agent: Agent, body: UpdateAgentRequest): MockResponse {
    if (agent.status === 'archived')
      return { status: 409, body: errorBodies.archivedConflict };
    if (body.name !== undefined && this.nameTaken(body.name, agent.id)) {
      return { status: 409, body: errorBodies.nameConflict };
    }
    const instructions = body.instructions ?? agent.instructions;
    const model = body.model ?? agent.model;
    const tools = body.tools ?? agent.tools;
    const knowledgeCollectionIds = [
      ...(body.knowledgeCollectionIds ??
        (tools.includes('knowledge_search')
          ? agent.knowledgeCollectionIds
          : [])),
    ].sort();
    const objective = body.objective?.trim() ?? agent.objective;
    const temperature =
      body.temperature === undefined ? agent.temperature : body.temperature;
    const executionMode = body.executionMode ?? agent.executionMode;
    const requiresApproval = body.requiresApproval ?? agent.requiresApproval;
    const newVersion =
      requiresApproval !== agent.requiresApproval ||
      objective !== agent.objective ||
      temperature !== agent.temperature ||
      executionMode !== agent.executionMode ||
      instructions.trim() !== agent.instructions.trim() ||
      model !== agent.model ||
      tools.join(',') !== agent.tools.join(',') ||
      knowledgeCollectionIds.join(',') !==
        agent.knowledgeCollectionIds.join(',');
    const chain = body.triggers?.agent;
    const cron = body.triggers?.cron;
    Object.assign(agent, {
      name: body.name ?? agent.name,
      description: body.description ?? agent.description,
      instructions,
      model,
      tools: [...tools],
      knowledgeCollectionIds,
      objective,
      temperature,
      executionMode,
      requiresApproval,
      currentVersion: agent.currentVersion + (newVersion ? 1 : 0),
      memory: { enabled: body.memory?.enabled ?? agent.memory.enabled },
      triggers: {
        endpoint: {
          enabled:
            body.triggers?.endpoint?.enabled ?? agent.triggers.endpoint.enabled,
        },
        cron: {
          enabled: cron?.enabled ?? agent.triggers.cron.enabled,
          expression: cron?.expression ?? agent.triggers.cron.expression,
          timezone: cron?.timezone ?? agent.triggers.cron.timezone,
        },
        agent: this.chainOf(
          chain?.enabled ?? agent.triggers.agent.enabled,
          chain?.targetAgentId === undefined
            ? agent.triggers.agent.targetAgentId
            : chain.targetAgentId,
        ),
      },
      updatedAt: new Date().toISOString(),
    });
    if (newVersion) {
      const versions = (this.versions.get(agent.id) ?? []).map((v) => ({
        ...v,
        current: false,
      }));
      versions.push({
        number: agent.currentVersion,
        instructions,
        model,
        tools: [...tools],
        knowledgeCollectionIds,
        objective,
        temperature,
        executionMode,
        requiresApproval,
        createdAt: agent.updatedAt,
        current: true,
      });
      this.versions.set(agent.id, versions);
    }
    return { status: 200, body: this.present(agent) };
  }
}
