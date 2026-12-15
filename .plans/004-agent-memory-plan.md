# Plano — [004] Memória dos agentes

| Campo  | Valor                                                                                               |
| ------ | --------------------------------------------------------------------------------------------------- |
| Spec   | `.specs/004-agent-memory.md` (D1–D7, RF1–RF21, CA1–CA16)                                            |
| Status | implementado (sem commit)                                                                           |
| Data   | 2026-12-15                                                                                          |
| Apps   | `api`, `web`, banco, `.docs/`                                                                       |
| Branch | `feat/004-agent-memory` (a partir de `feat/002-agent-runs`, que tem o loop; a `main` ainda não tem) |

## Decisões da implementação (feature-concept)

Decisões que a spec deixou em aberto ou que ajustam o "Impacto técnico" dela.

| #   | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | **As tools de memória/notas ficam em `shared/agent-loop/memory-tools.ts`** (não em `shared/mastra/tools/`, como a spec sugeria). Motivo: `note_set` precisa alterar o estado do loop (`RunState.notes`), e o loop não conhece a Mastra nem o Nest. O loop **compõe** o `ToolBox` recebido com o `MemoryToolBox` (que usa JSON Schema escrito à mão + validação Zod). O `AgentToolBox` e o catálogo `AGENT_TOOL_IDS` não mudam.                                                        |
| I2  | **Porta `AgentMemory`** (em `agent-loop.types.ts`): `{ items, total, save, search, forget }`. O loop só vê essa interface; quem a implementa é o `RunExecutor`, ligado a `agentId/runId/versionId` por closure (D6), sobre o `MemoryService`. Os testes do loop usam uma porta em memória.                                                                                                                                                                                            |
| I3  | **Quem fala com quem:** novo `MemoryModule` (domínio) exporta `MemoryService`; `RunsModule` o importa. `RunExecutor` carrega as recentes (`recent`) e monta a porta; `RunsService.get` pede `memoriesSaved` por Run ao `MemoryService` (sem join de `agent_memories` no `runs.repository`). A API HTTP de memória é uma interface própria (`modules/memory/interfaces/http/internal/`).                                                                                               |
| I4  | **`memory_enabled` chega ao executor por join no `RunsRepository.start`** (que já junta `agents` e `agent_versions`; passa a juntar `agent_configs`). É uma leitura cruzada a mais, de uma coluna, documentada em `ARCHITECTURE.md` junto da existente. O módulo `agents` continua dono da escrita (`memory: { enabled }` no draft/regras/DTO/presenter).                                                                                                                             |
| I5  | **Notas ao vivo:** `LoopProgress` e `AgentRunProgress` ganham `notes`. Como `note_set` roda em `Agir` e a transição `acted` dispara `onProgress` logo depois, as notas chegam ao banco sem timer extra (`updateLoop` grava `runs.notes`). No fim, `finish` grava as notas do `LoopResult` (também em falha, via `partial`).                                                                                                                                                           |
| I6  | **Checkpoint:** `LoopCheckpoint` ganha `notes?: Record<string,string>`; `version` continua `1` (campo opcional). `toCheckpoint` aceita sem `notes`. Na retomada, o executor recarrega as memórias recentes (podem ter mudado durante a pausa) e o loop restaura as notas do checkpoint.                                                                                                                                                                                               |
| I7  | **Banco:** `content_key` e `search` são **colunas geradas** (`lower(btrim(content))` e `to_tsvector('portuguese', content)`), então não há como divergirem do conteúdo. `save` usa `INSERT … ON CONFLICT (agent_id, content_key) DO UPDATE SET updated_at = now() RETURNING id, (xmax = 0) AS inserted` para devolver `duplicate`. O limite de 200 é checado por `count(*)` antes (corrida tolerada, como na spec). `source_run_id`/`source_version_id` ficam do primeiro que gravou. |
| I8  | **Mascaramento (RNF2):** `maskSecrets` (hoje em `shared/mastra/agent-runner.ts`) é movido para `shared/` neutro? **Não:** evita-se refatoração; o `MemoryService` importa `maskSecrets` de `shared/mastra/agent-runner.js` (já é o que o `runs` faz). Aplicado ao conteúdo de memórias e valores de notas antes de gravar/devolver.                                                                                                                                                   |
| I9  | **Formato das memórias na percepção:** `- [a1b2c3d4] conteúdo` (8 primeiros caracteres do uuid). `memory_forget` aceita o uuid completo **ou** o prefixo de 8 caracteres, resolvido só entre as memórias do agente (prefixo ambíguo → `ok: false`). A busca devolve o id completo. Assim o modelo não precisa copiar 36 caracteres.                                                                                                                                                   |
| I10 | **Delimitação anti-injeção:** o bloco vai entre `<memoria_longo_prazo>` e `</memoria_longo_prazo>` (idem `<notas_da_execucao>`), com o aviso de que é dado, não instrução. Antes de montar, as ocorrências literais dessas tags no conteúdo são neutralizadas (`<` → `‹`), para o conteúdo não fechar o bloco.                                                                                                                                                                        |
| I11 | **Paginação** de `GET /agents/:id/memories` igual à de `GET /agents/:id/runs` (`limit`/`offset`, `{ items, total, limit, offset }`), com o mesmo schema de query.                                                                                                                                                                                                                                                                                                                     |
| I12 | **Padrões adotados nas pendências da spec:** `memory_enabled = true` também nos agentes existentes; limites 20 itens / 4.000 caracteres / 200 por agente / 20 notas / 8.000 caracteres; `memoriesSaved` direto em `GET /runs/:id`.                                                                                                                                                                                                                                                    |
| I14 | **Sem Zod no loop.** O teste "arquitetura do loop" proíbe Zod em `shared/agent-loop`; as tools de memória validam a entrada à mão e usam JSON Schemas escritos à mão (I1 previa Zod). `maskSecrets` foi para `shared/security/mask-secrets.ts` (reexportado por `agent-runner.ts`), para o loop e o módulo `memory` usarem sem depender da Mastra.                                                                                                                                    |
| I15 | **Foco no diálogo de esquecer:** o diálogo é controlado (sem `Trigger`), então devolve o foco ao botão que o abriu; se a memória foi esquecida, o foco vai para o título da aba.                                                                                                                                                                                                                                                                                                      |
| I16 | **E2E da web que já falhavam antes desta spec** (desde o modo single shot): `getByLabel('Instruções')` também casava com o rádio "Single shot" — passou a `{ exact: true }`. O teste de teclado do formulário agora espera o interruptor "Memória ligada" antes de "Permitir execução manual".                                                                                                                                                                                        |
| I13 | **Sem commit/PR** nesta etapa: o código fica na branch para revisão; commit só se você pedir (`/commit-and-push` ou `/open-pr`).                                                                                                                                                                                                                                                                                                                                                      |

## Ordem de implementação

Cada etapa termina com `check-types` e os testes da área verdes antes da próxima.

### Etapa 1 — Banco

1. Carregar a skill `supabase-postgres-best-practices`.
2. `schema.ts`: tabela `agent_memories` (`id`, `agent_id` FK cascade, `content`, `content_key` gerada, `search` tsvector gerada via `customType`, `source_run_id` FK set null, `source_version_id` FK set null, `created_at`, `updated_at`, check `char_length(content) between 1 and 1000`); índices `(agent_id, created_at desc, id desc)`, único `(agent_id, content_key)`, GIN em `search`, parciais nas FKs de origem. `runs.notes jsonb not null default '{}'`. `agent_configs.memory_enabled boolean not null default true`.
3. `bun run db:generate` → `migrations/0009_agent_memory.sql`; revisar o SQL (colunas geradas, GIN, defaults).

### Etapa 2 — Loop (`shared/agent-loop`)

1. `agent-loop.types.ts`: `MemoryItem`, porta `AgentMemory`, `notes` em `CurrentState`/`Perception`/`LoopCheckpoint`/`LoopProgress`/`LoopResult`, `memory` em `Perception` (`enabled`, `items`, `total`), constantes de limite de notas.
2. `memory-tools.ts`: `MemoryToolBox` (5 tools, schemas Zod + JSON Schema, normalização de chave, limites RF11, erros `ok: false`) e `composeToolBoxes`.
3. `agent-loop.ts`: `AgentLoopRun.memory?`; `RunState.notes` (restaurado do checkpoint, salvo em `pauseResult`, devolvido em `result`); composição do toolbox quando há memória; `notes` no `onProgress`.
4. `perception-prompt.ts`: seções `# Memória de longo prazo` e `# Notas da execução` (RF8, RF12, I9, I10), com orientação de quando salvar/esquecer.
5. Testes: `memory-tools.spec.ts`, ampliar `agent-loop.spec.ts` (notas entre voltas, checkpoint com/sem `notes`, memória desligada), `perception-prompt` (CA14, neutralização de tags, "N de M, use memory_search").

### Etapa 3 — Módulo `memory` (API)

1. `memory.config.ts` (`AGENT_MEMORY_RECENT_LIMIT/CHARS/MAX_ITEMS`, validadas no boot como `AGENT_LOOP_*`), `memory.rules.ts` (normalização, limites, corte por caracteres), `memory.errors.ts`.
2. `memory.repository.ts` (Drizzle): `save` (upsert), `search` (`websearch_to_tsquery('portuguese')` + `ts_rank`, desempate por recência), `recent`, `count`, `findByPrefix`, `delete`, `list` paginada com `source_version` (join com `agent_versions.number` e `runs`), `listByRun`.
3. `memory.service.ts`: casos de uso, `maskSecrets`, limite por agente, `forAgent(agentId, runId, versionId)` → porta `AgentMemory`.
4. `memory.module.ts` + `interfaces/http/internal/` (controller `GET/DELETE`, DTOs Zod, presenter, filter, módulo HTTP) e registro no `app.module.ts`/doc OpenAPI.
5. Testes: `memory.rules.spec.ts`, `memory.service.spec.ts`, `memory.architecture.spec.ts` (domínio sem `interfaces/`, swagger, `@mastra/*`), ampliar `agents.architecture.spec.ts`/`runs.architecture.spec.ts`.

### Etapa 4 — `agents` e `runs`

1. `agents`: `memory: { enabled }` em tipos, `agent.rules.ts` (draft/mescla do PATCH, **não** versiona), repository, DTO de request/response e presenter.
2. `runs`: `RunsRepository.start` junta `agent_configs` (`memoryEnabled`); `updateLoop`/`finish` gravam `notes`; `findById` devolve `notes`; `RunExecution.memoryEnabled`; `RunExecutor` carrega recentes (falha → segue sem memória + `warn`, RNF6), monta a porta, repassa `notes` no progresso; `RunsModule` importa `MemoryModule`; `RunsService.get` anexa `memoriesSaved`.
3. `shared/mastra`: `AgentRunRequest.memory?`; `AgentRunProgress/AgentRunLoop.notes`; `LoopAgentRunner` repassa a porta ao loop, ignora memória em `single_shot`, `toCheckpoint` tolera ausência de `notes`.
4. DTOs/presenter de Run: `notes`, `memoriesSaved`.
5. Testes: ampliar `loop-agent-runner.spec.ts`, `run.rules`/executor (com runner e porta falsos), `agents.service.spec.ts` e `agent.rules.spec.ts` (PATCH `memory` não cria versão).

### Etapa 5 — E2E da API (Postgres)

`apps/api/test/agent-memory.e2e-spec.ts` (e ajustes em `runs`/`agents`/`internal-docs`): CA1–CA7, CA10, CA12, CA13, CA16 com `AGENT_RUNNER`/`Reasoner` falsos que chamam as tools; isolamento entre agentes (RNF1) com `memory_forget` de id alheio; busca full-text em português; deduplicação concorrente.

### Etapa 6 — Web (`apps/web`)

Carregar `frontend-design`, `web-design-guidelines`, `shadcn` e `vercel-react-best-practices`; seguir `.docs/DESIGN_SYSTEM.md`.

1. `features/memory/`: `types.ts`, `api.ts`, `hooks.ts` (chaves `['agents','memories',id]`; `useDeleteMemory` com invalidação), `memory-tab.tsx` (lista, carregando/vazio/erro, origem com link para a Run), `forget-memory-dialog.tsx` (confirmação com foco e teclado).
2. `agent-detail-page.tsx`: aba "Memória" (rota filha, lazy); `agent-form.tsx` + `form-values.ts` + `schemas.ts` + `types.ts`: interruptor "Memória ligada" (entra no diff do PATCH).
3. `features/runs/`: `types.ts` (`notes`, `memoriesSaved`), `run-notes.tsx` (chave/valor, `aria-live` discreto) e bloco "Memórias gravadas nesta execução" em `run-page.tsx`; polling já existente atualiza.
4. Fixtures e `mock-api.ts` (GET/DELETE de memórias, `notes` na Run), testes de componente (aba, esquecer, estados, notas) e E2E Playwright + axe da aba.

### Etapa 7 — Documentação e fechamento

1. `.docs/BUSINESS.md` (glossário: `Memória`/`AgentMemory`, `Nota`; regras: escopo por agente, notas descartadas ao fim), `.docs/ARCHITECTURE.md` (módulo, tabelas, endpoints, variáveis, leitura cruzada de `memory_enabled`), `.env.example` (`AGENT_MEMORY_*`).
2. Atualizar a spec: status `done`, caminho das tools (I1) e pendências resolvidas (I12).
3. Gates de `.docs/QA.md`, nesta ordem: `format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build`.
4. Revisar o diff contra os CA1–CA16 e o RNF1/RNF2 (nenhum log com conteúdo de memória).

## Mapa de critérios de aceite → testes

| CA       | Onde é coberto                                                   |
| -------- | ---------------------------------------------------------------- |
| CA1, CA2 | e2e `agent-memory` (duas Runs, versão 2 no meio)                 |
| CA3      | e2e (isolamento) + `memory.service.spec`                         |
| CA4, CA5 | `memory.service.spec` + e2e (upsert, limite)                     |
| CA6      | `perception-prompt.spec` + e2e (busca acha item omitido)         |
| CA7      | `memory.service.spec` + checagem de logs no e2e                  |
| CA8–CA11 | `agent-loop.spec`, `memory-tools.spec`, `loop-agent-runner.spec` |
| CA12, 13 | e2e `agent-memory`                                               |
| CA14     | `perception-prompt.spec`                                         |
| CA15     | testes de componente + Playwright/axe                            |
| CA16     | `agent.rules.spec` + e2e `agents`                                |

## Riscos da implementação

- **Colunas geradas no Drizzle:** `generatedAlwaysAs` com `tsvector` exige `customType`; se o `drizzle-kit` gerar o SQL incorreto, ajustar a migration à mão (e manter o schema fiel).
- **`composeToolBoxes` e o `repeated`/`lastActionKey`:** `note_set` repetido igual conta como ação repetida e pode forçar a resposta; aceito (é o comportamento desejado contra laços), coberto em teste.
- **Tamanho do prompt:** os limites valem por volta; se o teste real mostrar custo alto, ajustar `AGENT_MEMORY_*` (configuráveis).
- **Teste real com LLM:** não será feito (testes não chamam provedores). Um smoke manual com chave real fica a seu critério.
