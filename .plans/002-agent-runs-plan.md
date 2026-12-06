# Plano — [002] Execução de agentes e versões

| Campo  | Valor                                    |
| ------ | ---------------------------------------- |
| Spec   | `.specs/002-agent-runs.md` (D1–D9)       |
| Status | implementado (aguardando PR)             |
| Data   | 2026-12-05                               |
| Apps   | `api`, `web`, banco, `.docs/`            |
| Branch | `feat/002-agent-runs` (a partir da main) |

## Decisões da implementação (feature-concept)

| #   | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | **`openai/gpt-5.6` sai da lista permitida**, e entram `openai/gpt-5.6-sol`, `openai/gpt-5.6-terra` e `openai/gpt-5.6-luna`. A página de preços da OpenAI não lista `gpt-5.6`, só as três variantes (a Mastra 1.87 conhece todas). Agentes salvos com `gpt-5.6` ficam com modelo fora da lista: a web já trata (RF12.1 da 003) e a execução recusa com `model_not_allowed`. A web (`models.ts`) ganha os nomes amigáveis "GPT-5.6 Sol/Terra/Luna". |
| I2  | **Smoke CA30 rodado por mim** no fim, com a chave que o usuário colocar no `.env` (nunca lida nem escrita por mim). Usa o modelo mais barato (`claude-haiku-5-5` ou `gpt-5.6-luna`, conforme a chave disponível). A chave inválida é simulada sobrescrevendo a variável só no processo do teste. Custo estimado < US$ 0,01.                                                                                                                       |
| I3  | **Tabela de preços** (USD por 1M tokens, consultada em 2026-12-05): ver abaixo.                                                                                                                                                                                                                                                                                                                                                                   |
| I4  | **Sem dependências novas.** A notificação "agente mudou" (criar, editar, arquivar) usa um `Subject` do RxJS (que a API já tem) exposto pelo `AgentsService` (`changes$`), não `@nestjs/event-emitter`. O agendamento usa `CronJob` do `cron@4.4.2` (D9).                                                                                                                                                                                          |
| I5  | **Timers fora dos testes**: `RunScheduler` e `RunSweeper` só ligam os timers em `onApplicationBootstrap` quando `NODE_ENV !== 'test'` (o Vitest define `test`). Os testes chamam `sync()`, `fire(agentId, scheduledFor)` e `sweep(now)` direto, com clock injetável (`Clock`). Os jobs são parados em `onApplicationShutdown`.                                                                                                                    |
| I6  | **API sobe sem banco** (comportamento atual da 001): falha do `sync`/`sweep` no boot é logada como `warn` e refeita no ciclo seguinte, sem derrubar o processo.                                                                                                                                                                                                                                                                                   |
| I7  | **Registro da Mastra por versão**: `AgentRegistry.resolve(version)` usa o `id` da versão como chave. Como a versão é imutável, a entrada nunca é invalidada; `evictAgent(agentId)` remove todas as versões do agente ao arquivar. `AgentsService.runtimeAgent(id)` passa a resolver a versão atual (continua recusando arquivado).                                                                                                                |
| I8  | **Erros do provedor**: o `MastraAgentRunner` classifica pela `statusCode` do erro do AI SDK que a Mastra repassa (401/403 → `auth`, 429 → `rate_limit`, 5xx ou erro de rede → `unavailable`, abort → `timeout`, resto → `unknown`) e lança `AgentRunError(category, detail)`. O executor grava só a mensagem segura da categoria (RNF3); o `detail`, com `sk-…` mascarado, vai para o log.                                                        |
| I9  | **Migration em um arquivo**: `bun run db:generate` gera o DDL, e eu edito o SQL para intercalar o passo de dados (criar `agent_versions` → inserir a v1 de cada agente → adicionar `current_version_id` nulo → preencher → `SET NOT NULL` → remover `instructions`/`model`). O Drizzle roda cada migration numa transação. O SQL de reversão manual fica registrado abaixo.                                                                       |
| I10 | **Entrega**: um único PR (`/open-pr`) com tudo; sem commits durante a implementação.                                                                                                                                                                                                                                                                                                                                                              |

### Preços (I3)

| Modelo                        | Entrada | Saída | Fonte                                                                           |
| ----------------------------- | ------- | ----- | ------------------------------------------------------------------------------- |
| `anthropic/claude-opus-5-5`   | 4,00    | 20,00 | skill `claude-api` (tabela de 2026-11-03)                                       |
| `anthropic/claude-sonnet-5-5` | 2,00    | 10,00 | idem                                                                            |
| `anthropic/claude-haiku-5-5`  | 0,10    | 0,50  | idem (prompts ≤ 100K; acima, 0,50/2,50 — ignorado, os agentes ficam bem abaixo) |
| `openai/gpt-5.6-sol`          | 5,00    | 30,00 | developers.openai.com/api/docs/pricing                                          |
| `openai/gpt-5.6-terra`        | 2,00    | 12,00 | idem                                                                            |
| `openai/gpt-5.6-luna`         | 0,20    | 1,20  | idem                                                                            |
| `openai/gpt-5.5`              | 5,00    | 30,00 | idem (≤ 272K tokens)                                                            |
| `openai/gpt-5.4-mini`         | 0,75    | 4,50  | idem                                                                            |

### Reversão manual da migration (I9)

```sql
ALTER TABLE agent_configs ADD COLUMN instructions text, ADD COLUMN model text;
UPDATE agent_configs c SET instructions = v.instructions, model = v.model
  FROM agent_versions v WHERE v.id = c.current_version_id;
ALTER TABLE agent_configs ALTER COLUMN instructions SET NOT NULL, ALTER COLUMN model SET NOT NULL;
DROP TABLE run_steps; DROP TABLE runs;
ALTER TABLE agent_configs DROP COLUMN current_version_id;
DROP TABLE agent_versions;
DROP TYPE run_step_type; DROP TYPE run_trigger; DROP TYPE run_status;
```

## Passos

1. **Branch e contexto** — `feat/002-agent-runs` da main; spec `approved`. ✓
2. **Banco** (skill `supabase-postgres-best-practices`) — schema Drizzle: `agent_versions`, `current_version_id`, enums, `runs`, `run_steps`, índices da spec; migration com passo de dados (I9); `db:migrate` local e conferência do CA5 com dados existentes. ✓
3. **Versões na API** — repository lê a versão atual (join) e versiona no `create`/`update` em transação, com lock do agente (`SELECT … FOR UPDATE`) e `number = max + 1`; `currentVersion`/`runnable` no domínio e no presenter; `GET /agents/:id/versions[/:number]`; `changes$`; models (I1, preços, `providerOf`); `ProviderKeys`. Testes unitários das regras + e2e de versões (CA1–CA5) e ajuste dos e2e da 001 (contrato aditivo). ✓
4. **Execução na API** — `shared/mastra`: `AgentRunner` (token + tipos), `MastraAgentRunner`, `AgentRunError`, registro por versão (I7). `modules/runs`: repository (transições condicionais), service (manual, listar, detalhar), `RunExecutor` (fila FIFO, `RUN_MAX_CONCURRENCY`, `RUN_TIMEOUT_MS`, custo, passos), `RunScheduler` (I4/I5/I6), `RunSweeper`, config das variáveis validada no boot, erros de domínio + filtro HTTP, controller interno e DTOs Zod. Teste de arquitetura cobrindo `runs`. Testes unitários (executor com runner falso, scheduler com clock, custo, sanitização) + e2e (CA6–CA20) com `AgentRunner` falso via `overrideProvider`. ✓
5. **Web: dados e execução** — `features/runs/` (tipos, api, hooks), extensões em `features/agents/` (`currentVersion`, `runnable`, versões), API simulada e fixtures com Runs e versões; botão Executar por motivo (RF23), `run-dialog` (RF24), página da Run com polling e `aria-live` (RF25). ✓
6. **Web: abas e versões** — abas por links no detalhe (RF22), aba Execuções (RF26), aba Versões e página da versão (RF27), toast com versão (RF28), versão no trilho (RF29); títulos e breadcrumbs; rotas `lazy`. Testes de componente. ✓
7. **E2E web, revisão e docs** — Playwright (CA21–CA28) + axe nas telas novas, nos dois temas; screenshots em `.qa/002-agent-runs/`; revisão com `web-design-guidelines` + `frontend-design`; `.docs/` (BUSINESS, ARCHITECTURE, DESIGN_SYSTEM, DEVELOPMENT), `.env.example`, nota na spec 001. ✓
8. **QA** ✓ — `format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build`; CA29 (API real, sem chave → `provider_key_missing`); CA30 (I2) com a chave do `.env`.

## Riscos e ressalvas

- Os passos 3 e 4 mexem no repository da 001: os e2e da 001 rodam a cada passo como regressão.
- O contrato do agente ganha campos (`currentVersion`, `runnable`): os testes da 001 e da 003 que comparam o corpo inteiro são atualizados, sem remover nada.
- Agentes salvos com `openai/gpt-5.6` (I1) passam a aparecer como "modelo fora da lista" até alguém editar.
- O CA30 depende de uma chave nova no `.env`. A chave colada no chat deve ser revogada antes.
- Desvios que surgirem são registrados aqui e na spec.

## Desvios durante a implementação

| #   | Desvio                                                                                                                                                                        | Motivo                                                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | **Duas migrations em vez de uma (I9)**: `0001_agent_versions_and_runs.sql` cria as tabelas e copia a v1; `0002_drop_config_instructions_model.sql` remove as colunas antigas. | O `drizzle-kit generate` pede confirmação interativa (TTY) para renomear/remover colunas; separar os passos evita a pergunta e deixa o passo de dados revisável. Cada arquivo roda em transação.                                                   |
| X2  | `runs.repository` lê `agents.name` e `agent_versions` por join (só leitura).                                                                                                  | Monta a `RunExecution` e o detalhe da Run numa consulta. A escrita em agentes continua só no `AgentsRepository`.                                                                                                                                   |
| X3  | O scheduler compara expressão + fuso do job, não `updatedAt`.                                                                                                                 | `updatedAt` muda ao editar nome ou instruções; comparar a agenda evita recriar o job sem necessidade.                                                                                                                                              |
| X4  | As respostas `422` de Run trazem um campo extra `reason` (o mesmo código do `runnable`).                                                                                      | A web atualiza o botão sem interpretar o texto. Aditivo ao contrato da spec.                                                                                                                                                                       |
| X5  | A interface HTTP de runs importa `InternalValidationPipe`, `AgentErrorsFilter`, `z` e schemas de DTO da interface de agentes.                                                 | Reuso dentro da mesma camada (interface interna); o domínio de runs continua sem importar interface, Zod ou Mastra (teste de arquitetura).                                                                                                         |
| X6  | `AgentsService` ganhou `listCronSchedules(agentId?)` e `runtimeBlocker(agent)`.                                                                                               | Runs consulta agendas e bloqueios pelo service, sem importar `agents.repository` nem `agent.rules`.                                                                                                                                                |
| X7  | Os e2e da API rodam em série (`fileParallelism: false`).                                                                                                                      | Os arquivos fazem `TRUNCATE` no mesmo banco e interferiam entre si.                                                                                                                                                                                |
| X8  | A API passou a carregar o `.env` da raiz (`src/load-env.ts`, primeiro import do `main.ts`).                                                                                   | Achado no CA30: o `nest start` roda em `apps/api` e nada lia o `.env`, então as chaves dos provedores (e do Observe) nunca chegavam ao processo; o banco só funcionava pela URL padrão. Sem dependência nova; os testes não passam pelo `main.ts`. |

## Critérios de aceite

CA1–CA30 da spec e os gates de `.docs/QA.md` em todos os workspaces.
