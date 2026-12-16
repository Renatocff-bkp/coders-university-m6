# Desenvolvimento

## Setup

```bash
bun install               # instala dependências e o hook de commit (husky)
cp .env.example .env
bun run infra:up          # Postgres, Pinecone Local e Redis via Docker
bun run db:migrate        # aplica as migrations
bun run dev               # sobe todas as apps (turbo)
bun run dev:api           # só a API
bun run dev:web           # só a web (http://localhost:5173, proxy /api → :8080)
bunx playwright install chromium   # uma vez: navegador dos E2E da web
```

Depois de clonar, recrie o espelho das skills para o Claude Code (PowerShell):

```powershell
New-Item -ItemType Junction -Path .claude\skills -Target (Resolve-Path .agents\skills)
```

## Convenções gerais

- **TypeScript estrito** em tudo. Evite `any`; quando inevitável, isole e comente o motivo.
- **ESM**: imports relativos terminam em `.js` na API (`import { X } from './x.js'`). Use `import.meta.dirname` em vez de `__dirname`.
- **Formatação** é do Prettier (`.prettierrc`: aspas simples, ponto e vírgula, `trailingComma: all`, 80 colunas). Não formate à mão; rode `bun run format`.
- **Idioma**: código, identificadores, rotas e nomes de tabela em **inglês**; documentação, specs e mensagens de commit (descrição) em **português**.
- **Termos de domínio** seguem o glossário de [BUSINESS.md](BUSINESS.md#glossário-linguagem-ubíqua) (`Agent`, `AgentVersion`, `Run`, `RunStep`, `Tool`, `TestCase`, `Evaluation`).
- Dependências novas: versão exata quando for correção de segurança (ver [SECURITY.md](SECURITY.md)); prefira os pacotes first-party do Nest antes de adicionar uma lib (lista em `apps/api/AGENTS.md`).

### Nomenclatura

| Item                  | Padrão                         | Exemplo                     |
| --------------------- | ------------------------------ | --------------------------- |
| Arquivos (api)        | `kebab-case.<tipo>.ts`         | `agents.service.ts`         |
| Arquivos (web)        | `kebab-case.tsx`               | `agent-form.tsx`            |
| Componentes React     | `PascalCase`                   | `AgentForm`                 |
| Hooks                 | `useCamelCase`                 | `useAgentRuns`              |
| Classes Nest          | `PascalCase` + sufixo          | `AgentsController`          |
| Tabelas / colunas     | `snake_case`, tabela no plural | `agent_versions.created_at` |
| Rotas HTTP            | `kebab-case`, plural           | `/agents/:id/versions`      |
| Variáveis de ambiente | `UPPER_SNAKE_CASE`             | `DATABASE_URL`              |

## API (NestJS)

- Um módulo por contexto em `src/modules/<contexto>/` com `<contexto>.module.ts`, `.controller.ts`, `.service.ts`, `dto/` e testes ao lado (`*.spec.ts`).
- Controller fino: valida entrada, chama o service, devolve DTO. Nada de query no controller.
- Validação com Zod + `StandardSchemaValidationPipe` (`@Body({ schema })`, `@Param('id', { schema })`).
- Erros de domínio são classes próprias (`agent.errors.ts`, `run.errors.ts`) e viram HTTP no filter da interface. Não vaze mensagens do banco ou do provedor de LLM para o cliente.
- Acesso a dados via Drizzle injetando `DATABASE`. Operações que mudam mais de uma tabela usam transação (`db.transaction`).
- Chamadas a LLM/ferramentas passam pelo `AgentRunner` (token `AGENT_RUNNER`); os testes trocam por um fake com `overrideProvider`, sem rede.
- Timers de fundo (cron, varredura) só ligam fora de `NODE_ENV=test`; os testes chamam `sync()`, `fire()` e `sweep()` direto, com `Clock` injetável.
- Nunca logue segredos, prompts com dados sensíveis nem chaves de API.

### Banco (Drizzle)

1. Altere o schema (`src/shared/database/schema.ts`).
2. `bun run db:generate` — gera a migration em `/migrations`.
3. Revise o SQL gerado e commite **schema + migration juntos**.
4. `bun run db:migrate` para aplicar localmente.

Use `uuid` com `defaultRandom()` como chave primária, `timestamp with time zone` para datas (`created_at`, `updated_at`) e índices nas colunas de filtro/junção. Carregue a skill `supabase-postgres-best-practices` antes de mexer no schema.

## Web (React + Vite)

- Organização por feature em `src/features/<contexto>/`; componentes genéricos em `src/components/`.
- Componentes de UI vêm do shadcn/ui (ver [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)); não recrie botão, input, dialog etc.
- Chamadas HTTP centralizadas em um cliente (`src/lib/api-client.ts`) e expostas por hooks da feature.
- Formulários com validação Zod (mesmo schema do DTO, quando houver `packages/contracts`).
- Trate sempre os estados de carregamento, vazio e erro.
- Nada de segredo em variáveis `VITE_*`.
- Contrato da API em `features/<contexto>/types.ts` (sem Zod); schemas Zod só onde o formulário usa, para não levar a biblioteca ao bundle inicial.
- Bibliotecas pesadas e usadas só em algumas telas (ex.: `cron`/`luxon`, `cronstrue`) entram por `import()`; o `build` falha se o bundle inicial passar de 250 KB gzip ou contiver essas libs (`scripts/check-bundle.mjs`).
- Lint com oxlint + plugins `react`, `jsx-a11y` e `typescript` (`.oxlintrc.json`): regras de acessibilidade são gate.
- Testes de componente renderizam a app inteira em memória (`src/test/render.tsx`) com MSW sobre a API simulada de `src/test/mock-api.ts`; os E2E usam a mesma API simulada via `page.route` (`e2e/support/mock-api.ts`), sem Postgres.
- Revisão visual: `bun run --filter=web screenshots` gera as telas nos dois temas em `.qa/003-web-agents-app/` (375/768/1280px) e `.qa/002-agent-runs/` (375/1280px).
- Polling com `refetchInterval` do TanStack Query só enquanto há execução `queued`/`running`; com a aba oculta ele não refaz.

## Testes

- **Unitários** (`*.spec.ts`/`*.spec.tsx`) ao lado do código, com Vitest (`vi.fn()`, não `jest.fn()`). Cubra o comportamento que você mudou.
- **E2E da API** em `apps/api/test/*.e2e-spec.ts` (Supertest) para fluxos HTTP; precisam do Postgres no ar. Os arquivos rodam em série (`fileParallelism: false`), porque fazem `TRUNCATE` no mesmo banco.
- **E2E da web** em `apps/web/e2e/*.spec.ts` (Playwright + `@axe-core/playwright`) contra o build de produção (`vite preview`), com a API interceptada; exigem `bunx playwright install chromium`.
- Testes não chamam provedores de LLM reais: use fakes da abstração de execução. Na base de conhecimento, troque `EMBEDDER` (`test/fakes/hashing-embedder.ts`) e `VECTOR_STORE` (`InMemoryVectorStore`) com `overrideProvider`; as fixtures de extração ficam em `apps/api/test/fixtures/knowledge/`. No cache (spec 006), os unitários usam `InMemoryCacheLayer`; os e2e usam a L2 real no Postgres de teste e trocam `REDIS_CONNECTION` por `test/fakes/fake-redis.ts` (sem Redis real). Os testes não carregam o `.env`, então rodam sem `REDIS_URL`.
- Na web, o `XMLHttpRequest` do jsdom não passa pelo MSW: `src/test/setup.ts` o troca por `FetchBackedXhr` (`src/test/fetch-xhr.ts`) para testar uploads.

## Git

- Branch a partir de `main`: `feat/<descricao>`, `fix/<descricao>`, `docs/<descricao>`, `chore/<descricao>`.
- Commits em Conventional Commits (`type(scope): descrição`), validados pelo hook `commit-msg`. Escopos usuais: `api`, `web`, `db`, `deps`, `docs`, `ci`.
- PRs pelo comando `/open-pr` (auditoria de dependências + gates de [QA.md](QA.md)).

## Fluxo de features com agentes de código

1. `create-spec` → spec em `.specs/NNN-<nome>.md`.
2. `refine-spec` / `feature-concept` → lacunas resolvidas.
3. `implement-me` → plano em `.plans/<spec>-plan.md`, aprovação, implementação e QA.
4. `/open-pr` → PR.
