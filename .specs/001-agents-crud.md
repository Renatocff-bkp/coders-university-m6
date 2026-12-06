# [001] CRUD de agentes

| Campo     | Valor                            |
| --------- | -------------------------------- |
| Status    | `approved`                       |
| Criada em | 2026-12-05                       |
| Apps      | `api`                            |
| Plano     | `.plans/001-agents-crud-plan.md` |

## Objetivo

Permitir que **quem cria agentes** cadastre, consulte, edite e arquive agentes de IA pela API interna, com nome, descrição, instruções (system prompt), modelo de LLM e configuração de triggers (execução por endpoint e/ou cron).

É a primeira capacidade do produto (**Criar** / **Atualizar** em `.docs/BUSINESS.md`) e a base para as próximas specs (execução, triggers ativos, versões). A gestão dos agentes usa a [Mastra](https://mastra.ai): o Postgres é a fonte da verdade e a API monta o `Agent` da Mastra a partir do registro salvo. Começamos simples e evoluímos conforme a necessidade.

### Como os agentes serão usados

Este CRUD prepara o terreno para duas formas de execução, ambas **internas** (implementadas na spec 002):

1. **Automática (cron)** — o agente roda em background no horário configurado.
2. **Manual (endpoint)** — pela interface, o usuário vê a lista de agentes, abre os detalhes e clica em executar; a interface chama um endpoint interno da API.

Não há integrações externas: **nenhum endpoint é público** e não existe webhook para terceiros. A camada de interface HTTP é separada do domínio para que, no futuro, uma API pública possa ser adicionada sem alterar regras de negócio.

## Contexto

- `apps/api` tem apenas o esqueleto: `AppModule`, `DatabaseModule` (global, tokens `DATABASE` / `DATABASE_POOL`) e `src/shared/database/schema.ts` vazio. Não há módulos de domínio nem migrations ainda.
- `.docs/ARCHITECTURE.md` prevê `src/modules/agents/` (controller → service → dados) e validação com Zod via `StandardSchemaValidationPipe`. Esta spec detalha essa estrutura separando a **camada de interface** (`interfaces/http/internal/`) do domínio.
- `.docs/BUSINESS.md` define `Agent` com status ativo/arquivado e `AgentVersion` imutável. **Nesta spec não há versões**: a edição atualiza o agente no lugar (ver Riscos). _A spec 002 introduziu `agent_versions`: mudar instruções ou modelo agora cria uma versão nova._ A configuração fica numa tabela separada (`agent_configs`), o que facilita introduzir `agent_versions` depois.
- A camada de agentes (LLM) estava "a definir"; esta spec decide pela **Mastra** (`@mastra/core`).
- Conferido em `@mastra/core@1.87.0`: `Agent` vem de `@mastra/core/agent` e recebe `{ id, name, instructions, model }`, com `model` aceitando a string `provider/model` do model router. A chave do provedor só é resolvida na chamada ao modelo, então montar o `Agent` não exige variável de ambiente nem rede.
- `ARCHITECTURE.md` prevê OpenAPI via `@nestjs/swagger` "quando os primeiros endpoints de domínio existirem": são estes, então a spec inclui a documentação da API interna.
- `test/app.e2e-spec.ts` é o único e2e existente (exemplo do esqueleto); os e2e de agentes precisam do Postgres no ar (`bun run infra:up` + `bun run db:migrate`).

## Escopo

### Dentro

- Tabelas `agents` e `agent_configs` no schema `public`, com migration Drizzle.
- Módulo `agents` com domínio (service, repository, regras) separado da camada de interface HTTP interna.
- Endpoints REST internos: criar, listar, detalhar, editar e arquivar.
- Validação de formato com Zod na interface e regras de negócio (modelo, cron, timezone, estado mesclado do `PATCH`) no domínio.
- Configuração de triggers: `endpoint` (habilita execução manual pelo endpoint interno) e `cron` (expressão + timezone).
- `AgentFactory` (em `src/shared/mastra/`) que converte um agente salvo em uma instância `Agent` da Mastra — sem executar nada.
- Testes unitários (service, regras, factory) e e2e dos endpoints.
- Documentação OpenAPI da API interna com `@nestjs/swagger`, servida em `GET /internal/docs` fora de produção.
- Atualização de `.docs/BUSINESS.md` e `.docs/ARCHITECTURE.md` com as decisões desta spec.

### Fora

- Execução do agente (`Run`, `RunStep`) e chamadas reais a provedores de LLM — **spec 002**, que deve incluir:
  - execução manual: `POST /agents/:id/runs` (controller interno), recusando agentes arquivados ou com `triggers.endpoint.enabled = false`;
  - execução automática: agendamento dos crons em background com `@nestjs/schedule` (ignorando agentes arquivados).
- **Disparo** dos triggers nesta spec: o cron não é agendado e não existe endpoint de execução. Apenas a configuração é cadastrada.
- Webhooks públicos, integrações externas e API pública (a estrutura de pastas já reserva o lugar, mas nada é implementado).
- Versionamento (`AgentVersion`).
- Ferramentas (`Tool`), memória, workflows da Mastra.
- Desarquivar agente.
- Autenticação/autorização de quem acessa a API.
- Interface web (`apps/web`).
- Persistência via storage da própria Mastra (`@mastra/pg`).

## Requisitos funcionais

- **RF1** — Criar agente: `POST /agents` recebe `name`, `description` (opcional), `instructions`, `model` e `triggers` (opcional) e persiste `agents` + `agent_configs` na mesma transação. Responde `201` com o agente completo.
- **RF2** — Listar agentes: `GET /agents` devolve os agentes ordenados por `createdAt` desc. Filtro `status` = `active` (padrão) | `archived` | `all`. Paginação por `limit` (padrão 20, máx. 100) e `offset` (padrão 0). Resposta: `{ items, total, limit, offset }`. É a base da tela de lista da interface.
- **RF3** — Detalhar agente: `GET /agents/:id` devolve o agente completo (ativo ou arquivado). `404` se não existir; `400` se `id` não for UUID. É a base da tela de detalhes, de onde a execução manual será disparada (spec 002).
- **RF4** — Editar agente: `PATCH /agents/:id` aceita qualquer subconjunto dos campos do RF1 (incluindo triggers parciais, ex.: só `triggers.cron.enabled`) e atualiza as duas tabelas na mesma transação, renovando `updated_at`. `404` se não existir; `409` se o agente estiver arquivado.
- **RF5** — Arquivar agente: `DELETE /agents/:id` define `status = 'archived'` e `archived_at = now()` (soft delete). Responde `204`. Arquivar um agente já arquivado também responde `204` (idempotente). `404` se não existir.
- **RF6** — Nome único: não pode haver dois agentes **ativos** com o mesmo nome (comparação sem diferenciar maiúsculas/minúsculas e após `trim`). Conflito responde `409`. Agentes arquivados não bloqueiam o nome.
- **RF7** — Modelo: `model` é uma string `provider/model` no formato do model router da Mastra (ex.: `anthropic/claude-sonnet-5-5`) e precisa estar numa lista de modelos permitidos definida em código (`src/shared/mastra/models.ts`). Fora da lista → `400`.
- **RF8** — Trigger endpoint: `triggers.endpoint.enabled` (boolean, padrão `true`) indica se o agente pode ser executado manualmente pelo endpoint interno de execução (spec 002). Não há token, path secreto nem chamada externa: é só uma permissão guardada em `endpoint_enabled`.
- **RF9** — Trigger cron: `triggers.cron` com `enabled` (boolean, padrão `false`), `expression` (cron de 5 campos) e `timezone` (IANA, padrão `UTC`). Com `enabled = true`, `expression` é obrigatória e precisa ser válida; `timezone` precisa estar em `Intl.supportedValuesOf('timeZone')`. Com `enabled = false`, os valores podem ser guardados sem exigência.
- **RF10** — Triggers são opcionais e independentes: um agente pode ter nenhum, só endpoint, só cron ou ambos.
- **RF11** — Mastra: `AgentFactory.build(agent)` devolve um `Agent` da Mastra com `id`, `name`, `instructions` e `model` do registro salvo. É exportado por um `MastraModule` em `src/shared/mastra/` para uso futuro pela execução; nesta spec só é exercitado por teste unitário.
  - _Adendo (2026-12-05)_: o `MastraModule` também provê a instância `Mastra` do processo e o `AgentRegistry`, que registra os agentes nela sob demanda; `AgentsService.runtimeAgent(id)` é o ponto de entrada para a execução da spec 002 (ver I13 no plano).
- **RF12** — Validação contra o estado salvo no `PATCH`: o payload é mesclado com o estado atual e o resultado é validado pelas mesmas regras do `POST`. Ex.: `triggers.cron.enabled = true` num agente sem `cron_expression` salva, e sem `expression` no payload, responde `400`. Body vazio (`{}`) responde `400`.
- **RF13** — Arquivar não altera `agent_configs`: os triggers ficam como estavam. A spec 002 deve ignorar agentes arquivados tanto no cron quanto no endpoint.
- **RF14** — OpenAPI: `GET /internal/docs` serve a documentação **apenas dos controllers internos** (schemas de entrada e saída, códigos de resposta) quando `NODE_ENV !== 'production'`. Uma futura API pública terá documento próprio.
- **RF15** — Separação de camadas: o domínio (`AgentsService`, repository, regras, tipos) não importa nada de `interfaces/`, de Zod de DTO nem de exceções HTTP. A interface interna converte DTO → entrada de domínio, chama o service e converte o resultado → resposta (presenter). Erros de domínio são classes próprias, traduzidas para HTTP por um exception filter da interface interna.

### Camada de interface

```
apps/api/src/modules/agents/
├── agents.module.ts                 # domínio: providers AgentsService + AgentsRepository; exporta AgentsService
├── agents.service.ts                # casos de uso (create, list, get, update, archive)
├── agents.repository.ts             # acesso a dados (Drizzle)
├── agent.types.ts                   # tipos de domínio (Agent, CreateAgentInput, UpdateAgentInput, ...)
├── agent.rules.ts                   # regras: modelo permitido, cron, timezone, mescla do PATCH
├── agent.errors.ts                  # AgentNotFoundError, AgentNameConflictError, AgentArchivedError, AgentValidationError
└── interfaces/
    └── http/
        └── internal/                # API interna (consumida pela apps/web)
            ├── agents-internal-http.module.ts   # importa AgentsModule; registra controller e filter
            ├── agents.controller.ts             # rotas /agents
            ├── agent.presenter.ts               # domínio → JSON de resposta
            ├── agent-errors.filter.ts           # erros de domínio → 400/404/409
            └── dto/                             # schemas Zod de entrada/saída (só desta interface)
```

Regras:

- Rotas internas **não têm prefixo** (`/agents`). O isolamento é por pasta e módulo: uma futura API pública entra em `interfaces/http/public/` com módulo, DTOs, presenter e rotas próprios (o prefixo/versão da API pública será decidido na spec dela).
- DTOs e presenter de uma interface não são reutilizados por outra; ambas dependem só do `AgentsService`.
- O `AppModule` importa `AgentsInternalHttpModule` (que traz o `AgentsModule`) e `MastraModule`.
- O `SwaggerModule` gera o documento interno com `include: [AgentsInternalHttpModule]`.

### Modelos permitidos

Lista inicial em `src/shared/mastra/models.ts` (ids conferidos no registro de provedores do `@mastra/core@1.87.0`):

| Provedor  | `model`                       |
| --------- | ----------------------------- |
| Anthropic | `anthropic/claude-opus-5-5`   |
| Anthropic | `anthropic/claude-sonnet-5-5` |
| Anthropic | `anthropic/claude-haiku-5-5`  |
| OpenAI    | `openai/gpt-5.6`              |
| OpenAI    | `openai/gpt-5.5`              |
| OpenAI    | `openai/gpt-5.4-mini`         |

Adicionar ou remover um modelo é só editar essa lista (com teste). Agentes já salvos com um modelo removido continuam legíveis; o `PATCH` exige trocar para um modelo permitido.

### Contrato da API interna

Entrada (`POST /agents`; no `PATCH` todos os campos são opcionais):

```json
{
  "name": "Resumidor de PRs",
  "description": "Resume pull requests abertos",
  "instructions": "Você é um assistente que ...",
  "model": "anthropic/claude-sonnet-5-5",
  "triggers": {
    "endpoint": { "enabled": true },
    "cron": {
      "enabled": true,
      "expression": "0 9 * * 1-5",
      "timezone": "America/Sao_Paulo"
    }
  }
}
```

Saída (agente completo):

```json
{
  "id": "uuid",
  "name": "Resumidor de PRs",
  "description": "Resume pull requests abertos",
  "status": "active",
  "instructions": "Você é um assistente que ...",
  "model": "anthropic/claude-sonnet-5-5",
  "triggers": {
    "endpoint": { "enabled": true },
    "cron": {
      "enabled": true,
      "expression": "0 9 * * 1-5",
      "timezone": "America/Sao_Paulo"
    }
  },
  "createdAt": "2026-12-05T12:00:00.000Z",
  "updatedAt": "2026-12-05T12:00:00.000Z",
  "archivedAt": null
}
```

Observações do contrato:

- `updatedAt` é o maior entre `agents.updated_at` e `agent_configs.updated_at`; na prática o service atualiza `agents.updated_at` em toda edição, mesmo quando só a config muda.
- `GET /agents` devolve em `items` o mesmo formato do agente completo.
- Query de listagem: `status` (enum), `limit` e `offset` (inteiros, convertidos de string). Valor inválido → `400`.
- Erros seguem o formato padrão do Nest (`statusCode`, `message`, `error`). Em `400`, `message` lista os campos inválidos (issues do Zod ou da regra de domínio, sem stack).
- Erros `400` de validação (do DTO ou de `AgentValidationError`) trazem também `issues`, com o caminho do campo em notação de ponto, para a interface mostrar o erro ao lado do campo (exigido pela spec 003):

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": ["triggers.cron.expression: expressão cron inválida"],
  "issues": [
    {
      "path": "triggers.cron.expression",
      "message": "expressão cron inválida"
    }
  ]
}
```

`path` usa os nomes do contrato (`name`, `description`, `instructions`, `model`, `triggers.endpoint.enabled`, `triggers.cron.enabled`, `triggers.cron.expression`, `triggers.cron.timezone`); erro sem campo específico (ex.: body vazio no `PATCH`) usa `path: ""`. `400` de query ou de `id` inválido segue o mesmo formato (`path` = `status`, `limit`, `offset` ou `id`).

| Situação                           | Status |
| ---------------------------------- | ------ |
| Criado                             | `201`  |
| Lido / editado                     | `200`  |
| Arquivado (inclusive já arquivado) | `204`  |
| Payload, query ou `id` inválidos   | `400`  |
| Agente não encontrado              | `404`  |
| Nome já usado por agente ativo     | `409`  |
| Edição de agente arquivado         | `409`  |

### Regras de validação

| Campo                       | Onde    | Regra                                                    |
| --------------------------- | ------- | -------------------------------------------------------- |
| `name`                      | DTO     | string, `trim`, 1–100 caracteres                         |
| `description`               | DTO     | string, `trim`, 0–500 caracteres; opcional (padrão `''`) |
| `instructions`              | DTO     | string, 1–20.000 caracteres                              |
| `model`                     | domínio | string na lista de modelos permitidos                    |
| `triggers.endpoint.enabled` | DTO     | boolean; padrão `true`                                   |
| `triggers.cron.enabled`     | DTO     | boolean; padrão `false`                                  |
| `triggers.cron.expression`  | domínio | cron de 5 campos válido; obrigatório se `enabled = true` |
| `triggers.cron.timezone`    | domínio | timezone IANA válida; padrão `UTC`                       |
| Campos desconhecidos        | DTO     | rejeitados (`400`), objetos Zod em modo `strict`         |

"DTO" = formato, validado pelo schema Zod da interface interna. "Domínio" = regra de negócio em `agent.rules.ts`, aplicada pelo service para qualquer interface (interna hoje, pública no futuro). O DTO pode repetir a lista de modelos como `enum` só para documentar no OpenAPI.

Detalhes:

- `description` aceita string vazia; `null` é rejeitado (`400`).
- `triggers.cron.expression`: `trim`, exatamente 5 campos separados por espaço (expressões com segundos, de 6 campos, são rejeitadas) e válida por `validateCronExpression` do pacote `cron` — o mesmo que o `@nestjs/schedule` usa, então a validação de hoje bate com o agendamento da spec 002.
- `expression` e `timezone`, quando enviados, são sempre validados, mesmo com `enabled = false`. O que muda com `enabled = false` é só que `expression` deixa de ser obrigatória.

## Requisitos não-funcionais

- **RNF1** — Segurança: mensagens de erro do banco não vazam para o cliente (violação de unicidade vira `409` com mensagem própria). A API é interna e não expõe nenhuma rota para terceiros.
- **RNF2** — Consistência: criação e edição alteram `agents` e `agent_configs` dentro de `db.transaction`.
- **RNF3** — Performance: listagem paginada com índice em `(status, created_at desc)`; detalhe por PK com `join` 1:1. Resposta abaixo de 100 ms localmente para até 1.000 agentes.
- **RNF4** — Testabilidade: nenhum teste chama provedor de LLM; a `AgentFactory` é testada sem rede; o service é testado com o repository mockado, sem HTTP.
- **RNF5** — Observabilidade: endpoints instrumentados automaticamente pelo NestJS Observe já configurado; nenhum log com `instructions` completas.
- **RNF6** — Concorrência: a unicidade de nome é garantida pelo índice único parcial, não por consulta prévia. O repository traduz a violação (`23505`) do índice de nome em `AgentNameConflictError`.
- **RNF7** — OpenAPI desligado em produção (`NODE_ENV === 'production'`), para não expor a superfície da API.
- **RNF8** — Evolução: adicionar uma API pública não pode exigir mudança em `agents.service.ts`, `agents.repository.ts` ou `agent.rules.ts` — só uma nova pasta em `interfaces/http/`.

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API (`apps/api`)      | Novo `src/modules/agents/` com domínio e `interfaces/http/internal/` (ver "Camada de interface"). Novo `src/shared/mastra/` (`mastra.module.ts`, `agent.factory.ts`, `models.ts`). `AppModule` importa `AgentsInternalHttpModule` e `MastraModule`. Endpoints: `POST /agents`, `GET /agents`, `GET /agents/:id`, `PATCH /agents/:id`, `DELETE /agents/:id`. `main.ts` registra o `SwaggerModule` em `/internal/docs` fora de produção. E2E em `test/agents.e2e-spec.ts`, que limpa as tabelas (`TRUNCATE agents CASCADE`) antes de cada teste. |
| Web (`apps/web`)      | Nenhuma (as telas de lista e detalhes consumirão `GET /agents` e `GET /agents/:id` numa spec da web).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Banco                 | Enum `agent_status` (`active`, `archived`). Tabelas `agents` e `agent_configs` (detalhe abaixo). Migration em `/migrations` gerada por `bun run db:generate`.                                                                                                                                                                                                                                                                                                                                                                                  |
| Integrações           | Mastra (`@mastra/core`) apenas para montar o `Agent`; sem chamadas a LLM. Nenhuma integração externa.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Variáveis de ambiente | Nenhuma nova (chaves de provedor entram na spec de execução).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Docs                  | `BUSINESS.md`: registrar Mastra, termos `AgentConfig` e Trigger (endpoint, cron), as duas formas de execução (manual pela interface, automática por cron), que não há integrações externas e que versões ficaram para depois. `ARCHITECTURE.md`: stack de agentes = Mastra, `src/shared/mastra/`, tabelas novas e a separação domínio × `interfaces/http/{internal,public}`, com a API interna como única existente.                                                                                                                           |

### Modelo de dados

`agents`

| Coluna        | Tipo           | Regra                      |
| ------------- | -------------- | -------------------------- |
| `id`          | `uuid`         | PK, `defaultRandom()`      |
| `name`        | `text`         | not null                   |
| `description` | `text`         | not null, default `''`     |
| `status`      | `agent_status` | not null, default `active` |
| `created_at`  | `timestamptz`  | not null, default `now()`  |
| `updated_at`  | `timestamptz`  | not null, default `now()`  |
| `archived_at` | `timestamptz`  | null                       |

Índices: único parcial `lower(name)` `WHERE status = 'active'`; `(status, created_at desc)`.

`agent_configs` (1:1 com `agents`)

| Coluna             | Tipo          | Regra                                               |
| ------------------ | ------------- | --------------------------------------------------- |
| `id`               | `uuid`        | PK, `defaultRandom()`                               |
| `agent_id`         | `uuid`        | not null, único, FK `agents.id` `ON DELETE CASCADE` |
| `instructions`     | `text`        | not null                                            |
| `model`            | `text`        | not null                                            |
| `endpoint_enabled` | `boolean`     | not null, default `true`                            |
| `cron_enabled`     | `boolean`     | not null, default `false`                           |
| `cron_expression`  | `text`        | null                                                |
| `cron_timezone`    | `text`        | not null, default `'UTC'`                           |
| `created_at`       | `timestamptz` | not null, default `now()`                           |
| `updated_at`       | `timestamptz` | not null, default `now()`                           |

Check: `cron_enabled = false OR cron_expression IS NOT NULL`.

`agent_id` não precisa de índice extra: a restrição `UNIQUE` já cria um índice usado pelo `join`. `updated_at` é preenchido pela aplicação (`$onUpdate(() => new Date())` no Drizzle), sem trigger no banco. As restrições recebem nomes explícitos (ex.: `agents_active_name_unique`) para o repository identificar qual foi violada. A spec 002 provavelmente precisará de um índice parcial em `cron_enabled` para carregar os crons ativos; não é criado agora.

## Critérios de aceite

- [ ] **CA1** — Dado um payload válido, quando `POST /agents`, então responde `201` com o agente completo, `status = active`, e existem uma linha em `agents` e uma em `agent_configs`.
- [ ] **CA2** — Dado um `POST` sem `triggers`, então a resposta traz `triggers.endpoint.enabled = true` e `triggers.cron.enabled = false` com `timezone = "UTC"`.
- [ ] **CA3** — Dado um agente, quando `PATCH` com `{ "triggers": { "endpoint": { "enabled": false } } }`, então `triggers.endpoint.enabled = false` e o cron não muda.
- [ ] **CA4** — Dado `triggers.cron.enabled = true` sem `expression`, com expressão inválida (ex.: `"61 * * * *"`) ou timezone inválida, quando `POST` ou `PATCH`, então responde `400` e nada é gravado.
- [ ] **CA5** — Dado um `model` fora da lista permitida, nome vazio, nome com 101 caracteres ou campo desconhecido (ex.: `triggers.webhook`), então responde `400`.
- [ ] **CA6** — Dado um agente ativo chamado "Resumidor", quando criar outro chamado " resumidor ", então responde `409`; após arquivar o primeiro, a criação responde `201`.
- [ ] **CA7** — Dados agentes ativos e arquivados, quando `GET /agents`, então só os ativos aparecem; com `?status=archived` só os arquivados; com `?status=all` todos; `limit`, `offset` e `total` estão corretos; `limit=101` responde `400`.
- [ ] **CA8** — Quando `GET /agents/:id` com UUID inexistente, então `404`; com id que não é UUID, então `400`.
- [ ] **CA9** — Dado um agente ativo, quando `PATCH` só com `instructions`, então só `instructions` e `updated_at` mudam; os demais campos e triggers ficam iguais.
- [ ] **CA10** — Dado um agente, quando `DELETE /agents/:id`, então responde `204`, `status = archived` e `archivedAt` preenchido; um segundo `DELETE` também responde `204`; `PATCH` posterior responde `409`; `GET /agents/:id` ainda devolve o agente.
- [ ] **CA11** — Dado um agente salvo, quando `AgentFactory.build(agent)`, então devolve um `Agent` da Mastra com `name`, `instructions` e `model` iguais aos do registro, sem chamada de rede.
- [ ] **CA12** — Se a gravação em `agent_configs` falhar na criação, nenhuma linha fica em `agents` (transação).
- [ ] **CA13** — Nenhuma rota além das cinco de `/agents` (e de `/internal/docs` fora de produção) é registrada pelo módulo de agentes; não existe rota de webhook.
- [ ] **CA14** — Dado um agente sem `cron_expression` salva, quando `PATCH` com `{ "triggers": { "cron": { "enabled": true } } }`, então responde `400`; quando `PATCH` com `{}`, então responde `400`.
- [ ] **CA15** — Dada a expressão de 6 campos `"0 0 9 * * 1"`, quando `POST`, então responde `400`.
- [ ] **CA16** — Dado `model = "openai/gpt-5.6"`, quando `POST`, então responde `201`; com `"openai/gpt-4o"` (fora da lista), `400`.
- [ ] **CA17** — Dado um agente com endpoint e cron habilitados, quando arquivado, então `triggers` na resposta do `GET` continua igual ao de antes.
- [ ] **CA18** — Com `NODE_ENV` diferente de `production`, `GET /internal/docs` responde `200` e lista os cinco endpoints de agentes; com `NODE_ENV=production`, responde `404`.
- [ ] **CA19** — Duas criações simultâneas com o mesmo nome resultam em um `201` e um `409` (nunca dois `201` nem `500`).
- [ ] **CA20** — Nenhum arquivo fora de `interfaces/` importa de `interfaces/`, de `@nestjs/swagger` ou exceções HTTP do Nest; `AgentsService` é testado sem subir HTTP e lança erros de domínio, que o filter da interface interna traduz para `400`/`404`/`409`.
- [ ] **CA21** — Dado um `POST` com `triggers.cron.enabled = true` e `expression = "61 * * * *"`, então o `400` traz `issues` contendo `{ "path": "triggers.cron.expression" }`; dado um `PATCH` com `{}`, então `issues` contém `{ "path": "" }`.
- [ ] Gates de `.docs/QA.md` passam

## Riscos e trade-offs

- **Sem versionamento** diverge da regra de negócio "versão publicada não é editada". Aceito para começar simples; a tabela `agent_configs` separada é o ponto de partida para virar `agent_versions` numa spec futura. Execuções (spec 002) precisarão de versões para serem reproduzíveis.
- **Mastra x Postgres próprio**: a Mastra tem storage próprio (`@mastra/pg`), mas optamos pelo Drizzle como fonte da verdade para manter um único schema/migrations. Risco: duplicar conceitos se adotarmos memória/threads da Mastra depois.
- **API da Mastra muda rápido**: confirmar na implementação o import (`@mastra/core/agent`), o formato do `model` (model router `provider/model`) e se a construção do `Agent` exige a chave do provedor em tempo de criação. Se exigir, a factory recebe o modelo de forma preguiçosa e o teste usa um modelo fake.
  - _Mitigação_: verificado em `@mastra/core@1.87.0` (ver Contexto); fixar a versão exata no `package.json` e manter todo uso da Mastra atrás da `AgentFactory`, para que uma mudança de API afete um único arquivo.
- **Lista de modelos em código** exige deploy para incluir um modelo novo. Simples agora; pode virar configuração depois.
- **Dois provedores (Anthropic + OpenAI)** significam duas chaves e dois formatos de erro na spec de execução. _Mitigação_: nesta spec nenhuma chave é exigida; a execução fica atrás da abstração `AgentRunner` prevista em `ARCHITECTURE.md`.
- **Zod 4 + Swagger**: a geração do OpenAPI a partir de schemas Zod depende do suporte do `@nestjs/swagger@12` a Standard Schema / JSON Schema. _Mitigação_: se não houver suporte nativo, gerar o JSON Schema com `z.toJSONSchema()` e declará-lo nos decorators `@ApiBody`/`@ApiResponse`, sem adicionar outra lib.
- **E2E dependem do Postgres**: sem `infra:up` o gate `test:e2e` falha. _Mitigação_: documentar no README da API e manter os unitários independentes do banco (repository mockado no service).
- **Rotas internas sem prefixo**: quando a API pública chegar, ela precisará de prefixo/versão próprios para não colidir com `/agents`, ou as rotas internas terão de ganhar prefixo (mudança que quebra a `apps/web`). _Mitigação_: a web centraliza a URL base em `src/lib/api-client.ts`; decidir o prefixo na spec da API pública.
- **Camada extra (erros de domínio + filter + presenter)** adiciona arquivos num CRUD simples. Aceito porque é o que permite a API pública futura sem tocar no domínio (RNF8).
- **`endpoint.enabled = true` por padrão**: todo agente novo pode ser executado manualmente, o que é o caso de uso principal da interface. Quem quiser um agente só de cron desliga o flag.
- **Sem autenticação** na API: os endpoints ficam abertos em ambiente local. Bloqueante antes de expor a API fora da rede interna.

## Dependências

- Specs: nenhuma (primeira spec). A spec 002 (execução manual e por cron) depende desta.
- Bibliotecas: `@mastra/core`, `zod` (Standard Schema para `StandardSchemaValidationPipe`), `cron` (validação da expressão), `@nestjs/swagger`. Rodar `check-security-dependencys` ao adicioná-las.
  - A lib de cron é o pacote **`cron`** (o `@nestjs/schedule@12.0.4` depende de `cron@4.4.0`); usar `validateCronExpression`.
  - Versões conferidas em 2026-12-05 (instalar a mais recente compatível na implementação): `@mastra/core@1.87.0` (exige Node >= 22.13, peer `zod` ^3.25 ou ^4), `zod@4.6.7`, `cron@4.4.2`, `@nestjs/swagger@12.1.3`.
- Skills: `supabase-postgres-best-practices` (schema/migration), `claude-api` se a factory tocar em modelos Anthropic.

## Histórico de revisões

| Data       | Mudança                                                                                                                                                                                                                                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-05 | Criação (`create-spec`) e refinamento (`refine-spec`): OpenAPI, modelos Anthropic + OpenAI, validação do `PATCH` contra o estado salvo, concorrência, lib `cron`.                                                                                                                                                                                           |
| 2026-12-05 | Revalidação: o trigger "webhook" público (path `/webhooks/agents/<token>`, coluna `webhook_token`, geração/reuso de token, risco de token em texto) foi **substituído** pelo trigger interno `endpoint` (`endpoint_enabled`), pois não haverá integrações externas. Adicionada a separação domínio × `interfaces/http/internal` e docs em `/internal/docs`. |
| 2026-12-05 | Refinamento da spec 003 (web): erros `400` passam a trazer `issues: [{ path, message }]` para a interface mapear erros por campo (CA21).                                                                                                                                                                                                                    |
