# [007] Aprovação de plano antes de executar

| Campo     | Valor                                   |
| --------- | --------------------------------------- |
| Status    | `approved`                              |
| Criada em | 2026-12-16                              |
| Apps      | `api, web`                              |
| Plano     | `.plans/007-agent-run-approval-plan.md` |

## Objetivo

Permitir que **quem cria agentes** marque um agente como **"Exige aprovação"**. Com a opção ligada, o agente **não executa nada** (nenhuma tool) antes de um humano revisar e aprovar o plano dele, como no modo plano: primeiro o agente propõe o que vai fazer, depois **quem usa agentes** aprova, pede ajustes ou cancela.

Resolve o risco de agentes com tools de efeito colateral (`shell`, `cursor`) agirem sem revisão, sobretudo em execuções automáticas (cron, trigger Agent), e dá a **quem mantém a solução** um registro auditável de quem aprovou o quê.

## Contexto

- **Loop do agente** (`apps/api/src/shared/agent-loop/`): máquina de estados `idle → perceiving → reasoning → acting → observing → …` com pausa `waiting_user` para perguntas (`ask_user`), checkpoint (`LoopCheckpoint`) e retomada (`LoopResume`). A aprovação reaproveita esse mecanismo de pausa/checkpoint.
- **Run**: status `queued → running → waiting_input → …`; `ACTIVE_RUN_STATUSES` inclui `waiting_input` (o cron pula disparo com Run ativa; a varredura nunca encerra `waiting_input`). Respostas chegam por `POST /runs/:id/answers` e a Run volta para a fila (`RunsService.answer`).
- **Ferramentas**: catálogo em `shared/mastra/tools/tool-catalog.ts` (`cursor`, `shell`, `google_search`, `knowledge_search`), gravado em `agent_versions.tools`. Na web, seção **"Ferramentas"** do `agent-form.tsx` (switches; "Mudar as ferramentas cria uma nova versão") e item "Ferramentas" no rail do `agent-detail-page.tsx`.
- **Tools do loop** (`memory_save`, `note_set`, etc., spec 004) não pertencem ao catálogo, mas também são ações.
- **Modo de execução**: `loop` ou `single_shot` (sem tools).
- Não existe endpoint para cancelar uma Run.

## Escopo

### Dentro

- Campo booleano `requiresApproval` na **versão** do agente (mudar cria nova versão), com toggle na seção **Ferramentas** do formulário.
- Fase de **planejamento** no loop: com aprovação ligada, a primeira decisão do agente é propor um plano; nenhuma tool (do catálogo ou do loop) roda antes da aprovação.
- Novo status de Run `waiting_approval` e nova decisão/estado no loop.
- Endpoint de decisão: aprovar, pedir ajustes (com comentário) ou cancelar.
- Painel de revisão do plano na página da Run (`/runs/:id`) e no diálogo da Run.
- Mesmo comportamento para Runs manuais, de cron e de trigger Agent.
- Histórico das rodadas de revisão (plano, decisão, comentário, data) gravado e exibido.

### Fora

- Aprovação **por chamada de tool** (cada ação). Depois do plano aprovado, o agente executa livremente com as tools da versão.
- Garantir que o agente siga o plano à risca (não há verificação plano × ações executadas).
- Prazo/expiração de aprovação pendente.
- Autenticação/autorização de quem aprova (não existe login; o registro é "aprovado pela interface").
- Notificações (e-mail, Slack) de aprovação pendente.
- Cancelar Runs em outros status (`queued`, `running`, `waiting_input`).
- Aprovação no modo `single_shot` (ver RF10).

## Requisitos funcionais

- **RF1** — `agent_versions` ganha `requires_approval boolean NOT NULL DEFAULT false`. `POST /agents` e `PATCH /agents/:id` aceitam `requiresApproval` (booleano opcional, padrão `false`); mudar o valor cria uma nova versão, como `tools`. `GET /agents/:id`, `GET /agents/:id/versions[/:number]` devolvem o campo.
- **RF2** — Na seção **Ferramentas** do formulário de agente, um switch **"Exige aprovação"** antes da lista de tools, com a descrição: "O agente propõe um plano e não executa nenhuma ferramenta até alguém aprovar." O rail do detalhe do agente e a página da versão mostram "Exige aprovação" quando ligado.
- **RF3** — Com `requiresApproval = true` e modo `loop`, na primeira volta a percepção informa que o agente está em **fase de planejamento**: nenhuma tool é oferecida (`tools` vazio, sem tools de memória/notas) e a única decisão aceita, além de `ask_user`, é `propose_plan`. `ask_user` continua permitido durante o planejamento (perguntar não é executar). `final_answer` no planejamento é tratado como `propose_plan` (o texto vira o plano), para que nenhuma Run com aprovação termine sem revisão.
- **RF4** — A decisão `propose_plan` traz `summary` (texto curto, até 500 caracteres) e `steps` (1 a 10 passos; cada passo com `description` até 300 caracteres e `tools` opcional com ids do catálogo da versão). Ids de tool que a versão não tem são descartados do plano com aviso no passo `perception` seguinte.
- **RF5** — Ao propor o plano, o loop transita `reasoning --plan_proposed--> waiting_approval`, grava o checkpoint e a Run vai para o status **`waiting_approval`**. O plano é gravado como uma rodada de revisão (tabela `run_approvals`: `run_id`, `round`, `summary`, `steps jsonb`, `decision`, `feedback`, `decided_at`, `created_at`).
- **RF6** — `POST /runs/:id/approval` com corpo `{ decision: 'approve' | 'revise' | 'cancel', feedback?: string }`:
  - `approve`: grava a decisão, Run volta para `queued`, o loop retoma (`waiting_approval --approved--> perceiving`) com o plano aprovado na percepção (bloco delimitado "Plano aprovado") e as tools liberadas até o fim da Run.
  - `revise`: `feedback` obrigatório (1 a 2000 caracteres após `trim`); Run volta para `queued`, o loop retoma (`--revision_requested--> perceiving`) ainda em fase de planejamento, com o plano anterior e o comentário na percepção; o agente propõe um novo plano (nova rodada).
  - `cancel`: `feedback` opcional; Run termina `cancelled` com `error` = "Cancelada na revisão do plano." e o loop em `stopped`. Não dispara o trigger Agent.
  - `409` se a Run não está `waiting_approval` (inclusive decisão duplicada/concorrente: a transição é condicional ao status, como em `answer`). `404` se a Run não existe. `400` com `issues` para corpo inválido.
- **RF7** — Limite de rodadas de revisão por Run: `AGENT_LOOP_MAX_PLAN_ROUNDS` (padrão `3`). Ao exceder com `revise`, a API responde `422` com "Limite de revisões atingido: aprove ou cancele." (a Run continua `waiting_approval`).
- **RF8** — `waiting_approval` entra em `ACTIVE_RUN_STATUSES`: o cron pula disparos enquanto houver Run do agente aguardando aprovação (`reason: active_run`), e a varredura (`RunSweeper`) nunca encerra uma Run `waiting_approval`. Runs de cron e de trigger Agent pausam do mesmo jeito que as manuais.
- **RF9** — Na web, Run `waiting_approval`: badge "Aguardando aprovação"; painel **"Revisar plano"** na página da Run e no diálogo com o resumo, os passos (com as tools previstas), as rodadas anteriores (plano + comentário) e três ações: **Aprovar e executar**, **Pedir ajustes** (abre campo de comentário obrigatório) e **Cancelar execução** (com confirmação). O polling de 2 s continua enquanto o status é ativo; depois de decidir, o painel some e a Run segue o andamento normal. A lista de execuções e a tabela mostram o novo status.
- **RF10** — No modo `single_shot` a aprovação não se aplica (não há tools); com o switch ligado e modo `single_shot`, o formulário mostra o aviso "No modo single shot não há plano a aprovar: a opção volta a valer no modo loop." (mesmo padrão do aviso das tools). O valor fica salvo na versão.
- **RF11** — A Run continua registrando a versão usada: a política de aprovação é a da versão em que a Run foi criada, mesmo que o agente seja editado durante a pausa.
- **RF12** — Passos e transições: o plano proposto vira um `RunStep` do tipo `model` (texto do plano) e as decisões viram transições com `reason` legível ("Plano aprovado", "Ajustes pedidos: …", "Cancelada na revisão"). `GET /runs/:id` devolve `approvals: [{ round, summary, steps, decision, feedback, decidedAt, createdAt }]`.

## Requisitos não-funcionais

- **RNF1 (segurança)** — A garantia de "nada executa" fica no loop, não no prompt: na fase de planejamento o `ToolBox` não é chamado mesmo que o modelo devolva `use_tool`: a decisão é recusada, vira um aviso na percepção da volta seguinte ("Fase de planejamento: proponha um plano, não use ferramentas") e conta como volta; se as voltas acabarem sem plano, a Run termina `failed` com "O agente não propôs um plano." Teste unitário cobre o modelo "desobediente".
- **RNF2 (auditoria)** — Cada decisão é logada (`msg: 'run.approval'`, `runId`, `agentId`, `round`, `decision`) sem o texto do feedback nem do plano (podem ter dados sensíveis).
- **RNF3 (consistência)** — Decidir é transação única: grava a rodada e muda o status condicionalmente (`WHERE status = 'waiting_approval'`); duas decisões simultâneas → uma vence, a outra recebe `409`.
- **RNF4 (acessibilidade)** — Painel de revisão navegável por teclado, ações com rótulos claros, diálogo de confirmação do cancelamento com foco gerenciado; sem violações no axe.
- **RNF5 (compatibilidade)** — Runs e checkpoints antigos continuam funcionando: checkpoint sem campo de fase = fase de execução; versões existentes ficam com `requires_approval = false`.
- **RNF6 (custo)** — Os tokens do planejamento e das revisões somam no uso e no custo da Run.

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API (`apps/api`)      | `agent-loop`: decisão `propose_plan`, estado `waiting_approval`, eventos `plan_proposed`/`approved`/`revision_requested`/`cancelled`, fase `planning` no checkpoint, `LoopStopReason` `needs_approval`, `LoopResume` com decisão; percepção (`perception-prompt.ts`) com blocos de planejamento e plano aprovado; `AgentLoopConfig.maxPlanRounds`. `mastra`: schema de saída do `Reasoner` com `propose_plan`. `agents`: `requiresApproval` em DTOs, regras de nova versão, presenter. `runs`: status `waiting_approval`, `RunsService.decideApproval`, `RunsRepository` (rodadas + transição condicional), `RunExecutor` (pausa/retomada), `POST /runs/:id/approval` + DTO Zod + filter (`RunNotWaitingApprovalError` → 409, `RunPlanRoundsExceededError` → 422). |
| Web (`apps/web`)      | `agent-form.tsx` (switch na seção Ferramentas + aviso single shot), `form-values.ts`, `schemas.ts`, `types.ts`; rail do `agent-detail-page.tsx` e `agent-version-page.tsx`; `features/runs`: `types.ts` (status e `approvals`), `api.ts`/`hooks.ts` (`useDecideApproval`), novo `run-approval.tsx`, `run-status-badge.tsx`, `run-page.tsx`, `run-dialog.tsx`; `mock-api.ts`, fixtures e handlers MSW.                                                                                                                                                                                                                                                                                                                                                              |
| Banco                 | `agent_versions.requires_approval boolean not null default false`; enum `run_status` + `waiting_approval`; enum `loop_state` + `waiting_approval`; enum `loop_transition_event` + `plan_proposed`, `approved`, `revision_requested`, `cancelled`; nova tabela `run_approvals` (PK uuid, FK `run_id` cascade, único `(run_id, round)`, check de `decision` em `approve`/`revise`/`cancel` ou nulo). Migration `0012_run_approval.sql`.                                                                                                                                                                                                                                                                                                                              |
| Integrações           | Nenhuma nova. Saída estruturada do modelo ganha a variante `propose_plan`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Variáveis de ambiente | `AGENT_LOOP_MAX_PLAN_ROUNDS` (padrão `3`), em `.env.example` e na tabela de `ARCHITECTURE.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Docs                  | `BUSINESS.md` (glossário: Aprovação `RunApproval`; status; regra de negócio), `ARCHITECTURE.md` (rota, tabela, enum, env).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## Critérios de aceite

- [ ] **CA1** — Dado um agente com "Exige aprovação" desligado, quando executo, então a Run se comporta exatamente como hoje (sem fase de planejamento).
- [ ] **CA2** — Dado que ligo "Exige aprovação" na seção Ferramentas e salvo, então uma nova versão é criada com `requiresApproval = true` e o rail mostra "Exige aprovação".
- [ ] **CA3** — Dado um agente com aprovação ligada e tool `shell`, quando executo, então a Run fica `waiting_approval` com um plano e **nenhum** `tool_call` foi registrado.
- [ ] **CA4** — Dado um Reasoner falso que devolve `use_tool` na fase de planejamento, então o `ToolBox.execute` nunca é chamado antes da aprovação.
- [ ] **CA5** — Dado uma Run `waiting_approval`, quando clico **Aprovar e executar**, então ela volta para `queued`, executa as tools e termina `succeeded`, com a rodada gravada como `approve`.
- [ ] **CA6** — Dado uma Run `waiting_approval`, quando peço ajustes com comentário, então o agente propõe um novo plano (rodada 2) e a percepção da nova volta contém o comentário; sem comentário, a API responde `400`.
- [ ] **CA7** — Dado que já houve `AGENT_LOOP_MAX_PLAN_ROUNDS` revisões, quando peço mais ajustes, então recebo `422` e a Run continua aguardando.
- [ ] **CA8** — Dado uma Run `waiting_approval`, quando cancelo e confirmo, então ela fica `cancelled`, não executa tools e não dispara o trigger Agent.
- [ ] **CA9** — Dado duas decisões simultâneas na mesma Run, então uma responde `200` e a outra `409`.
- [ ] **CA10** — Dado um agente com cron e aprovação ligados e uma Run aguardando aprovação, quando o cron dispara, então o disparo é pulado com `active_run`; a varredura não encerra a Run.
- [ ] **CA11** — Dado o modo `single_shot` com a opção ligada, então o formulário mostra o aviso e a Run executa sem pausa.
- [ ] **CA12** — Dado que edito o agente (nova versão sem aprovação) enquanto uma Run aguarda, então a Run continua exigindo aprovação (versão original).
- [ ] **CA13** — O agente pode usar `ask_user` durante o planejamento; após responder, a Run volta à fase de planejamento.
- [ ] Gates de `.docs/QA.md` passam (lint, typecheck, unitários, e2e da API e da web com axe).

## Riscos e trade-offs

- **Plano não é contrato**: após aprovado, o agente pode usar tools fora do plano. Aceito nesta spec; aprovação por tool fica para uma spec futura (o desenho de checkpoint permite).
- **Runs paradas indefinidamente**: sem prazo, Runs de cron aguardando aprovação bloqueiam novos disparos. Mitigado pela visibilidade do status na lista; prazo fica como evolução.
- **Custo extra**: a fase de planejamento e as revisões gastam chamadas ao modelo a mais.
- **Modelo desobediente**: a garantia está no loop (RNF1), não no prompt; o custo é uma volta perdida quando o modelo tenta agir no planejamento.
- **Migrations de enum**: `ALTER TYPE ... ADD VALUE` não pode rodar dentro da mesma transação que usa o valor; revisar o SQL gerado pelo drizzle-kit.
- **Sem autenticação**: não há como saber _quem_ aprovou; o registro guarda só a decisão e a data.

## Dependências

- Specs: 001 (CRUD/versões), 002 (Runs, executor, cron, varredura), 004 (tools do loop e checkpoint com notas).
- Bibliotecas: nenhuma nova (Mastra, Drizzle, Zod, shadcn/ui já em uso).
