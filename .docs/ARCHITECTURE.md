# Arquitetura

## Visão geral

Monorepo [Turborepo](https://turborepo.dev) + [Bun](https://bun.sh) workspaces com duas aplicações:

```
┌──────────────────┐   HTTP/JSON (REST)   ┌──────────────────┐   SQL   ┌──────────────┐
│  apps/web        │ ───────────────────▶ │  apps/api        │ ──────▶ │  Postgres 17 │
│  React + Vite    │ ◀─────────────────── │  NestJS 12       │         │  (Docker)    │
└──────────────────┘   streaming (SSE)    └────────┬─────────┘         └──────────────┘
                                                   │
                                                   ▼
                                          Provedores de LLM / ferramentas
```

- **`apps/api`** é a única dona dos dados e dos segredos. Ela cadastra os agentes, executa-os junto aos provedores de LLM e persiste execuções e verificações.
- **`apps/web`** é a interface de gerenciamento. Não fala com o banco nem com provedores de LLM: tudo passa pela API.

## Estrutura do repositório

```
.
├── apps/
│   ├── api/                 # NestJS (existe)
│   └── web/                 # React + Vite (existe)
├── packages/                # pacotes compartilhados (vazio por enquanto)
├── migrations/              # migrations Drizzle geradas a partir do schema da API
├── scripts/                 # scripts de suporte (ex.: cto-audit)
├── .docs/                   # documentação de contexto (este diretório)
├── .specs/                  # specs de features (create-spec / implement-me), modelo em _template.md
├── .plans/                  # planos de implementação aprovados (implement-me)
├── .agents/skills/          # skills dos agentes de código (espelhadas em .claude/skills)
├── .claude/                 # comandos e subagentes do Claude Code
├── docker-compose.yml       # Postgres local
└── turbo.json               # pipeline de tarefas
```

## Stack

| Camada          | Tecnologia                                                            | Situação |
| --------------- | --------------------------------------------------------------------- | -------- |
| Runtime / PM    | Node >= 24, Bun 1.4.5 (workspaces)                                    | existe   |
| Orquestração    | Turborepo 2                                                           | existe   |
| Backend         | NestJS 12 (ESM), `@nestjs/platform-express`                           | existe   |
| Banco           | Postgres 17 (Docker Compose, porta `54322`)                           | existe   |
| ORM             | Drizzle ORM + drizzle-kit, migrations em `/migrations`                | existe   |
| Observabilidade | NestJS Observe (`@nestjs/observe`), opcional via `.env`               | existe   |
| Testes          | Vitest (unitário e e2e), Supertest                                    | existe   |
| Lint / format   | oxlint (`--type-aware`), Prettier                                     | existe   |
| Frontend        | React 19 + Vite 8 + TypeScript, React Router 8 (data router)          | existe   |
| UI              | Tailwind CSS 4 + shadcn/ui (ver [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)) | existe   |
| Dados (web)     | TanStack Query 5, React Hook Form + Zod 4                             | existe   |
| Testes (web)    | Vitest + Testing Library + MSW (jsdom); Playwright + axe (E2E)        | existe   |
| Agentes (LLM)   | [Mastra](https://mastra.ai) (`@mastra/core`), atrás da `AgentFactory` | existe   |
| Validação       | Zod 4 + `StandardSchemaValidationPipe`                                | existe   |
| OpenAPI         | `@nestjs/swagger` (lê os schemas Zod via Standard Schema)             | existe   |

## apps/api (NestJS)

```
apps/api/src/
├── main.ts                      # bootstrap, escuta em PORT (8080 no .env.example)
├── app.module.ts                # módulo raiz: Observe + Database + Mastra + interfaces HTTP
├── internal-docs.ts             # OpenAPI da API interna em /internal/docs (fora de produção)
├── shared/
│   ├── database/
│   │   ├── database.module.ts   # módulo global: Pool pg + instância Drizzle (tokens DATABASE / DATABASE_POOL)
│   │   └── schema.ts            # schema Drizzle (fonte das migrations)
│   └── mastra/
│       ├── mastra.module.ts     # instância Mastra do processo + AgentFactory + AgentRegistry
│       ├── agent.factory.ts     # agente salvo → Agent da Mastra (sem executar)
│       ├── agent.registry.ts    # registra/substitui/remove agentes na instância Mastra, sob demanda
│       └── models.ts            # lista de modelos permitidos (provider/model)
└── modules/                     # um módulo por contexto de domínio
    ├── agents/                  # CRUD de agentes (existe)
    │   ├── agents.module.ts     # domínio: AgentsService + AgentsRepository
    │   ├── agents.service.ts    # casos de uso
    │   ├── agents.repository.ts # Drizzle (transações, tradução de 23505)
    │   ├── agent.rules.ts       # modelo, cron, timezone, mescla do PATCH
    │   ├── agent.errors.ts      # erros de domínio
    │   ├── agent.types.ts       # tipos de domínio
    │   └── interfaces/http/
    │       └── internal/        # API interna (apps/web): controller, DTOs Zod, presenter, filter, pipe
    ├── runs/                    # (planejado) execução e histórico de execuções
    └── evaluations/             # (planejado) casos de teste e verificações
```

Princípios:

- **Um módulo NestJS por contexto de domínio** (`agents`, `runs`, `evaluations`), cada um com controller → service → acesso a dados. Controllers só tratam HTTP (validação, status, DTOs); a regra de negócio fica no service.
- **`shared/`** guarda infraestrutura transversal (banco, config, integração com LLM). Módulos de domínio não importam uns dos outros por caminho interno; dependem do que o outro módulo exporta.
- **Banco**: injete `DATABASE` (`NodePgDatabase<typeof schema>`) via `@Inject(DATABASE)`. O schema fica em `shared/database/schema.ts` (ou é dividido por módulo e reexportado ali).
- **Domínio × interface**: o domínio de um módulo (service, repository, regras, tipos, erros) não importa nada de `interfaces/`, de DTOs Zod, de `@nestjs/swagger` nem de exceções HTTP. Cada interface (`interfaces/http/internal/` hoje; `interfaces/http/public/` no futuro) tem módulo, DTOs, presenter e filter próprios e depende só do service exportado. Erros de domínio viram HTTP no filter da interface. Um teste (`agents.architecture.spec.ts`) garante a regra.
- **Mastra**: o Postgres é a fonte da verdade; a `AgentFactory` monta o `Agent` da Mastra a partir do registro salvo e o `AgentRegistry` o registra na instância `Mastra` do processo (`new Mastra({ logger: false })`, sem storage nem servidor próprios). O registro é um cache em memória preenchido sob demanda por `AgentsService.runtimeAgent(id)`: registra na primeira resolução, substitui (`removeAgent` + `addAgent`) quando o `updatedAt` salvo é mais novo e remove ao arquivar. Como cada instância da API compara com o banco a cada resolução, várias instâncias convergem sem sincronização entre si. Só `src/shared/mastra/` importa `@mastra/*` (garantido por `agents.architecture.spec.ts`).
- **Execução de agentes** fica atrás de uma interface própria (ex.: `AgentRunner`) para que provedor de LLM e ferramentas possam ser trocados e simulados nos testes.
- **Segredos** (chaves de LLM e de ferramentas) vêm de variáveis de ambiente / armazenamento cifrado e nunca são devolvidos pela API.

### API HTTP

- REST com JSON, recursos no plural: `/agents`, `/agents/:id/versions`, `/runs`, `/runs/:id`, `/evaluations`.
- A **API interna** (consumida pela `apps/web`) não tem prefixo e é a única existente; nenhum endpoint é público. Existentes: `POST/GET /agents`, `GET/PATCH/DELETE /agents/:id` (`DELETE` arquiva).
- Execuções longas expõem o andamento por **Server-Sent Events** (`GET /runs/:id/events`) ou retorno em streaming (o Nest aceita `ReadableStream`/async generator no handler).
- Erros seguem o formato padrão de exceção do Nest (`statusCode`, `message`, `error`). Os `400` de validação trazem também `issues: [{ path, message }]`, com o caminho do campo em notação de ponto (`""` quando não há campo).
- Validação de entrada com Standard Schema (Zod, mensagens em pt-BR) via `InternalValidationPipe` (subclasse do `StandardSchemaValidationPipe` que produz `issues`).
- Documentação OpenAPI via `@nestjs/swagger` em `GET /internal/docs` (JSON em `/internal/docs-json`), só dos controllers internos e desligada com `NODE_ENV=production`.

### Banco

| Tabela          | Conteúdo                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `agents`        | identidade e status (`agent_status`: `active`/`archived`); único parcial `lower(name)` entre ativos |
| `agent_configs` | 1:1 com `agents`: instruções, modelo, `endpoint_enabled`, `cron_*`                                  |

## apps/web (React + Vite)

```
apps/web/
├── index.html               # script inline aplica o tema antes da primeira pintura
├── vite.config.ts           # React, Tailwind, alias @/, proxy /api, preload da fonte
├── playwright.config.ts     # E2E contra `vite preview` com a API interceptada
├── scripts/check-bundle.mjs # bundle inicial ≤ 250 KB gzip, sem luxon/cronstrue (roda no build)
├── e2e/                     # Playwright: fluxos, axe, teclado; screenshots.spec.ts (fora do gate)
└── src/
    ├── main.tsx             # bootstrap React + fontes
    ├── app/                 # router (data router), layout (sidebar, breadcrumb, tema), providers, erros
    ├── features/agents/
    │   ├── pages/           # lista, detalhe, criar e editar (criar/editar via lazy)
    │   ├── components/      # agents-table, agent-form, schedule-preview, archive-agent-dialog, ...
    │   ├── api.ts           # chamadas HTTP do contexto
    │   ├── hooks.ts         # TanStack Query (chaves ['agents','list'|'detail', ...])
    │   ├── types.ts         # contrato da API (sem Zod, fica no bundle inicial)
    │   ├── schemas.ts       # schema Zod do formulário (só no chunk do formulário)
    │   ├── models.ts        # modelos permitidos com nomes amigáveis
    │   ├── form-values.ts   # formulário ↔ POST/PATCH (diff do PATCH, regras da agenda)
    │   └── search-params.ts # filtro e página na URL
    ├── components/ui/       # componentes shadcn/ui
    ├── hooks/               # useMediaQuery, useIsMobile, useCronTools
    ├── lib/                 # api-client (ApiError), format (Intl pt-BR), cron (sob demanda), time-zones
    └── test/                # setup, fixtures, API simulada (mock-api.ts) e handlers MSW
```

- SPA servida pelo Vite. Em desenvolvimento e no `vite preview`, o proxy do Vite encaminha `/api` para `http://localhost:8080` **removendo o prefixo `/api`** (as rotas da API não têm prefixo), o que evita CORS. Em produção será preciso um reverse proxy equivalente ou `VITE_API_URL` absoluto + CORS na API (fora do escopo da spec 003).
- A URL da API vem de `VITE_API_URL` (padrão `/api`). Nenhum segredo vai para variáveis `VITE_*` (elas entram no bundle).
- Estado do servidor com TanStack Query (`staleTime` 30 s; `retry` só para rede/5xx; mutações sem retry); estado local de UI com React; filtro e página da lista na URL.
- Agendas: `cron` (mesmo pacote e versão da API, via `cron/dist/time.js` para não puxar `child_process`) e `cronstrue` (`pt_BR`) carregados sob demanda.
- A web espelha o contrato da API em `features/agents/types.ts`/`models.ts`; as fixtures de teste seguem o mesmo contrato. Se divergir, ver `packages/contracts` abaixo.
- **Não** é Next.js: as skills `next-best-practices` não se aplicam; use `vercel-react-best-practices` nas partes de React.

## packages/

Vazio por enquanto. Candidatos quando houver necessidade real nas duas apps:

- `packages/contracts` — tipos/schemas (Zod) dos DTOs compartilhados entre API e web.
- `packages/tsconfig` — configurações TypeScript base.

Só crie um pacote compartilhado quando o código for de fato usado pelas duas apps.

## Infraestrutura local

| Serviço  | Como sobe          | Endereço                                                  |
| -------- | ------------------ | --------------------------------------------------------- |
| Postgres | `bun run infra:up` | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| API      | `bun run dev:api`  | `http://localhost:8080`                                   |
| Web      | `bun run dev:web`  | `http://localhost:5173` (proxy `/api` → API)              |

## Variáveis de ambiente

Definidas em `.env` (copiar de `.env.example`). Nunca commite `.env`.

| Variável             | App | Uso                                        |
| -------------------- | --- | ------------------------------------------ |
| `NODE_ENV`           | api | ambiente                                   |
| `PORT`               | api | porta HTTP (8080)                          |
| `DATABASE_URL`       | api | conexão Postgres                           |
| `DATABASE_POOL_MAX`  | api | tamanho do pool                            |
| `OBSERVE_APP_KEY`    | api | NestJS Observe (vazio = sem telemetria)    |
| `OBSERVE_APP_SECRET` | api | NestJS Observe                             |
| `ANTHROPIC_API_KEY`  | api | chave da Anthropic (modelos `anthropic/*`) |
| `OPENAI_API_KEY`     | api | chave da OpenAI (modelos `openai/*`)       |
| `VITE_API_URL`       | web | URL base da API (padrão `/api`)            |

As chaves de LLM são lidas pela Mastra (model router) só na chamada ao modelo, ou seja, na execução (spec 002). O CRUD funciona sem elas.
