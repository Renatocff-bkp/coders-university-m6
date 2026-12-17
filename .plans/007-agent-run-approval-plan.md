# Plano — 007 Aprovação de plano antes de executar

Spec: [`.specs/007-agent-run-approval.md`](../.specs/007-agent-run-approval.md)

## Decisões do refinamento (não previstas na spec)

| #   | Decisão                                                                                                                                                                                                                                                                                                                                                                 | Por quê                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| D1  | A fase fica no **checkpoint** (`phase: 'planning' \| 'executing'`, ausente = `executing`) e o motivo da pausa também (`awaiting: 'answers' \| 'approval'`, ausente = `answers`).                                                                                                                                                                                        | O checkpoint já é o contrato de retomada; checkpoints antigos seguem válidos (RNF5) sem migração de dados.  |
| D2  | **Orçamento de voltas por fase**: o planejamento (cada rodada) e a execução têm cada um `AGENT_LOOP_MAX_ITERATIONS` voltas, contadas a partir de `phaseStartIteration` (no checkpoint). A numeração das voltas continua global.                                                                                                                                         | Sem isso, planejar e revisar consumiria as voltas da execução e uma Run aprovada poderia parar logo depois. |
| D3  | `pause` de `AgentRunResult`/`LoopResult`/`RunOutcome` ganha `plan?: ProposedPlan`; numa pausa de aprovação `questions` vem vazio.                                                                                                                                                                                                                                       | Menor mudança nos contratos e nos testes existentes que leem `pause.questions`.                             |
| D4  | Na fase de planejamento, `use_tool` é recusado **pelo loop** (o `ToolBox` nunca é chamado), vira uma observação de erro "Fase de planejamento: proponha um plano, não use ferramentas" e conta como volta. Na última volta do planejamento, `use_tool` encerra a Run com `stopReason: 'no_plan'`, que o executor grava como `failed` ("O agente não propôs um plano."). | RNF1: a garantia é do loop.                                                                                 |
| D5  | `final_answer` no planejamento vira `propose_plan` (resumo = `answer`, um passo com o `thought`).                                                                                                                                                                                                                                                                       | RF3: nenhuma Run com aprovação termina sem revisão.                                                         |
| D6  | `AGENT_LOOP_MAX_PLAN_ROUNDS` entra no `RunsConfig` (é o `RunsService` quem valida a decisão), lido do ambiente com o mesmo validador.                                                                                                                                                                                                                                   | O loop não precisa do limite: depois dele só `approve`/`cancel` são aceitos.                                |
| D7  | `cancel` não passa pelo executor: uma transação grava a decisão, muda a Run `waiting_approval → cancelled` (condicional), põe o loop em `stopped`, grava `finished_at` e a transição `waiting_approval --cancelled--> stopped`.                                                                                                                                         | A Run está parada, não há loop em memória para avisar.                                                      |
| D8  | O schema de saída do modelo ganha `action: 'propose_plan'` e o campo anulável `plan: { summary, steps: [{ description, tools }] }` (formato plano, compatível com modo estrito).                                                                                                                                                                                        | Mesmo padrão de `questions`.                                                                                |
| D9  | `run_approvals.steps` é `jsonb` com `[{ description, tools[] }]`; `decision` é `text` com `check` (não enum) para não precisar de outro `ALTER TYPE`.                                                                                                                                                                                                                   | Simplicidade da migration.                                                                                  |
| D10 | Na web, o switch fica no topo da seção Ferramentas; o painel `RunApproval` segue o padrão visual do `RunQuestions` (mesma região da página da Run). Badge `waiting_approval` usa `outline`, como `waiting_input`, com rótulo "Aguardando aprovação".                                                                                                                    | Consistência com o design system.                                                                           |

## Etapas

### 1. Banco e domínio de agentes

- `schema.ts`: `agent_versions.requires_approval`; `run_status` + `waiting_approval`; `loop_state` + `waiting_approval`; `loop_transition_event` + `plan_proposed`, `approved`, `revision_requested`, `cancelled`; tabela `run_approvals` (`id`, `run_id` FK cascade, `round`, `summary`, `steps jsonb`, `decision text null` com check, `feedback text null`, `decided_at`, `created_at`; único `(run_id, round)`).
- `bun run db:generate` → `migrations/0012_*.sql`; revisar `ALTER TYPE ... ADD VALUE`.
- `agents`: `requiresApproval` em `agent.types.ts`, `agent.rules.ts` (padrão `false`, merge do PATCH, entra em "muda a versão"), `agents.repository.ts`, DTOs de request/response e presenter. Testes de regras + e2e de criar/editar.

### 2. Loop do agente (`shared/agent-loop`)

- Tipos: `ProposedPlan`, decisão `propose_plan`, `Perception.planning` (`{ round, previous?: { plan, feedback } } | null`) e `Perception.approvedPlan`, `LoopStopReason` + `needs_approval` e `no_plan`, checkpoint com `phase`, `awaiting`, `phaseStartIteration`, `planRounds`, `approvedPlan`; `LoopResume` com `approval?: { decision: 'approve' \| 'revise'; feedback: string \| null }`.
- Máquina de estados: `waiting_approval`; `reasoning --plan_proposed--> waiting_approval`; `waiting_approval --approved|revision_requested--> perceiving`; `waiting_approval --cancelled--> stopped`.
- `AgentLoop.run({ requiresApproval })`: começa em planejamento quando ligado; sem tools na percepção; trata `use_tool` (D4), `final_answer` (D5), `ask_user` (continua no planejamento), `propose_plan` (pausa). Retomada aplica a decisão.
- `perception-prompt.ts`: seção de planejamento (como propor), bloco do plano anterior + comentário na revisão, bloco "Plano aprovado" na execução (como dados delimitados).
- Testes: modelo desobediente (CA4), proposta → pausa, revisão, aprovação → tools liberadas, ask_user no planejamento (CA13), orçamento por fase, checkpoint antigo.

### 3. Mastra e Runs

- `mastra-reasoner.ts`: `propose_plan` + `plan` no schema e em `toDecision` (normaliza 1–10 passos, limites de texto, filtra tools da versão no loop).
- `loop-agent-runner.ts`: passa `requiresApproval` (ignorado no `single_shot`), retomada com `approval`, mapeia `plan`.
- `runs`: status `waiting_approval` em `RUN_STATUSES`/`ACTIVE_RUN_STATUSES`; `RunExecution.version.requiresApproval`; `RunsRepository.start` (resume com a decisão da última rodada quando `awaiting = approval`), `finish` (status `waiting_approval` + insere a rodada), `decideApproval` (approve/revise → `queued`; cancel → D7), `findById` com `approvals`; `RunExecutor` (log `waiting_approval`, `no_plan` → `failed`); `RunsService.decideApproval` (validações, 409/422, log `run.approval` sem textos); erros novos; `POST /runs/:id/approval` (DTO Zod, presenter, filter). `RUNS_CONFIG.maxPlanRounds`.
- Testes: unitários do service/executor; e2e: CA3, CA5–CA10, CA12.

### 4. Web

- `features/agents`: `types.ts`, `schemas.ts`, `form-values.ts`, switch "Exige aprovação" + aviso single shot no `agent-form.tsx`, rail do detalhe e página da versão.
- `features/runs`: `types.ts` (status, `approvals`), `api.ts`/`hooks.ts` (`useDecideApproval`), `run-approval.tsx` (resumo, passos com tools, rodadas anteriores, Aprovar e executar / Pedir ajustes / Cancelar com `AlertDialog`), `run-status-badge.tsx`, `run-page.tsx`, polling com o novo status ativo.
- Mocks: `src/test/mock-api.ts`, fixtures, `e2e/support/mock-api.ts`.
- Testes: componente (aprovar, revisar sem comentário, cancelar), fluxo E2E com axe.

### 5. Docs e QA

- `BUSINESS.md` (glossário `RunApproval`, status, regra de negócio), `ARCHITECTURE.md` (rota, tabela, enums, env), `DESIGN_SYSTEM.md` (badge e componente), `.env.example`.
- Gates: `format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build`.

## Desvios registrados na implementação

- Ferramentas desconhecidas citadas no plano são descartadas e mencionadas no passo de raciocínio (`reason`) daquela volta, não na percepção seguinte.
- Rota `POST /runs/:id/approval` responde `200` com a Run atualizada (inclusive no cancelamento).
