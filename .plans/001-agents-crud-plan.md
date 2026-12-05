# Plano — [001] CRUD de agentes

| Campo  | Valor                                 |
| ------ | ------------------------------------- |
| Spec   | `.specs/001-agents-crud.md`           |
| Status | implementado (aprovado em 2026-12-05) |
| Data   | 2026-12-05                            |
| Apps   | `api`                                 |

## Decisões do refinamento (feature-concept)

| #   | Pergunta                                | Decisão                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Postgres para e2e/migration             | O usuário sobe o Docker. O projeto usa **apenas os próprios serviços** do `docker-compose.yml` (projeto `coders-university-m6`, container `coders-university-m6-postgres`, volume nomeado próprio). Nenhum container/volume já existente na máquina é reutilizado. Antes dos e2e confiro que o Postgres na 54322 é o container do projeto; se a porta estiver ocupada por outro serviço, paro e pergunto. |
| D2  | `AppController`/`AppService` de exemplo | **Remover** (controller, service, `app.controller.spec.ts` e `test/app.e2e-spec.ts`). `GET /` passa a responder `404`.                                                                                                                                                                                                                                                                                    |
| D3  | Node                                    | Usuário atualizou para Node 24.15.0 (atende `engines >= 24`).                                                                                                                                                                                                                                                                                                                                             |
| D4  | Versões                                 | Exatas, conferidas hoje: `@mastra/core@1.87.0`, `zod@4.6.7`, `cron@4.4.2`, `@nestjs/swagger@12.1.3`. Rodo `bun audit` após instalar (skill `check-security-dependencys`).                                                                                                                                                                                                                                 |
| D5  | Formato do `400` com `issues`           | Um `exceptionFactory` próprio no `StandardSchemaValidationPipe` (registrado só na interface interna, via provider do pipe nos parâmetros) gera `{ statusCode, error, message[], issues[{ path, message }] }`. O filter de erros de domínio usa o mesmo formatador para `AgentValidationError`.                                                                                                            |
| D6  | Swagger + Zod                           | Se o `@nestjs/swagger@12` não ler Standard Schema nativamente, uso `z.toJSONSchema()` nos decorators `@ApiBody`/`@ApiResponse`/`@ApiQuery` (sem lib extra), como prevê a spec. Os decorators de swagger ficam só em `interfaces/`.                                                                                                                                                                        |
| D7  | Cron                                    | `expression.trim()`, `split(/\s+/).length === 5` e `validateCronExpression(expr).valid` do pacote `cron`.                                                                                                                                                                                                                                                                                                 |
| D8  | Timezone                                | `Intl.supportedValuesOf('timeZone')` em um `Set` carregado uma vez + aceitar `UTC` explicitamente (não aparece na lista em todo runtime).                                                                                                                                                                                                                                                                 |
| D9  | Mapeamento do `23505`                   | O repository verifica `error.cause?.code ?? error.code === '23505'` e `constraint === 'agents_active_name_unique'` (o Drizzle 0.45 embrulha o erro do `pg` em `DrizzleQueryError`).                                                                                                                                                                                                                       |
| D10 | `TRUNCATE` nos e2e                      | `TRUNCATE agents CASCADE` antes de cada teste; os e2e rodam no banco local do compose (o mesmo `DATABASE_URL`).                                                                                                                                                                                                                                                                                           |

## Passos

1. **Dependências** — `bun add --exact @mastra/core@1.87.0 zod@4.6.7 cron@4.4.2 @nestjs/swagger@12.1.3` em `apps/api`; `bun audit`; registrar em `SECURITY.md` só se houver override.
2. **Limpeza do exemplo (D2)** — remover `app.controller.ts`, `app.service.ts`, `app.controller.spec.ts`, `test/app.e2e-spec.ts`; ajustar `app.module.ts`.
3. **Schema + migration** — enum `agent_status`, tabelas `agents` e `agent_configs` com índices/constraints nomeados (`agents_active_name_unique`, `agents_status_created_at_idx`, `agent_configs_agent_id_unique`, `agent_configs_cron_expression_required`), `$onUpdate` em `updated_at`. `bun run db:generate` e revisão do SQL.
4. **Mastra** — `src/shared/mastra/models.ts` (lista permitida), `agent.factory.ts` (`AgentFactory.build`), `mastra.module.ts`; teste unitário da factory sem rede.
5. **Domínio** — `agent.types.ts`, `agent.errors.ts`, `agent.rules.ts` (modelo, cron, timezone, mescla do PATCH), `agents.repository.ts` (Drizzle, transações, tradução do `23505`), `agents.service.ts`, `agents.module.ts`. Testes unitários de regras e service (repository mockado).
6. **Interface HTTP interna** — DTOs Zod `strict`, `agents.controller.ts`, `agent.presenter.ts`, `agent-errors.filter.ts`, pipe com `issues`, `agents-internal-http.module.ts`; teste unitário do filter.
7. **OpenAPI** — `main.ts` registra `SwaggerModule` em `/internal/docs` com `include: [AgentsInternalHttpModule]` quando `NODE_ENV !== 'production'` (função `setupInternalDocs(app)` reaproveitada pelos e2e).
8. **E2E** — `test/agents.e2e-spec.ts` cobrindo CA1–CA10, CA12–CA19, CA21 (CA12 via falha forçada na inserção de `agent_configs` com spy; CA19 com duas requisições em `Promise.all`).
9. **Docs** — `BUSINESS.md` (Mastra, `AgentConfig`, Trigger endpoint/cron, formas de execução, sem integrações externas, versões adiadas; resolve parcialmente "Em aberto" de provedores), `ARCHITECTURE.md` (stack de agentes, `src/shared/mastra/`, `modules/agents/` com `interfaces/http/{internal,public}`, tabelas), README da API (e2e exigem `infra:up` + `db:migrate`).
10. **QA** — `format:check`, `lint`, `check-types`, `test`, `test:e2e` (com Docker do projeto), `build`.

## Fora deste plano

Tudo que a spec lista em "Fora" (execução, agendamento, versões, auth, web).

## Registro de decisões durante a implementação

- **I1 — Swagger nativo**: o `@nestjs/swagger@12.1.3` converte Standard Schema (Zod 4 expõe `~standard.jsonSchema`). O fallback com `z.toJSONSchema()` (D6) não foi necessário; as respostas usam `@ApiResponse({ standardSchema })`.
- **I2 — Pipe**: `InternalValidationPipe` estende `StandardSchemaValidationPipe` e sobrescreve `transform` para prefixar o nome do parâmetro (`@Param('id')` → `path: "id"`), o que o `exceptionFactory` sozinho não permite. Aplicado com `@UsePipes` só no controller interno. O tipo da issue é derivado de `StandardSchemaValidationPipeOptions` para não adicionar `@standard-schema/spec`.
- **I3 — Chave desconhecida**: o Zod reporta `unrecognized_keys` no objeto pai; o formatador gera uma issue por chave no caminho da própria chave (`triggers.webhook`, mensagem "campo desconhecido").
- **I4 — Mensagens em pt-BR**: `z.config(z.locales.ptBR())` em `interfaces/http/internal/dto/zod.ts`. É configuração global do Zod no processo (afeta só textos de mensagens).
- **I5 — Body vazio no PATCH**: verificado no domínio (`isEmptyUpdate` → `AgentValidationError` com `path: ""`), para valer em qualquer interface.
- **I6 — Arquivar** também renova `agents.updated_at`; o `UPDATE` de arquivamento e o de edição filtram `status = 'active'`, e uma edição que perde a corrida para o arquivamento responde `409`.
- **I7 — Desempate na listagem**: `ORDER BY created_at DESC, id DESC`, para paginação estável quando dois agentes têm o mesmo `created_at`.
- **I8 — OpenAPI**: `setupInternalDocs()` fica em `src/internal-docs.ts` (chamado pelo `main.ts` e pelo e2e). JSON em `/internal/docs-json`.
- **I9 — CA12**: testado no e2e chamando o `AgentsRepository` com um rascunho que viola o `CHECK` de `agent_configs` depois do insert em `agents`; a transação desfaz tudo.
- **I10 — CA20**: `agents.architecture.spec.ts` varre os arquivos de domínio e falha se algum importar `interfaces/`, `@nestjs/swagger`, Zod ou exceções HTTP.
- **I11 — Migration**: `migrations/0000_create_agents.sql` (gerada com `--name create_agents`).
- **I12 — Docker**: `bun run infra:up` criou apenas `coders-university-m6-postgres`, o volume `coders-university-m6_postgres-data` e a rede `coders-university-m6_default`; os containers de outros projetos na máquina não foram tocados.
- **I13 — Instância e registro da Mastra** (adendo pós-merge, branch `feat/001-mastra-registry`): a spec só pedia a `AgentFactory`, o que deixava os agentes fora de qualquer instância `Mastra`. Agora o `MastraModule` provê uma `Mastra` por processo (token = a própria classe, `logger: false`, sem storage) e o `AgentRegistry`.
  - **Sob demanda, não no boot**: o registro é memória por processo; carregar tudo no boot e atualizar a cada escrita só atualizaria a instância que recebeu a requisição. `resolve(agent)` compara o `updatedAt` salvo com o registrado e substitui quando o salvo é mais novo, então cada instância converge para o banco. Leitura mais antiga que a registrada é ignorada.
  - **Substituição**: `addAgent` lança erro para outra instância com a mesma chave (conferido no `@mastra/core@1.87.0`), por isso `removeAgent` antes de `addAgent`. Chave = `id` do agente.
  - **Arquivar** chama `evict` (também no caminho idempotente); `runtimeAgent` de um agente arquivado faz `evict` e lança `AgentArchivedError`.
  - **Limite conhecido**: duas edições no mesmo milissegundo ficam com o mesmo `updatedAt` em JS; a segunda só entra no registro na próxima edição. Aceitável para edição manual via API interna.
  - **Testes**: `agent.registry.spec.ts` (Mastra real, sem rede), `agents.service.spec.ts` (`runtimeAgent` e `evict`), e2e criando → resolvendo → editando → arquivando, e a regra de arquitetura que proíbe `@mastra/*` no domínio.
