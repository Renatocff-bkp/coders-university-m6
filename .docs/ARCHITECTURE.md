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

| Camada          | Tecnologia                                                             | Situação |
| --------------- | ---------------------------------------------------------------------- | -------- |
| Runtime / PM    | Node >= 24, Bun 1.4.5 (workspaces)                                     | existe   |
| Orquestração    | Turborepo 2                                                            | existe   |
| Backend         | NestJS 12 (ESM), `@nestjs/platform-express`                            | existe   |
| Banco           | Postgres 17 (Docker Compose, porta `54322`)                            | existe   |
| ORM             | Drizzle ORM + drizzle-kit, migrations em `/migrations`                 | existe   |
| Observabilidade | NestJS Observe (`@nestjs/observe`), opcional via `.env`                | existe   |
| Testes          | Vitest (unitário e e2e), Supertest                                     | existe   |
| Lint / format   | oxlint (`--type-aware`), Prettier                                      | existe   |
| Frontend        | React 19 + Vite 8 + TypeScript, React Router 8 (data router)           | existe   |
| UI              | Tailwind CSS 4 + shadcn/ui (ver [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md))  | existe   |
| Dados (web)     | TanStack Query 5, React Hook Form + Zod 4                              | existe   |
| Testes (web)    | Vitest + Testing Library + MSW (jsdom); Playwright + axe (E2E)         | existe   |
| Agentes (LLM)   | [Mastra](https://mastra.ai) (`@mastra/core`), atrás da `AgentFactory`  | existe   |
| Validação       | Zod 4 + `StandardSchemaValidationPipe`                                 | existe   |
| Cache           | L1 Redis 8 (`@redis/client`) + L2 Postgres (`cache_entries`), spec 006 | existe   |
| OpenAPI         | `@nestjs/swagger` (lê os schemas Zod via Standard Schema)              | existe   |

## apps/api (NestJS)

```
apps/api/src/
├── load-env.ts                  # carrega o .env da raiz (primeiro import do main.ts)
├── main.ts                      # bootstrap, escuta em PORT (8080 no .env.example)
├── app.module.ts                # módulo raiz: Observe + Database + Mastra + interfaces HTTP
├── internal-docs.ts             # OpenAPI da API interna em /internal/docs (fora de produção)
├── shared/
│   ├── cache/                   # cache em duas camadas (spec 006), módulo global
│   │   ├── cache-port.ts        # porta Cache (token CACHE): get/set/getOrSet/delete/clear/status
│   │   ├── cache-namespaces.ts  # namespaces conhecidos (lista fechada): embedding.query
│   │   ├── cache-key.ts         # sha256 do JSON canônico + normalização do texto
│   │   ├── layered-cache.ts     # L1 → L2 → origem, repopulação, degradação, contadores
│   │   ├── redis-cache-layer.ts # L1: prefixo + namespace, EX, SCAN+UNLINK, timeout por operação
│   │   ├── redis-client.ts      # único arquivo que importa @redis/client
│   │   ├── postgres-cache-layer.ts # L2: cache_entries com expires_at
│   │   ├── in-memory-cache-layer.ts # camada falsa para testes
│   │   └── cache.config.ts      # CACHE_* / REDIS_URL validadas no boot
│   ├── database/
│   │   ├── database.module.ts   # módulo global: Pool pg + instância Drizzle (tokens DATABASE / DATABASE_POOL)
│   │   └── schema.ts            # schema Drizzle (fonte das migrations)
│   └── mastra/
│       ├── mastra.module.ts     # instância Mastra do processo + AgentFactory + AgentRegistry + AgentRunner
│       ├── agent.factory.ts     # versão salva → Agent da Mastra (sem executar)
│       ├── agent.registry.ts    # registra versões na instância Mastra (chave = id da versão), sob demanda
│       ├── agent-runner.ts      # contrato AgentRunner (token AGENT_RUNNER), AgentRunError, maskSecrets
│       ├── mastra-agent-runner.ts # AgentRunner real: agent.generate + classificação de erros do provedor
│       ├── provider-keys.ts     # diz se a chave de um provedor está configurada (sem expor o valor)
│       ├── mastra-embedder.ts   # Embedder (token EMBEDDER) via model router de embeddings da Mastra (spec 005)
│       ├── tools/knowledge-search.tool.ts # tool knowledge_search: trechos como dados, presos às coleções da versão
│       └── models.ts            # modelos permitidos (provider/model) com preços por 1M tokens
│   ├── knowledge/
│   │   └── knowledge-ports.ts   # portas Embedder, VectorStore, KnowledgeSearch e seus erros (spec 005)
│   └── vector-store/
│       ├── vector-store.module.ts      # VECTOR_STORE (Pinecone), PINECONE_* / KNOWLEDGE_PINECONE_INDEX validadas no boot
│       ├── pinecone-vector-store.ts    # cliente REST do Pinecone (API 2025-01), índice criado sob demanda
│       └── in-memory-vector-store.ts   # mesma semântica em memória, para os testes
└── modules/                     # um módulo por contexto de domínio
    ├── agents/                  # CRUD e versões de agentes
    │   ├── agents.module.ts     # domínio: AgentsService + AgentsRepository
    │   ├── agents.service.ts    # casos de uso; runnable; changes$ (RxJS) para o agendador
    │   ├── agents.repository.ts # Drizzle (transações, versionamento com FOR UPDATE, 23505)
    │   ├── agent.rules.ts       # modelo, cron, timezone, mescla do PATCH, nova versão, runnable
    │   ├── agent.errors.ts      # erros de domínio
    │   ├── agent.types.ts       # tipos de domínio
    │   └── interfaces/http/
    │       └── internal/        # API interna (apps/web): controller, DTOs Zod, presenter, filter, pipe
    ├── runs/                    # execução manual e por cron, histórico (spec 002)
    │   ├── runs.module.ts       # domínio: service, repository, executor, scheduler, sweeper, config
    │   ├── runs.service.ts      # criar manual (202), disparo de cron, listar, detalhar
    │   ├── runs.repository.ts   # Drizzle; transições condicionais ao status; ON CONFLICT do cron
    │   ├── run.executor.ts      # fila FIFO em memória, RUN_MAX_CONCURRENCY, timeout por AbortSignal
    │   ├── run.scheduler.ts     # um CronJob (cron@4.4.2) por agente; sync de 60 s + changes$
    │   ├── run-sweeper.ts       # encerra Runs órfãs (boot e a cada 60 s)
    │   ├── run.rules.ts         # entradas padrão, prévias, mensagens seguras
    │   ├── runs.config.ts       # RUN_TIMEOUT_MS / RUN_MAX_CONCURRENCY validadas no boot
    │   └── interfaces/http/internal/ # POST/GET /agents/:id/runs, GET /runs/:id
    ├── memory/                  # memória de longo prazo dos agentes (spec 004)
    │   ├── memory.module.ts     # domínio: service, repository, config
    │   ├── memory.service.ts    # listar/esquecer; forAgent() → porta AgentMemory presa ao agente e à Run
    │   ├── memory.repository.ts # Drizzle; sempre filtra por agent_id; upsert com dedupe; full-text em português
    │   ├── memory.rules.ts      # tamanho, mascaramento, corte das recentes, id curto
    │   ├── memory.config.ts     # AGENT_MEMORY_* validadas no boot
    │   └── interfaces/http/internal/ # GET /agents/:id/memories, DELETE /agents/:id/memories/:memoryId
    ├── cache/                   # só interfaces/http/internal: GET /cache/status, DELETE /cache (spec 006)
    ├── knowledge/               # base de conhecimento: coleções, ingestão, busca (spec 005)
    │   ├── knowledge.module.ts  # domínio: service, repository, executor, sweeper, reconciler, config
    │   ├── knowledge.service.ts # coleções, ingestão (texto/arquivos), busca; forVersion() → porta KnowledgeSearch
    │   ├── knowledge.repository.ts # Drizzle; dedupe por hash; trechos com embedding (real[]) para reindexar
    │   ├── ingestion.pipeline.ts   # extrair → normalizar → hash → dividir → embeddings → Postgres → Pinecone
    │   ├── ingestion.executor.ts   # fila FIFO em memória, KNOWLEDGE_MAX_CONCURRENCY, pulso a cada 30 s
    │   ├── ingestion.sweeper.ts    # documentos sem pulso viram failed (boot e a cada 60 s)
    │   ├── index.reconciler.ts     # compara trechos × vetores por namespace e reenvia do Postgres
    │   ├── chunker.ts / file-signature.ts / extractors/ # divisão em trechos, assinatura e extração (unpdf, mammoth, word-extractor)
    │   └── interfaces/http/internal/ # /knowledge/... (multer em memória para os uploads)
    └── evaluations/             # (planejado) casos de teste e verificações
```

Princípios:

- **Um módulo NestJS por contexto de domínio** (`agents`, `runs`, `evaluations`), cada um com controller → service → acesso a dados. Controllers só tratam HTTP (validação, status, DTOs); a regra de negócio fica no service.
- **`shared/`** guarda infraestrutura transversal (banco, config, integração com LLM). Módulos de domínio não importam uns dos outros por caminho interno; dependem do que o outro módulo exporta.
- **Banco**: injete `DATABASE` (`NodePgDatabase<typeof schema>`) via `@Inject(DATABASE)`. O schema fica em `shared/database/schema.ts` (ou é dividido por módulo e reexportado ali).
- **Domínio × interface**: o domínio de um módulo (service, repository, regras, tipos, erros) não importa nada de `interfaces/`, de DTOs Zod, de `@nestjs/swagger` nem de exceções HTTP. Cada interface (`interfaces/http/internal/` hoje; `interfaces/http/public/` no futuro) tem módulo, DTOs, presenter e filter próprios e depende só do service exportado. Erros de domínio viram HTTP no filter da interface. Um teste (`agents.architecture.spec.ts`) garante a regra.
- **Mastra**: o Postgres é a fonte da verdade; a `AgentFactory` monta o `Agent` da Mastra a partir de uma **versão** salva (instruções + modelo) e o `AgentRegistry` o registra na instância `Mastra` do processo (`new Mastra({ logger: false })`, sem storage nem servidor próprios), com o id da versão como chave. Como a versão é imutável, uma entrada nunca fica desatualizada e várias instâncias convergem sem sincronização; arquivar o agente remove todas as versões dele. Só `src/shared/mastra/` importa `@mastra/*` (garantido por `agents.architecture.spec.ts` e `runs.architecture.spec.ts`).
- **Execução de agentes** fica atrás de `AgentRunner` (token `AGENT_RUNNER`): a implementação real é a `MastraAgentRunner`; os testes injetam uma falsa com `overrideProvider` e nunca chamam um provedor real. A execução é assíncrona e em processo: `POST /agents/:id/runs` grava a Run `queued` e responde `202`; o `RunExecutor` da mesma instância a executa (fila FIFO, `RUN_MAX_CONCURRENCY`, `RUN_TIMEOUT_MS`). Cada instância tem os seus `CronJob`s; o índice único `(agent_id, scheduled_for)` garante uma Run por horário. Runs de uma instância que caiu são encerradas pela varredura (`RunSweeper`).
- **Leitura cruzada documentada**: `runs.repository` lê `agents.name` e `agent_versions` por join nas consultas (para não fazer uma query por Run) e nunca grava nas tabelas de agentes; o resto do módulo `runs` fala com agentes só pelo `AgentsService` (garantido por `runs.architecture.spec.ts`). O `RunsRepository.start` também lê `agent_configs.memory_enabled` por join (spec 004) e `agent_versions.knowledge_collection_ids` (spec 005).
- **Memória (spec 004)**: o `RunExecutor` pede ao `MemoryService` uma porta `AgentMemory` presa ao agente e à Run (as recentes já carregadas + salvar, buscar, esquecer) e a entrega ao loop. As tools `memory_save`, `memory_search`, `memory_forget`, `note_set` e `note_remove` são do próprio loop (`shared/agent-loop/memory-tools.ts`, sem Zod), não do catálogo de tools da versão. As notas vivem no estado do loop, vão no checkpoint e são gravadas em `runs.notes` a cada transição. Memórias e notas entram na percepção dentro de blocos delimitados, como dados. O módulo `memory` não depende de `runs` (`memory.architecture.spec.ts`).
- **Base de conhecimento (spec 005)**: um único banco vetorial, o **Pinecone Local** em Docker (`ghcr.io/pinecone-io/pinecone-local`, versão fixa), com um índice (`KNOWLEDGE_PINECONE_INDEX`, 1536 dimensões, cosseno) e **um namespace por coleção** (`kc_<uuid sem hífens>`). O Postgres é a fonte da verdade: guarda documentos, trechos e o embedding de cada trecho, então o índice pode ser reconstruído sem gerar embeddings de novo (`IndexReconciler` no boot e em `POST /knowledge/reindex`). O emulador não aceita o SDK oficial v10; o cliente é REST (`X-Pinecone-API-Version: 2025-01`) e fica só em `shared/vector-store/`. Embeddings vêm da OpenAI via model router da Mastra (`KNOWLEDGE_EMBEDDING_MODEL`). A ingestão é assíncrona como as Runs: os `POST` respondem `202` e o `IngestionExecutor` processa em memória; documentos de uma instância que caiu viram `failed` pela varredura. O `RunExecutor` entrega ao loop uma porta `KnowledgeSearch` presa às coleções da versão (`KnowledgeService.forVersion`): o modelo só escolhe a consulta, nunca as coleções. O módulo `knowledge` não depende de `agents`/`runs`/`memory` (`knowledge.architecture.spec.ts`); a leitura cruzada é `knowledge.repository` contar em `agent_versions.knowledge_collection_ids` quantas versões usam uma coleção. Testes trocam `EMBEDDER` e `VECTOR_STORE` por fakes.
- **Cache (spec 006)**: componente genérico em `shared/cache/` atrás da porta `CACHE` (módulo global). Leitura read-through: L1 Redis (`CACHE_L1_TTL_SECONDS`, 24 h) → L2 Postgres (`cache_entries`, `CACHE_L2_TTL_SECONDS`, 30 dias) → origem; hit na L2 repopula a L1 com o menor entre o TTL dela e o tempo restante na L2. A chave é o sha256 de `[versão, namespace, ...partes]` em JSON canônico: o texto de origem nunca é gravado nem logado. Sem `REDIS_URL` só a L2 é usada; Redis fora do ar ou lento (`CACHE_REDIS_TIMEOUT_MS`) e Postgres falhando são pulados com aviso (no máximo um por minuto) e nunca derrubam a busca nem a Run. Uso atual: o embedding da consulta em `KnowledgeService.searchIn` (namespace `embedding.query`, chave = modelo + dimensões + consulta normalizada), que atende a tool `knowledge_search` e `POST /knowledge/search`. A ingestão não usa o cache. Só `shared/cache/redis-client.ts` importa `@redis/client` (`knowledge.architecture.spec.ts`). Os contadores de hits/misses são por instância.
- **Erros do provedor** viram mensagens seguras por categoria (autenticação, limite, indisponível, timeout, outros); o detalhe técnico vai só para o log, com `sk-…` mascarado. Entradas e saídas não são logadas.
- **Segredos** (chaves de LLM e de ferramentas) vêm de variáveis de ambiente / armazenamento cifrado e nunca são devolvidos pela API.

### API HTTP

- REST com JSON, recursos no plural: `/agents`, `/agents/:id/versions`, `/runs`, `/runs/:id`, `/evaluations`.
- A **API interna** (consumida pela `apps/web`) não tem prefixo e é a única existente; nenhum endpoint é público. Existentes: `POST/GET /agents`, `GET/PATCH/DELETE /agents/:id` (`DELETE` arquiva), `GET /agents/:id/versions[/:number]`, `POST/GET /agents/:id/runs` (`POST` responde `202`), `GET /runs/:id` (com `notes` e `memoriesSaved`), `POST /runs/:id/answers`, `POST /runs/:id/approval` (`approve`/`revise` com `feedback`/`cancel`, spec 007), `GET /agents/:id/memories`, `DELETE /agents/:id/memories/:memoryId` e a base de conhecimento: `GET/POST /knowledge/collections`, `GET/PATCH/DELETE /knowledge/collections/:id`, `GET /knowledge/collections/:id/documents`, `POST /knowledge/collections/:id/documents/text` e `/files` (multipart, `202`), `GET/DELETE /knowledge/documents/:id`, `POST /knowledge/search`, `GET /knowledge/status` e `POST /knowledge/reindex` (`202`); e o cache: `GET /cache/status` e `DELETE /cache?namespace=`.
- O andamento de uma execução é acompanhado por polling de `GET /runs/:id` (a web consulta a cada 2 s enquanto a Run está `queued`/`running`). Server-Sent Events ou streaming ficam para quando houver necessidade.
- Erros seguem o formato padrão de exceção do Nest (`statusCode`, `message`, `error`). Os `400` de validação trazem também `issues: [{ path, message }]`, com o caminho do campo em notação de ponto (`""` quando não há campo).
- Validação de entrada com Standard Schema (Zod, mensagens em pt-BR) via `InternalValidationPipe` (subclasse do `StandardSchemaValidationPipe` que produz `issues`).
- Documentação OpenAPI via `@nestjs/swagger` em `GET /internal/docs` (JSON em `/internal/docs-json`), só dos controllers internos e desligada com `NODE_ENV=production`.

### Banco

| Tabela                  | Conteúdo                                                                                                                                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents`                | identidade e status (`agent_status`: `active`/`archived`); único parcial `lower(name)` entre ativos                                                                                                                                                                                |
| `agent_configs`         | 1:1 com `agents`: `current_version_id`, `endpoint_enabled`, `cron_*`, `memory_enabled`                                                                                                                                                                                             |
| `agent_versions`        | versões imutáveis (instruções + modelo + tools + `knowledge_collection_ids uuid[]`, GIN); único `(agent_id, number)`                                                                                                                                                               |
| `knowledge_collections` | coleções: nome (único em `lower(name)`), descrição, `namespace` do Pinecone (único, imutável)                                                                                                                                                                                      |
| `knowledge_documents`   | documentos: origem (`text`/`file`), arquivo, status (`pending`/`processing`/`ready`/`failed`), erro, `content_hash` (único parcial por coleção), contagens; cascade da coleção                                                                                                     |
| `knowledge_chunks`      | trechos: `chunk_index`, conteúdo, `embedding real[]` e modelo (para reindexar sem novos embeddings); único `(document_id, chunk_index)`; cascade do documento                                                                                                                      |
| `runs`                  | execuções: status, origem, versão, entrada/saída, erro, tokens, `cost_usd`, datas, `notes` (jsonb); único parcial `(agent_id, scheduled_for)`                                                                                                                                      |
| `agent_memories`        | memória de longo prazo por agente: `content` (≤ 1000), origem (`source_run_id`, `source_version_id`, set null); `content_key` e `search` (tsvector português) gerados; único `(agent_id, content_key)`, GIN em `search`                                                            |
| `run_steps`             | passos de cada execução (`index`, tipo, texto, tokens)                                                                                                                                                                                                                             |
| `run_approvals`         | rodadas de revisão do plano (spec 007): `round`, `summary`, `steps` jsonb, `decision` (`approve`/`revise`/`cancel`, nula enquanto aguarda), `feedback`, `decided_at`; único `(run_id, round)`; cascade da Run. `agent_versions.requires_approval`; enums ganham `waiting_approval` |
| `cache_entries`         | L2 do cache (spec 006): `namespace`, `key_hash` (sha256), `value` jsonb, `expires_at`; PK `(namespace, key_hash)`, índice `(namespace, expires_at)`; vencidas são ignoradas e apagadas ao serem lidas                                                                              |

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
    │   ├── pages/           # lista, detalhe (layout com abas), criar, editar, versões (lazy)
    │   ├── components/      # agents-table, agent-form, schedule-preview, archive-agent-dialog, ...
    │   ├── api.ts           # chamadas HTTP do contexto
    │   ├── hooks.ts         # TanStack Query (chaves ['agents','list'|'detail', ...])
    │   ├── types.ts         # contrato da API (sem Zod, fica no bundle inicial)
    │   ├── schemas.ts       # schema Zod do formulário (só no chunk do formulário)
    │   ├── models.ts        # modelos permitidos com nomes amigáveis
    │   ├── form-values.ts   # formulário ↔ POST/PATCH (diff do PATCH, regras da agenda)
    │   └── search-params.ts # filtro e página na URL
    ├── features/runs/       # tipos, api, hooks (polling), runs-table, run-dialog, run-page (spec 002)
    ├── features/knowledge/  # /rag: coleções, colar texto, upload com progresso, documentos (polling 2 s), busca de teste (spec 005)
    ├── components/ui/       # componentes shadcn/ui
    ├── hooks/               # useMediaQuery, useIsMobile, useCronTools
    ├── lib/                 # api-client (ApiError, apiUpload com progresso via XHR), format (Intl pt-BR), cron (sob demanda), time-zones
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

| Serviço        | Como sobe          | Endereço                                                                                                              |
| -------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Postgres       | `bun run infra:up` | `postgresql://postgres:postgres@127.0.0.1:54322/postgres`                                                             |
| Pinecone Local | `bun run infra:up` | controle `http://localhost:5080`, índices em 5081–5090 (em memória: reiniciar o container apaga os vetores; reindexe) |
| Redis          | `bun run infra:up` | `redis://localhost:6379` (L1 do cache; sem persistência, 256 MB com `allkeys-lru`)                                    |
| API            | `bun run dev:api`  | `http://localhost:8080`                                                                                               |
| Web            | `bun run dev:web`  | `http://localhost:5173` (proxy `/api` → API)                                                                          |

## Variáveis de ambiente

Definidas em `.env` na raiz (copiar de `.env.example`). Nunca commite `.env`. A API carrega esse arquivo no boot (`src/load-env.ts`, com `process.loadEnvFile`); variáveis já presentes no ambiente têm precedência. Os testes não carregam o `.env`.

| Variável                                            | App | Uso                                                    |
| --------------------------------------------------- | --- | ------------------------------------------------------ |
| `NODE_ENV`                                          | api | ambiente                                               |
| `PORT`                                              | api | porta HTTP (8080)                                      |
| `DATABASE_URL`                                      | api | conexão Postgres                                       |
| `DATABASE_POOL_MAX`                                 | api | tamanho do pool                                        |
| `OBSERVE_APP_KEY`                                   | api | NestJS Observe (vazio = sem telemetria)                |
| `OBSERVE_APP_SECRET`                                | api | NestJS Observe                                         |
| `ANTHROPIC_API_KEY`                                 | api | chave da Anthropic (modelos `anthropic/*`)             |
| `OPENAI_API_KEY`                                    | api | chave da OpenAI (modelos `openai/*`)                   |
| `RUN_TIMEOUT_MS`                                    | api | tempo máximo de uma execução (300000)                  |
| `RUN_MAX_CONCURRENCY`                               | api | execuções simultâneas por instância (4)                |
| `AGENT_MEMORY_RECENT_LIMIT`                         | api | memórias recentes na percepção (20)                    |
| `AGENT_MEMORY_RECENT_CHARS`                         | api | teto de caracteres dessas memórias (4000)              |
| `AGENT_MEMORY_MAX_ITEMS`                            | api | memórias por agente (200)                              |
| `PINECONE_API_KEY`                                  | api | chave do Pinecone (`pclocal` no emulador)              |
| `PINECONE_CONTROLLER_HOST`                          | api | controle do Pinecone (`http://localhost:5080`)         |
| `KNOWLEDGE_PINECONE_INDEX`                          | api | nome do índice (`knowledge`)                           |
| `KNOWLEDGE_EMBEDDING_MODEL`                         | api | modelo de embeddings (`openai/text-embedding-3-small`) |
| `KNOWLEDGE_CHUNK_SIZE` / `_OVERLAP`                 | api | tamanho e sobreposição dos trechos (1000 / 150)        |
| `KNOWLEDGE_MAX_FILE_BYTES` / `_MAX_FILES`           | api | limites do upload (25 MB / 20)                         |
| `KNOWLEDGE_MAX_TEXT_CHARS` / `_MAX_EXTRACTED_CHARS` | api | texto colado (200 000) e extraído (2 000 000)          |
| `KNOWLEDGE_MAX_CONCURRENCY`                         | api | documentos processados ao mesmo tempo (2)              |
| `KNOWLEDGE_STALE_AFTER_MS`                          | api | documento sem pulso vira `failed` (120000)             |
| `KNOWLEDGE_SEARCH_TOP_K`                            | api | trechos por busca (5)                                  |
| `CACHE_ENABLED`                                     | api | liga o cache (`true`)                                  |
| `REDIS_URL`                                         | api | Redis da L1 (vazio = só Postgres)                      |
| `CACHE_KEY_PREFIX`                                  | api | prefixo das chaves no Redis (`cu6:`)                   |
| `CACHE_L1_TTL_SECONDS` / `CACHE_L2_TTL_SECONDS`     | api | validade no Redis / Postgres (86400 / 2592000)         |
| `CACHE_REDIS_TIMEOUT_MS`                            | api | tempo máximo de uma operação no Redis (200)            |
| `VITE_API_URL`                                      | web | URL base da API (padrão `/api`)                        |

As chaves de LLM são lidas pela Mastra (model router) só na chamada ao modelo. A API sobe sem elas: o agente aparece com `runnable.reason = provider_key_missing`, o `POST` manual responde `422` e o disparo de cron grava a Run já `failed`.
