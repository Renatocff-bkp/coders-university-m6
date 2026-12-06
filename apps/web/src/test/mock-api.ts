// API interna simulada (contrato da spec 001) sobre um banco em memória. É a
// mesma lógica para os testes de componente (MSW) e para os E2E (Playwright
// `page.route`), para que os dois testem contra o mesmo comportamento.
import type {
  Agent,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '../features/agents/types';
import {
  defaultAgents,
  errorBodies,
  fixtureId,
  pageOf,
} from './fixtures/agents';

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

export class MockAgentsDb {
  agents: Agent[] = [];
  private created = 0;

  constructor(agents: Agent[] = defaultAgents) {
    this.reset(agents);
  }

  reset(agents: Agent[] = defaultAgents) {
    this.agents = agents.map((agent) => structuredClone(agent));
    this.created = 0;
  }

  find(id: string) {
    return this.agents.find((agent) => agent.id === id);
  }

  handle({ method, path, query, body }: MockRequest): MockResponse {
    const match = /^\/agents(?:\/([^/]+))?\/?$/.exec(path);
    if (!match) return { status: 404, body: errorBodies.notFound };
    const id = match[1] ? decodeURIComponent(match[1]) : undefined;

    if (!id && method === 'GET') {
      return {
        status: 200,
        body: pageOf(this.agents, {
          status: query.get('status') ?? 'active',
          limit: Number(query.get('limit') ?? 20),
          offset: Number(query.get('offset') ?? 0),
        }),
      };
    }
    if (!id && method === 'POST')
      return this.create(body as CreateAgentRequest);
    if (!id) return { status: 404, body: errorBodies.notFound };

    const agent = this.find(id);
    if (!agent) return { status: 404, body: errorBodies.notFound };
    if (method === 'GET') return { status: 200, body: agent };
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
      model: body.model,
      triggers: {
        endpoint: { enabled: body.triggers?.endpoint?.enabled ?? true },
        cron: {
          enabled: body.triggers?.cron?.enabled ?? false,
          expression: body.triggers?.cron?.expression ?? null,
          timezone: body.triggers?.cron?.timezone ?? 'UTC',
        },
      },
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
    };
    this.agents.unshift(agent);
    return { status: 201, body: agent };
  }

  private update(agent: Agent, body: UpdateAgentRequest): MockResponse {
    if (agent.status === 'archived')
      return { status: 409, body: errorBodies.archivedConflict };
    if (body.name !== undefined && this.nameTaken(body.name, agent.id)) {
      return { status: 409, body: errorBodies.nameConflict };
    }
    const cron = body.triggers?.cron;
    Object.assign(agent, {
      name: body.name ?? agent.name,
      description: body.description ?? agent.description,
      instructions: body.instructions ?? agent.instructions,
      model: body.model ?? agent.model,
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
      },
      updatedAt: new Date().toISOString(),
    });
    return { status: 200, body: agent };
  }
}
