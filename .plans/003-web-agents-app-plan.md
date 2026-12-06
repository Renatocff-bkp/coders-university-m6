# Plano — [003] Aplicação web de agentes

| Campo  | Valor                            |
| ------ | -------------------------------- |
| Spec   | `.specs/003-web-agents-app.md`   |
| Status | implementado                     |
| Data   | 2026-12-05                       |
| Apps   | `web` (nova), monorepo, `.docs/` |
| Branch | `feat/003-web-agents-app` (main) |

## Decisões do refinamento (feature-concept)

| #   | Pergunta                          | Decisão                                                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Branch base                       | `feat/003-web-agents-app` criada a partir da `main` (o CRUD da 001 já está nela; o registro Mastra de `feat/001-mastra-registry` não é necessário à web).                                                                                                                                                                                            |
| D2  | Ambiente dos testes de componente | Vitest + **jsdom** + Testing Library + MSW (node). Setup com polyfills de `ResizeObserver`, `hasPointerCapture`/`releasePointerCapture`, `scrollIntoView` e `matchMedia`. Interações finas do Radix (Select, Combobox, menus) são cobertas no E2E Playwright.                                                                                        |
| D3  | Revisão visual (CA16) e CA1       | Spec Playwright separado (`e2e/screenshots.spec.ts`, fora do gate `test:e2e`, rodado por `bun run --filter=web screenshots`) gera as telas com as fixtures em `.qa/003-web-agents-app/` (gitignored), nos dois temas e em 375 / 768 / 1280px. CA1: você sobe `infra:up` + `db:migrate`, eu subo API + web e confiro a lista pelo proxy no navegador. |

## Decisões técnicas (minhas, registradas)

| #   | Tema             | Decisão                                                                                                                                                                                                                                                          |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | Contrato         | Conferido no código da API (`agent-request.dto.ts`, `agent-response.dto.ts`, `agent.rules.ts`): bate com a spec. `triggers.cron` é `strictObject`, então `{ enabled: false }` é aceito. `DELETE` → `204`.                                                        |
| T2  | Versões          | Exatas (`--exact`), a mais recente compatível com as da spec na hora da instalação; `zod@4.6.7` e `cron@4.4.2` iguais aos da API. TypeScript da web na mesma linha da API (`^6`). `bun audit` após instalar (skill `check-security-dependencys`).                |
| T3  | `Form` do shadcn | Se o CLI instalado marcar `form` como obsoleto em favor de `field`, uso `Field` + `Controller` do React Hook Form (registrado como desvio na spec).                                                                                                              |
| T4  | Proxy            | `vite.config.ts`: `/api` → `http://localhost:8080` com `rewrite` removendo `/api`; vale para `dev` e `preview`.                                                                                                                                                  |
| T5  | `turbo.json`     | Ler a doc do Turborepo instalado antes; adicionar `VITE_API_URL` em `env` do `build` e registrar `test:e2e` da web sem depender do Postgres (o `env: [DATABASE_URL]` atual continua só como hash).                                                               |
| T6  | Lint             | `apps/web/.oxlintrc.json` com plugins `react`, `react-hooks`, `jsx-a11y`, `typescript`; `oxlint --type-aware src/ e2e/`. Arquivos gerados pelo shadcn em `components/ui` entram no lint (corrijo achados em vez de ignorar a pasta).                             |
| T7  | Bundle           | `rollup-plugin-visualizer` não é necessário: script `scripts/check-bundle.mjs` na web lê o manifesto do Vite, soma o gzip do chunk de entrada + imports estáticos (≤ 250 KB, CA20) e falha se `luxon`/`cronstrue` estiverem nele (CA28); roda no fim do `build`. |
| T8  | Commits          | Sem commits durante a implementação; ao final você decide (`/commit-and-push` ou `/open-pr`).                                                                                                                                                                    |

## Passos

1. **Branch** — `git switch -c feat/003-web-agents-app main`.
2. **Scaffold** — `apps/web` (Vite + React 19 + TS estrito), Tailwind v4 (`@tailwindcss/vite`), alias `@/`, proxy (T4), `index.html` com script de tema anti-flash, `theme-color`, fontes `@fontsource-variable`. Scripts `dev`, `build`, `preview`, `lint`, `check-types`, `test`, `test:e2e`, `format`, `screenshots`. Raiz: `dev:web`; `turbo.json` (T5); `.env.example` com `VITE_API_URL`; `.gitignore` com `.qa/`, `test-results/`, `playwright-report/`.
3. **Design system** — skill `shadcn`: `components.json` e componentes da spec; `src/styles/globals.css` com os tokens (canvas, surface, ink, slate, line, cobalt, amber, success, danger) mapeados para os tokens do shadcn nos dois temas, raios 6/10px, escala tipográfica, `prefers-reduced-motion`. Conferir contraste AA dos pares.
4. **Base** — `src/lib/api-client.ts` (`ApiError { status, message, fieldErrors? }`), `src/lib/format.ts`, `src/lib/cron.ts` (import dinâmico de `cron`/`cronstrue`), `src/features/agents/{schemas,models,api,hooks}.ts`, `QueryClient` (RF24). Testes unitários.
5. **App shell** — `createBrowserRouter` (RF1/RF1.1), layout com `Sidebar`/`Breadcrumb`/seletor de tema/skip link, títulos de aba, `errorElement`, página não encontrada, `Toaster`.
6. **Lista** — `agents-table` (tabela ≥ 640px, `<ul>` empilhada abaixo), filtro por abas, paginação, normalização de URL com `replace`, estados de carregamento/vazio/erro. Testes de componente.
7. **Detalhe** — cabeçalho e ações (Executar desabilitado com tooltip), documento de instruções serifado, trilho com modelo/execução manual/agenda (`schedule-preview`), modelo desconhecido, 404, `archive-agent-dialog`. Testes de componente.
8. **Formulário** — `agent-form` (criar/editar, lazy), seções, contador, `Select` agrupado, atalhos e combobox de fuso, pré-visualização ao vivo, validação Zod, foco no primeiro erro, diff do `PATCH`, regras do RF17.1, mapeamento `400`/`409`, bloqueio de saída (RF18), arquivado sem formulário (RF19). Testes de componente.
9. **E2E** — fixtures compartilhadas (`src/test/fixtures/agents.ts`), handlers MSW (`src/test/msw/handlers.ts`), Playwright com `webServer` em `vite preview`, `page.route` reaproveitando as fixtures; CA2–CA15, CA18, CA19, CA21–CA26; `@axe-core/playwright` nas 4 telas e nos dois temas (CA17).
10. **Revisão visual** — screenshots (D3); revisão de cada tela com `web-design-guidelines` + `frontend-design`; corrigir os achados; registrar o relatório em `.qa/003-web-agents-app/review.md`.
11. **Docs** — `DESIGN_SYSTEM.md` (tokens, fontes, escala, raios, cobalto/âmbar, componentes instalados com caminho), `ARCHITECTURE.md` (web existe, proxy com remoção de `/api`, bibliotecas), `DEVELOPMENT.md` (`dev:web`, `bunx playwright install chromium`, screenshots), spec 003 (status/desvios).
12. **QA** — `format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build` em todos os workspaces; CA1 com o Docker do projeto.

## Riscos e ressalvas

- Escopo grande: os passos 6–8 são a maior parte do trabalho; reporto ao fim de cada um.
- `test:e2e` da raiz roda também o e2e da API, que exige o Postgres. Para os gates finais preciso do Docker no ar.
- Os navegadores do Playwright precisam estar instalados (`bunx playwright install chromium`) — baixa ~150 MB; peço confirmação antes.
- Desvios da spec que surgirem (ex.: T3) são registrados na própria spec e neste plano.

## Critérios de aceite

Os CA1–CA28 da spec e os gates de `.docs/QA.md` em todos os workspaces.

## Desvios e decisões durante a implementação

- **T3 confirmado**: o shadcn 4.24 não traz `Form`; o formulário usa `Field`/`FieldError` com `Controller` do react-hook-form.
- **Filtro de status**: links com `aria-current` em vez de `Tabs` (URL navegável, voltar/avançar funcionam).
- **`types.ts` + `schemas.ts`**: contrato sem Zod no bundle inicial; o schema Zod só no chunk lazy do formulário.
- **`cron/dist/time.js`**: importa só o `CronTime`, sem `child_process` no bundle.
- **Gate de bundle** (`scripts/check-bundle.mjs`, roda no `build`): bundle inicial ≤ 250 KB gzip e sem luxon/cronstrue. Resultado: 191 KB.
- **Modelo padrão** ao criar: `anthropic/claude-sonnet-5-5`.
- **"Executar"** com `aria-disabled` + tooltip + texto `sr-only`, para continuar focável e anunciado.
- **`--control-line`**: borda de campos com contraste ≥ 3:1 nos dois temas (o `line` da spec fica só em superfícies).
- **MSW 3**: a opção é `onUnhandledFrame` (antes `onUnhandledRequest`).
- **oxlint**: `jsx-a11y/prefer-tag-over-role` desligada (roles ARIA válidos do Radix); as demais regras de a11y são erro.
- Relatório da revisão visual: `.qa/003-web-agents-app/review.md`.
