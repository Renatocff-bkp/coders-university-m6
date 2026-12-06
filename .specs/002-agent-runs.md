# [002] Execução de agentes e versões

| Campo     | Valor                           |
| --------- | ------------------------------- |
| Status    | `implemented`                   |
| Criada em | 2026-12-05                      |
| Apps      | `api, web`                      |
| Plano     | `.plans/002-agent-runs-plan.md` |

## Objetivo

Permitir que **quem usa agentes** execute um agente com uma entrada e acompanhe o resultado. A execução pode ser manual (botão "Executar" na web) ou automática (agenda cron do agente). Também permitir que **quem mantém a solução** consulte o histórico de execuções com status, saída, erro, tokens, custo estimado e duração.

Para que cada resultado seja reproduzível, esta spec também cria as **versões** imutáveis do agente. Toda execução registra qual versão usou. É a capacidade **Executar** do `.docs/BUSINESS.md` e a parte de versões da capacidade **Atualizar**.

## Contexto

- **Spec 001 (API):**
  - CRUD interno em `apps/api/src/modules/agents/`, com as tabelas `agents` e `agent_configs` (instruções, modelo e triggers editados no lugar).
  - `AgentsService.runtimeAgent(id)` resolve o `Agent` da Mastra pelo `AgentRegistry` (cache em memória por `updatedAt`) e recusa agentes arquivados.
  - Só `src/shared/mastra/` importa `@mastra/*`, regra garantida por um teste de arquitetura.
  - `triggers.endpoint.enabled` permite a execução manual. `triggers.cron` (5 campos, fuso IANA) é validado com `cron@4.4.2`, mas ainda não é agendado.
- **Spec 003 (web):**
  - `apps/web` tem lista, detalhe, criar, editar e arquivar.
  - O detalhe já mostra "Executar" com `aria-disabled` e a dica "A execução estará disponível em breve".
  - O mapeamento de cor dos status de execução já está definido em `.docs/DESIGN_SYSTEM.md`.
- **Mastra 1.87:** `agent.generate(input, { abortSignal })` devolve `text`, `finishReason`, `totalUsage` (tokens), `steps`, `toolCalls` e `error`. As chaves `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` são lidas pelo model router no momento da chamada.
- **`.docs/ARCHITECTURE.md`** já prevê:
  - o módulo `runs/`;
  - a interface `AgentRunner`, para trocar ou simular o provedor;
  - as rotas `POST /agents/:id/runs` e `GET /runs/:id`.

### Decisões do refinamento

| #   | Decisão                                                                                                                                                                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Execução assíncrona no próprio processo da API.** O `POST` grava a Run como `queued` e responde `202` na hora; a API executa em background, sem fila externa. A web acompanha por polling em `GET /runs/:id`. O cron usa o mesmo caminho.                          |
| D2  | **`AgentVersion` nesta spec.** A Run aponta para a versão imutável usada.                                                                                                                                                                                            |
| D3  | **Versão automática no `PATCH`.** A versão guarda `instructions` e `model`. Um `PATCH` que muda um dos dois cria a versão n+1, que vira a atual; nome, descrição e triggers não versionam. Criar o agente gera a v1, e a migration cria a v1 dos agentes existentes. |
| D4  | **Entrada.** Manual: texto opcional (até 20.000 caracteres), com mensagem padrão se vazio. Cron: mensagem padrão com data e hora no fuso do agente. A entrada efetiva fica em `runs.input`.                                                                          |
| D5  | **Robustez mínima:** dedupe do cron por índice único `(agent_id, scheduled_for)`; timeout por Run; limpeza de Runs órfãs; o cron pula o disparo se houver Run ativa do agente; limite de execuções simultâneas por processo.                                         |
| D6  | **Registro:** saída, erro seguro, `finish_reason`, tokens, duração, custo estimado em USD (snapshot calculado pela tabela de preços) e `run_steps`, uma linha por passo do `generate`.                                                                               |
| D7  | **Web:** "Executar" abre um diálogo e leva à página da Run (`/runs/:id`, com polling). O detalhe do agente ganha as abas Configuração · Execuções · Versões. Sem página global de execuções.                                                                         |
| D8  | **Sem chave do provedor:** o manual é recusado antes de criar a Run (`422`); o cron cria a Run já `failed`. A resposta do agente informa `runnable`, e a web desabilita "Executar" com o motivo.                                                                     |
| D9  | **Agendamento com `CronJob` do `cron@4.4.2`** (dependência que a API já tem), em vez de `@nestjs/schedule`. O `@nestjs/schedule@12.0.4` fixa `cron@4.4.0` e teríamos uma versão validando e outra agendando. Desvio da nota da spec 001.                             |

## Escopo

### Dentro

- Versões: tabela `agent_versions`, versionamento automático no `PATCH`, migração de dados, endpoints de leitura de versões e `currentVersion` na resposta do agente.
- Execução manual: `POST /agents/:id/runs`.
- Execução automática: agendador dos crons dos agentes ativos, sincronizado com o banco.
- Executor em background: fila em memória com limite de concorrência, timeout, registro de tokens, custo, passos e erros.
- Consulta: `GET /agents/:id/runs` (paginado) e `GET /runs/:id` (com passos).
- `runnable` na resposta do agente (pode executar manualmente? se não, por quê).
- Web:
  - diálogo "Executar";
  - página da Run;
  - abas Execuções e Versões no detalhe;
  - página de uma versão;
  - toast com a versão criada ao salvar.
- Testes sem chamada real a provedor (`AgentRunner` falso) e um smoke manual com chave real.
- Atualização de `.docs/` e `.env.example`.

### Fora

- Ferramentas (`Tool`) e passos de ferramenta. `run_steps` já aceita outros tipos, mas só `model` é gravado agora.
- Streaming/SSE do texto, cancelamento (`cancelled` existe no enum, mas nada o usa ainda) e nova tentativa automática.
- Fila persistente ou worker separado: Runs em andamento se perdem num crash e viram `failed` (RF20).
- Página global `/runs` e filtros do histórico.
- Rascunho/publicação de versões, restaurar versão antiga e comparação (diff) entre versões.
- Verificações (`TestCase`, `Evaluation`).
- Renderização de Markdown na saída: o texto aparece puro, preservando quebras de linha.
- Autenticação, endpoints públicos e webhooks.

## Requisitos funcionais

### Versões (API)

- **RF1** — Tabela `agent_versions` (ver Banco). A versão é imutável: nenhuma rota a altera ou apaga.
- **RF2** — `POST /agents` cria o agente com a v1 (`number = 1`) na mesma transação. `PATCH /agents/:id` que altera `instructions` e/ou `model` (valor diferente do atual, após `trim` nas instruções) cria a versão `n+1` e a torna atual, na mesma transação. Um `PATCH` só com nome, descrição ou triggers, ou com valores iguais aos atuais, não cria versão. O número é sequencial por agente e sem lacunas; dois `PATCH` concorrentes não geram o mesmo número (índice único + lock da linha do agente).
- **RF3** — Migration de dados:
  - cria a v1 de cada agente existente com `instructions`/`model` da `agent_configs`;
  - liga `agent_configs.current_version_id` à v1;
  - remove `instructions` e `model` de `agent_configs`.
  - Fica tudo numa migration só, reversível por uma migration manual documentada no plano.
- **RF4** — O contrato do agente (spec 001) continua igual nos campos existentes. `instructions` e `model` passam a vir da versão atual, e entram dois campos aditivos:
  - `currentVersion`: número da versão atual;
  - `runnable`: `{ manual: boolean, reason: 'archived' | 'endpoint_disabled' | 'model_not_allowed' | 'provider_key_missing' | null }`.
    - `reason` é `null` quando `manual = true`. Se houver mais de um motivo, vale a ordem acima.
- **RF5** — `GET /agents/:id/versions?limit&offset` lista as versões, da mais nova para a mais antiga, com `{ number, model, createdAt, current }` e o total; `limit` padrão 20 (máx. 100). `GET /agents/:id/versions/:number` devolve `{ number, instructions, model, createdAt, current }`. Ambas funcionam para agente arquivado. `404` para agente ou versão inexistente; `400` para `id` que não é UUID ou `number` que não é inteiro ≥ 1.

### Execução manual (API)

- **RF6** — `POST /agents/:id/runs` com corpo `{ input?: string }`:
  - `input`: opcional, `trim`, máximo de 20.000 caracteres. Vazio ou ausente vira a mensagem padrão "Execute sua tarefa conforme as suas instruções.".
  - Sucesso: `202` com a Run (`status: 'queued'`, `trigger: 'manual'`, `version` = número da versão atual).
  - A requisição não espera o modelo.
- **RF7** — Recusas, verificadas nesta ordem:
  - `404`: agente inexistente;
  - `400`: `id` inválido ou `input` acima do limite (com `issues`, mesmo formato da 001);
  - `409`: agente arquivado (mensagem da 001);
  - `422`: execução manual desligada ("A execução manual está desligada para este agente.");
  - `422`: modelo fora da lista permitida ("O modelo deste agente não está mais disponível. Escolha outro antes de executar.");
  - `422`: chave do provedor ausente ("A chave do provedor {Anthropic|OpenAI} não está configurada na API.").
  - Nenhuma recusa cria Run.

### Execução automática (API)

- **RF8** — `RunScheduler` (módulo `runs`) mantém um `CronJob` (`cron@4.4.2`, com `timeZone` do agente) para cada agente `active` com `cron_enabled = true`:
  - no boot, carrega os agentes desse tipo;
  - a cada 60 s, sincroniza com o banco: cria, recria ou remove jobs comparando o `updatedAt`;
  - na própria instância, reage na hora a criar, editar e arquivar, por um evento interno.
  - Agentes arquivados ou com cron desligado não têm job.
- **RF9** — No disparo, o `scheduled_for` é o horário agendado (truncado ao minuto, UTC). A Run é inserida com `trigger: 'cron'`, a versão atual e a entrada padrão:
  - Mensagem: "Execução agendada de {dd/MM/yyyy HH:mm} ({timezone})." no fuso do agente. Ex.: "Execução agendada de 07/12/2026 09:00 (America/Sao_Paulo).".
  - A inserção usa `ON CONFLICT (agent_id, scheduled_for) DO NOTHING`. Se outra instância já criou a Run, nada acontece.
- **RF10** — Antes de inserir, o disparo pula, sem criar Run e com log `warn`, se o agente já tem uma Run `queued` ou `running`.
  - Disparo com modelo fora da lista ou sem chave do provedor: cria a Run direto como `failed`, com o erro correspondente (mesmas mensagens do RF7). A falha fica no histórico.

### Executor (API)

- **RF11** — `RunExecutor` processa as Runs `queued` criadas pela própria instância, numa fila em memória FIFO com no máximo `RUN_MAX_CONCURRENCY` execuções simultâneas (padrão 4). Ao começar:
  - grava `status: 'running'` e `started_at`;
  - executa a versão da Run, não a atual: uma edição entre `queued` e `running` não muda o que roda.
- **RF12** — A execução passa pela interface `AgentRunner`:
  - Contrato: `run({ agentId, version: { id, number, instructions, model }, input, signal }) → { text, finishReason, usage: { inputTokens, outputTokens, totalTokens }, steps: [{ type, text, usage, finishReason }] }`.
  - A implementação `MastraAgentRunner` (em `src/shared/mastra/`) chama `agent.generate(input, { abortSignal })`, com o `Agent` resolvido pelo `AgentRegistry` a partir da versão.
  - A chave de cache passa a ser o `id` da versão: imutável, nunca é invalidada; o agente sai do cache ao ser arquivado.
- **RF13** — Sucesso: grava `status: 'succeeded'`, `output`, `finish_reason`, tokens, `cost_usd` (RF15), `finished_at`, `duration_ms` e uma linha em `run_steps` por passo (`index` a partir de 0, `type: 'model'`, texto, tokens, `finish_reason`).
- **RF14** — Falha (erro do provedor, exceção, timeout): grava `status: 'failed'`, `error` (mensagem segura, RNF3), `finished_at`, `duration_ms` e tokens/passos parciais, se houver.
  - Timeout: `RUN_TIMEOUT_MS` (padrão 300.000), contado a partir de `started_at`, cancela a chamada via `AbortSignal`. Mensagem: "A execução passou do tempo limite de 5 minutos.".
- **RF15** — Custo:
  - `models.ts` ganha `pricing: { inputPerMTok, outputPerMTok }` (USD por milhão de tokens) para cada modelo permitido.
  - `cost_usd = inputTokens × inputPerMTok / 1e6 + outputTokens × outputPerMTok / 1e6`, arredondado para 6 casas e gravado na Run.
  - Mudar o preço depois não altera Runs antigas. Modelo sem preço ou sem tokens deixa `cost_usd = null`.

### Consulta e manutenção (API)

- **RF16** — `GET /agents/:id/runs?limit&offset` lista as Runs do agente, da mais nova para a mais antiga (`created_at desc`), com o total; `limit` padrão 20 (máx. 100).
  - Cada item traz: `id`, `status`, `trigger`, `version`, `inputPreview` e `outputPreview` (até 160 caracteres, sem quebras), `error`, `inputTokens`, `outputTokens`, `costUsd`, `durationMs`, `scheduledFor`, `createdAt`, `startedAt` e `finishedAt`.
  - Funciona para agente arquivado. `404` para agente inexistente.
- **RF17** — `GET /runs/:id` devolve a Run completa:
  - os campos do RF16, com `input` e `output` inteiros no lugar das prévias, mais `finishReason` e `totalTokens`;
  - `agent: { id, name }`;
  - `model` (da versão);
  - `steps` (ordenados por `index`).
  - `404` se não existir; `400` se `id` não for UUID.
- **RF18** — Datas em ISO 8601 UTC e `costUsd` como número, como no resto da API. `input`, `output` e `error` nunca contêm segredos (RNF3).
- **RF19** — Arquivar o agente não altera as Runs já criadas. As Runs `queued`/`running` de um agente arquivado terminam normalmente. Nenhuma Run nova é criada depois do arquivamento, nem manual nem por cron.
- **RF20** — Varredura de Runs órfãs, no boot e a cada 60 s (em todas as instâncias), marca como `failed` com "A execução foi interrompida (a API reiniciou ou a instância caiu).":
  - Runs `running` com `started_at` anterior a `agora − RUN_TIMEOUT_MS − 60 s`;
  - Runs `queued` com `created_at` anterior a `agora − 3 × RUN_TIMEOUT_MS`.
  - A atualização é condicional ao status, para não sobrescrever uma Run que terminou no meio da varredura.

### Web

- **RF21** — Tipos e hooks (`src/features/runs/` e extensões em `src/features/agents/`):
  - Tipos `Run`, `RunSummary`, `RunStep`, `AgentVersion` e `AgentVersionSummary`; os campos `currentVersion` e `runnable` no `Agent`.
  - Hooks `useAgentRuns(agentId, page)`, `useRun(id)`, `useCreateRun(agentId)`, `useAgentVersions(agentId, page)` e `useAgentVersion(agentId, number)`.
  - Chaves `['runs', 'list', agentId, { page }]`, `['runs', 'detail', id]` e `['agents', 'versions', agentId, …]`.
  - Criar uma Run invalida `['runs', 'list', agentId]`. Salvar o agente invalida as versões.
- **RF22** — Rotas novas, todas com título de aba e carregadas com `lazy`:
  - Detalhe com abas como links (mesmo padrão do filtro de status da 003):
    - `/agents/:id` (Configuração, o conteúdo atual da 003);
    - `/agents/:id/runs` (Execuções, `?page=`);
    - `/agents/:id/versions` (Versões, `?page=`).
  - `/agents/:id/versions/:number`: página de uma versão.
  - `/runs/:id`: página da Run.
  - Breadcrumbs: Agentes › {agente} › Execução {8 primeiros caracteres do id} e Agentes › {agente} › Versão {n}.
- **RF23** — "Executar" no detalhe:
  - Habilitado quando `runnable.manual`.
  - Senão, `aria-disabled` com tooltip e descrição para leitor de tela por motivo:
    - `archived`: "Agentes arquivados não podem ser executados.";
    - `endpoint_disabled`: "A execução manual está desligada. Ligue-a em Editar.";
    - `model_not_allowed`: "O modelo deste agente não está mais disponível. Escolha outro em Editar.";
    - `provider_key_missing`: "A chave do provedor {Anthropic|OpenAI} não está configurada na API.".
- **RF24** — Diálogo "Executar {nome}":
  - `Textarea` "Entrada (opcional)" com contador `n / 20.000` e dica "Se ficar vazio, o agente recebe: Execute sua tarefa conforme as suas instruções.".
  - Botões "Cancelar" e "Executar". Este mostra spinner e "Iniciando…" durante o envio.
  - `202` → fecha o diálogo e navega para `/runs/:id`.
  - `409`/`422` → mostra a mensagem num `Alert` dentro do diálogo e atualiza o agente (o `runnable` pode ter mudado).
  - Erro de rede mantém o texto digitado.
  - Ctrl/Cmd+Enter envia.
- **RF25** — Página da Run (`/runs/:id`):
  - Cabeçalho:
    - `Badge` de status (mapeamento do `DESIGN_SYSTEM.md`; `running` com indicador animado que respeita `prefers-reduced-motion`);
    - origem: "Manual", ou "Agendado para {data no fuso do agente}";
    - link para o agente;
    - link "Versão {n}".
  - Trilho com:
    - modelo (nome amigável);
    - criada, iniciada e terminada;
    - duração;
    - tokens de entrada/saída/total;
    - custo estimado (`Intl.NumberFormat` USD, até 4 casas; "—" se nulo).
  - Corpo:
    - Entrada (texto puro, quebras preservadas);
    - Saída (texto puro, quebras preservadas, fonte serifada de leitura);
    - erro em `Alert` destrutivo quando `failed`;
    - Passos (lista: índice, tipo, tokens, texto recolhível).
  - Enquanto `queued`/`running`, refaz a consulta a cada 2 s e para ao terminar. A mudança de status é anunciada por região `aria-live="polite"`.
  - Estados de carregando, `404` ("Execução não encontrada") e erro, nos mesmos padrões da 003.
- **RF26** — Aba Execuções:
  - Tabela (≥ 640px) / lista empilhada (< 640px) com:
    - status;
    - origem;
    - versão;
    - prévia da entrada ou do erro;
    - tokens;
    - custo;
    - duração;
    - criada (relativa, com absoluta no `title`).
  - Cada linha é um link para a Run. Paginação de 20 na URL.
  - Enquanto houver Run `queued`/`running` na página, refaz a consulta a cada 5 s.
  - Vazio: "Nenhuma execução ainda", com o botão "Executar" se `runnable.manual`.
- **RF27** — Aba Versões: lista com:
  - "Versão {n}" e `Badge` "Atual" na atual;
  - modelo;
  - data.
  - Cada item é um link para `/agents/:id/versions/:number`, que mostra as instruções no mesmo documento serifado do detalhe, o modelo e a data. É só leitura, com aviso "Versão anterior — a atual é a {n}" quando não for a atual.
- **RF28** — Salvar o formulário de edição:
  - se a resposta trouxer `currentVersion` maior que o anterior, o toast diz "Alterações salvas — versão {n} criada";
  - senão, mantém "Alterações salvas".
- **RF29** — Detalhe (Configuração) mostra "Versão {n}" no trilho, com link para a aba Versões.

## Requisitos não-funcionais

- **RNF1** — O `POST /agents/:id/runs` responde em menos de 300 ms (p95 local), sem chamar o provedor. A criação da Run e a verificação de duplicidade usam índices (ver Banco).
- **RNF2** — Os gates (`test`, `test:e2e`) nunca chamam um provedor real nem exigem chave: os testes usam um `AgentRunner` falso, injetado no módulo de teste. A chamada real só acontece no smoke manual (CA30).
- **RNF3** — Segurança:
  - chaves de provedor nunca aparecem em respostas, logs ou `runs.error`;
  - erros do provedor viram mensagens seguras por categoria:
    - autenticação: "O provedor recusou a chave configurada.";
    - limite de uso: "O provedor limitou as requisições. Tente mais tarde.";
    - indisponível: "O provedor está indisponível no momento.";
    - timeout: RF14;
    - outros: "Erro ao chamar o provedor do modelo.";
  - o detalhe técnico vai para o log do servidor, com qualquer sequência no formato de chave (`sk-…`) mascarada;
  - entradas e saídas não são logadas.
- **RNF4** — Observabilidade: log estruturado de cada transição de Run (`runId`, `agentId`, `trigger`, `status`, `durationMs`, tokens) e de cada disparo pulado ou deduplicado do cron, sem conteúdo de entrada ou saída.
- **RNF5** — Arquitetura:
  - controllers só tratam HTTP; regras no service;
  - `@mastra/*` continua restrito a `src/shared/mastra/` (o teste de arquitetura passa a cobrir `modules/runs`);
  - o módulo `runs` depende de `agents` só pelo service exportado, sem acessar as tabelas de agentes direto (exceto via repository próprio para leitura no scheduler, se documentado no plano).
- **RNF6** — Concorrência e consistência:
  - versionamento e criação de Run em transação;
  - transições de status condicionais (`UPDATE … WHERE status = 'queued'` / `'running'`), para que varredura, timeout e conclusão nunca se sobrescrevam.
- **RNF7** — Web:
  - as regras da 003 continuam valendo: acessibilidade AA, teclado, 375px sem rolagem horizontal, os dois temas e textos em pt-BR;
  - as telas novas carregam com `lazy`;
  - o bundle inicial continua ≤ 250 KB gzip (`check-bundle.mjs`);
  - o polling para quando a aba fica oculta (padrão do TanStack Query) e quando a Run termina.
- **RNF8** — Variáveis novas com padrão seguro e validadas no boot (inteiros positivos): `RUN_TIMEOUT_MS` (300000) e `RUN_MAX_CONCURRENCY` (4). A falta de chave de provedor não impede o boot.

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API (`apps/api`)      | **`modules/agents`**: o repository lê e grava a versão atual; `create`/`update` versionam (RF2); presenter com `currentVersion` e `runnable`; `GET /agents/:id/versions[/:number]` no controller interno; evento interno `agent.changed` para o scheduler. **`modules/runs`** (novo): `runs.service.ts` (criar manual, listar, detalhar), `runs.repository.ts`, `run.executor.ts` (fila em memória + concorrência + timeout), `run.scheduler.ts` (`CronJob` por agente, sync de 60 s, dedupe), `run-sweeper.ts` (RF20), `run.errors.ts`, controller interno com `POST /agents/:id/runs`, `GET /agents/:id/runs` e `GET /runs/:id`, DTOs Zod. **`shared/mastra`**: `agent-runner.ts` (interface + token), `mastra-agent-runner.ts`, `models.ts` com `pricing` e `providerOf(model)`, `provider-keys.ts` (diz se a chave de um provedor está configurada, sem expor valor), registro por versão.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Web (`apps/web`)      | `features/runs/` (tipos, api, hooks, `run-page`, `runs-table`, `run-status-badge`, `run-dialog`); `features/agents/` (abas do detalhe, `versions-page`, `version-page`, `runnable` no botão Executar, toast com versão); rotas e breadcrumbs novos; fixtures e API simulada (`src/test/mock-api.ts`) com Runs e versões, também usadas no Playwright.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Banco                 | **`agent_versions`**: `id uuid pk`, `agent_id fk → agents (cascade)`, `number int not null`, `instructions text not null`, `model text not null`, `created_at`; `unique (agent_id, number)`. **`agent_configs`**: + `current_version_id uuid not null fk → agent_versions`; − `instructions`, − `model`. **Enums** `run_status` (`queued`, `running`, `succeeded`, `failed`, `cancelled`), `run_trigger` (`manual`, `cron`), `run_step_type` (`model`, `tool_call`, `tool_result`, `error`). **`runs`**: `id uuid pk`, `agent_id fk → agents`, `agent_version_id fk → agent_versions`, `trigger`, `status`, `input text not null`, `output text`, `error text`, `finish_reason text`, `input_tokens int`, `output_tokens int`, `total_tokens int`, `cost_usd numeric(12,6)`, `scheduled_for timestamptz`, `created_at`, `started_at`, `finished_at`, `duration_ms int`; índices `(agent_id, created_at desc)`, único parcial `(agent_id, scheduled_for) where scheduled_for is not null`, parcial `(status, created_at) where status in ('queued','running')`. **`run_steps`**: `id uuid pk`, `run_id fk → runs (cascade)`, `index int`, `type`, `text text`, `input_tokens int`, `output_tokens int`, `finish_reason text`, `created_at`; `unique (run_id, index)`. **Índice** parcial em `agent_configs (cron_enabled) where cron_enabled` (previsto na 001). Migration gerada com `bun run db:generate` + passo de dados do RF3. |
| Integrações           | Anthropic e OpenAI via model router da Mastra (`agent.generate`). Nenhuma dependência nova: o agendamento usa `cron@4.4.2`, que a API já tem (D9).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Variáveis de ambiente | `RUN_TIMEOUT_MS`, `RUN_MAX_CONCURRENCY` (novas, com padrão). `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` (já no `.env.example`) passam a ser usadas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Docs                  | `BUSINESS.md`: resolver "síncrona ou assíncrona" (D1); a regra de versões passa a valer; mensagens padrão de entrada. `ARCHITECTURE.md`: módulo `runs`, executor, scheduler, varredura, `AgentRunner`, tabelas novas, variáveis. `DESIGN_SYSTEM.md`: status de execução em uso, abas por links no detalhe, diálogo de execução. `DEVELOPMENT.md`: como testar com o `AgentRunner` falso e como fazer o smoke com chave real. `.specs/001`: nota de que o versionamento substituiu a edição no lugar e de que o cron usa `CronJob` (D9).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Critérios de aceite

### Versões

- [x] **CA1** — Dado um agente novo, quando consulto `GET /agents/:id`, então `currentVersion = 1`, e `GET /agents/:id/versions` lista só a v1, marcada como atual.
- [x] **CA2** — Dado um agente na v1, quando faço `PATCH` mudando as instruções, então a resposta traz `currentVersion = 2`, e `GET /agents/:id/versions/1` ainda devolve as instruções antigas.
- [x] **CA3** — Dado um agente na v2, quando faço `PATCH` só no nome, nos triggers ou com as mesmas instruções e o mesmo modelo, então `currentVersion` continua 2 e nenhuma versão é criada.
- [x] **CA4** — Dado dois `PATCH` concorrentes que mudam instruções, quando ambos terminam, então existem as versões 2 e 3, sem número repetido nem lacuna.
- [x] **CA5** — Dado o banco com agentes criados antes da spec, quando rodo `db:migrate`, então cada agente tem a v1 com as instruções e o modelo que tinha, e o contrato de `GET /agents/:id` mantém todos os campos da 001.

### Execução manual

- [x] **CA6** — Dado um agente ativo com execução manual ligada, quando faço `POST /agents/:id/runs` com uma entrada, então recebo `202` com `status: 'queued'` em menos de 300 ms. Com o `AgentRunner` falso respondendo "ok", `GET /runs/:id` chega a `succeeded` com `output = "ok"`, tokens, `costUsd`, `durationMs`, `version = currentVersion` e um passo `model`.
- [x] **CA7** — Dado um `POST` sem `input` ou só com espaços, então `runs.input` é "Execute sua tarefa conforme as suas instruções.".
- [x] **CA8** — Dado um agente arquivado, com execução manual desligada, com modelo fora da lista ou sem chave do provedor, quando faço o `POST`, então recebo `409`/`422` com a mensagem do RF7, e nenhuma Run é criada.
- [x] **CA9** — Dado uma Run `queued`, quando o agente é editado (v2) antes de ela começar, então ela executa com as instruções da v1 e registra `version = 1`.
- [x] **CA10** — Dado um `AgentRunner` falso que lança um erro de autenticação contendo `sk-test-123`, então a Run fica `failed` com "O provedor recusou a chave configurada.", e nem a resposta nem o log contêm `sk-test-123`.
- [x] **CA11** — Dado um `AgentRunner` falso que nunca responde e `RUN_TIMEOUT_MS` baixo no teste, então a Run fica `failed` com a mensagem de timeout, e o `AbortSignal` recebido pelo runner foi abortado.
- [x] **CA12** — Dado `RUN_MAX_CONCURRENCY = 2` e 3 Runs criadas ao mesmo tempo com um runner lento, então no máximo 2 ficam `running` ao mesmo tempo, e a terceira começa quando uma termina.

### Execução automática

- [x] **CA13** — Dado um agente ativo com cron ligado, quando o disparo acontece (clock controlado no teste), então é criada uma Run `trigger: 'cron'` com `scheduledFor` do horário agendado e a entrada "Execução agendada de … ({timezone})." no fuso do agente.
- [x] **CA14** — Dado dois disparos simultâneos para o mesmo `scheduled_for` (simulando duas instâncias), então existe uma única Run.
- [x] **CA15** — Dado uma Run `running` do agente, quando o próximo disparo acontece, então nenhuma Run nova é criada e um `warn` é logado.
- [x] **CA16** — Dado um agente com cron que é arquivado, ou cujo cron é desligado ou alterado, então o job é removido ou recriado na própria instância na hora, e nas outras em até 60 s (sync testado com clock controlado).
- [x] **CA17** — Dado um agente com cron sem a chave do provedor, quando o disparo acontece, então é criada uma Run já `failed` com a mensagem de chave ausente.

### Consulta e manutenção

- [x] **CA18** — `GET /agents/:id/runs` pagina de 20 em 20, da mais nova para a mais antiga, com prévias de até 160 caracteres, e funciona para agente arquivado. `GET /runs/:id` traz entrada e saída completas, passos ordenados e `agent.name`.
- [x] **CA19** — Dado uma Run `running` com `started_at` antigo (simulando uma instância que caiu), quando a varredura roda, então ela fica `failed` com a mensagem de interrupção. Uma Run que terminou no meio da varredura mantém `succeeded`.
- [x] **CA20** — `GET /agents/:id` traz `runnable` com o motivo correto para cada caso do RF4, inclusive a ordem de precedência.

### Web

- [x] **CA21** — Dado um agente executável, quando clico em "Executar", escrevo uma entrada e confirmo, então vou para `/runs/:id`. A página mostra "Na fila" ou "Executando" e, sem recarregar, passa a "Concluída", com a saída, os tokens e o custo. O leitor de tela anuncia a mudança.
- [x] **CA22** — Dado cada motivo de `runnable`, então "Executar" fica `aria-disabled` com o texto do RF23 no tooltip e na descrição acessível.
- [x] **CA23** — Dado um `422` ao confirmar no diálogo, então a mensagem aparece num `Alert` dentro do diálogo, o texto digitado é mantido e o botão do detalhe reflete o novo `runnable` ao fechar.
- [x] **CA24** — Dado uma Run `failed`, então a página mostra o `Alert` destrutivo com o erro, sem saída.
- [x] **CA25** — A aba Execuções lista as Runs com status, origem, versão, prévia, tokens, custo, duração e data, pagina pela URL e se atualiza sozinha enquanto houver Run ativa. Vazia, mostra "Nenhuma execução ainda" com "Executar".
- [x] **CA26** — A aba Versões lista as versões com "Atual" na atual. Abrir uma versão antiga mostra as instruções dela e o aviso "Versão anterior — a atual é a {n}".
- [x] **CA27** — Salvar uma edição que muda as instruções mostra o toast "Alterações salvas — versão {n} criada", e o trilho do detalhe mostra a nova versão.
- [x] **CA28** — As telas novas passam no axe (WCAG 2.2 A/AA, sem violações sérias ou críticas) nos dois temas, funcionam só com teclado (abas, diálogo com foco preso e Esc) e não rolam na horizontal em 375px. O bundle inicial continua ≤ 250 KB gzip.

### Integração real

- [x] **CA29** — Com o Docker do projeto, `db:migrate` e a API rodando, o fluxo do CA21 funciona pela web contra a API real (proxy do Vite), com o `AgentRunner` real e sem chave: o agente aparece com "Executar" desabilitado pelo motivo `provider_key_missing`.
- [x] **CA30** — Smoke manual (fora dos gates), com `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY` no `.env`: executar um agente com o modelo mais barato da lista termina em `succeeded`, com a saída do modelo, os tokens e o custo calculado. Uma chave inválida termina em `failed`, com a mensagem de autenticação e sem a chave no log.
- [ ] Gates de `.docs/QA.md` passam (`format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build`).

## Riscos e trade-offs

- **Fila em memória (D1):**
  - Um crash perde as Runs em andamento. Elas viram `failed` pela varredura e não são refeitas.
  - Aceito para uso interno; a fila persistente fica para quando houver volume ou SLA.
- **Várias instâncias:**
  - O índice único resolve a duplicidade do cron.
  - Uma edição de agenda leva até 60 s para chegar às outras instâncias, e um disparo nesse intervalo pode usar a agenda antiga.
  - Aceito e documentado.
- **Migração das versões (RF3):**
  - Move dados de `agent_configs` e muda o repository da 001.
  - Mitigação: migration única em transação, CA5 e os e2e da 001 continuam como regressão.
- **Custo estimado:**
  - Depende de uma tabela de preços mantida à mão em `models.ts`.
  - Preço errado gera custo errado, mas o snapshot evita reescrever o histórico.
  - Os valores precisam ser conferidos nas páginas oficiais dos provedores na implementação.
- **Cron com fila cheia:**
  - Com muitos agentes no mesmo minuto, as Runs esperam em `queued`.
  - A varredura só as derruba depois de `3 × timeout`.
  - Aceitável com o volume interno.
- **Polling:**
  - A cada 2 s na página da Run e 5 s na lista, só enquanto houver Run ativa e com a aba visível.
  - SSE fica para uma spec de streaming.
- **Desvio da 001 (D9):** troca o `@nestjs/schedule` por `CronJob` direto, para manter uma única versão do `cron` entre validação e agendamento.

## Dependências

- Specs:
  - **001** (CRUD e Mastra, incluindo o adendo do `AgentRegistry`);
  - **003** (web).
- Bibliotecas: nenhuma nova. Usa `@mastra/core@1.87.0`, `cron@4.4.2` e `drizzle-orm@0.45.4` (API) e o stack da 003 (web). Rodar `check-security-dependencys` se alguma for adicionada no plano.
- Skills:
  - `implement-me`;
  - `supabase-postgres-best-practices` (schema, índices, migration de dados);
  - `claude-api` (integração com o provedor e erros);
  - na web: `shadcn`, `frontend-design`, `web-design-guidelines`, `vercel-react-best-practices` e `playwright`.

## Pendências

- ~~Valores de `pricing` de cada modelo permitido~~: conferidos em 2026-12-05 e registrados no plano (I3) e em `apps/api/src/shared/mastra/models.ts`.

## Histórico de revisões

| Data       | Mudança                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------- |
| 2026-12-05 | Criação (`create-spec`) com as decisões D1–D9 do refinamento.                                     |
| 2026-12-05 | Implementada (`implement-me`); desvios X1–X8 no plano; CA29 e CA30 verificados contra a API real. |
