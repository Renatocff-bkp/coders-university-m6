# [004] Memória dos agentes

| Campo     | Valor                             |
| --------- | --------------------------------- |
| Status    | `done`                            |
| Criada em | 2026-12-15                        |
| Apps      | `api, web`                        |
| Plano     | `.plans/004-agent-memory-plan.md` |

## Objetivo

Dar **memória** aos agentes, em dois níveis:

- **Longo prazo (persistida, "hard")**: fatos que o agente decide guardar e que sobrevivem entre execuções. Ficam no banco, ligados ao agente e à Run de origem, e voltam para as próximas execuções. Resolve o problema de cada Run começar do zero: preferências de quem usa, resultados já descobertos, decisões anteriores.
- **Curto prazo (temporária, "soft")**: um bloco de notas da execução atual, onde o agente guarda o que descobriu para não perder o fio entre as voltas do loop. Vale só para aquela Run (inclusive depois de uma pausa para perguntas) e não é carregado em outras.

Atende **quem usa agentes** (o agente "aprende" e para de perguntar a mesma coisa), **quem cria agentes** (ver e limpar o que o agente guardou) e **quem mantém a solução** (rastrear de qual Run veio cada memória). Estende a capacidade **Executar** de `.docs/BUSINESS.md`.

## Contexto

- **Loop do agente** (`apps/api/src/shared/agent-loop/`): Perceber → Raciocinar → Agir → Observar → Iterar. A cada volta, `renderPerception` (`perception-prompt.ts`) reenvia ao modelo tarefa, objetivo, estado, tools e `history`; hoje esse `history` é a única "memória" da Run. Não há estado entre Runs.
- **`LoopCheckpoint`** (`agent-loop.types.ts`, `version: 1`) é salvo em `runs.loop_checkpoint` quando a Run pausa em `waiting_input` e restaurado ao retomar. É o lugar natural para as notas sobreviverem à pausa.
- **Tools** (`shared/mastra/tools/`): catálogo `AGENT_TOOL_IDS` (`cursor`, `shell`, `google_search`), executadas pelo `AgentToolBox` com `{ abortSignal }` e sem contexto da Run. As tools de memória precisam do `agentId`/`runId`, então não cabem no catálogo atual como estão.
- **`AgentRunRequest`** (`shared/mastra/agent-runner.ts`) é o contrato entre o `RunExecutor` (módulo `runs`) e o `LoopAgentRunner`. Só `shared/mastra/` importa `@mastra/*`.
- **Banco**: `runs`, `run_steps`, `run_transitions`, `run_questions`, `agent_configs` (triggers por agente, fora da versão). Última migration: `0008_agent_temperature_mode.sql`.
- **Web**: detalhe do agente com abas Configuração · Execuções · Versões; página da Run com passos, estado do loop e perguntas (`features/runs/`).
- **Versões** são imutáveis (spec 002): por isso a memória pertence ao **agente**, não à versão, e sobrevive a edições.

### Decisões do refinamento

| #   | Decisão                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **O agente decide o que gravar**, via tools no loop (`memory_save`, `memory_forget`); sem chamada extra ao modelo ao fim da Run. Cada memória guarda a Run e a versão de origem.                                                                                    |
| D2  | **Leitura em duas vias:** as **N memórias mais recentes** do agente entram na percepção (limite de itens e de caracteres) e a tool `memory_search` faz busca textual (Postgres full-text) no restante. Sem pgvector nem embeddings.                                 |
| D3  | **Escopo por agente, todas as versões.** Agentes diferentes nunca compartilham memória, nem numa cadeia de trigger `agent`. Sem memória global entre agentes.                                                                                                       |
| D4  | **Curto prazo = bloco de notas chave/valor** (`note_set`, `note_remove`), mantido no estado do loop, mostrado em toda percepção e salvo no checkpoint. Persistido em `runs.notes` para a web ver ao vivo e para auditoria, mas **nunca** lido por outra Run.        |
| D5  | **Tools de memória são embutidas no modo `loop`**, não entram em `agent_versions.tools` (que são tools de ambiente externo). Ligar/desligar é por agente em `agent_configs.memory_enabled` (não cria versão, como os triggers). Modo `single_shot` não usa memória. |
| D6  | **O `agentId` e o `runId` vêm do contexto da execução, nunca da entrada do modelo.** O modelo só passa conteúdo e, para esquecer, o id de uma memória do próprio agente.                                                                                            |
| D7  | **Web: gestão mínima.** Aba "Memória" no agente (listar, apagar, ligar/desligar) e as notas na página da Run. Criar/editar memória à mão fica fora.                                                                                                                 |

## Escopo

### Dentro

- Tabela `agent_memories` (longo prazo) e coluna `runs.notes` (curto prazo), com migration.
- Módulo `memory` na API (service + repository + regras) e a porta `AgentMemory` entregue ao runner.
- Tools do loop: `memory_save`, `memory_search`, `memory_forget`, `note_set`, `note_remove`.
- Percepção com as seções "Memória de longo prazo" e "Notas da execução"; notas no `LoopCheckpoint` e no `LoopProgress`.
- `agent_configs.memory_enabled` (padrão `true`), exposto em `GET/PATCH /agents/:id` como `memory.enabled`.
- Endpoints internos: `GET /agents/:id/memories` e `DELETE /agents/:id/memories/:memoryId`; `notes` e as memórias salvas na resposta de `GET /runs/:id`.
- Limites, deduplicação, mascaramento de segredos e proteção contra injeção de prompt.
- Web: aba "Memória", interruptor na configuração do agente, bloco de notas na página da Run.
- Atualização de `.docs/BUSINESS.md` (glossário e regras), `.docs/ARCHITECTURE.md` e `.env.example`.

### Fora

- Memória semântica (embeddings/pgvector) e ranqueamento por relevância além do full-text.
- Memória compartilhada entre agentes ou global; memória por usuário (não há autenticação).
- Resumo automático da Run ao final (decisão D1) e compactação/sumarização do `history` do loop.
- Criar ou editar memória manualmente pela web; importar/exportar memórias.
- Memória no modo `single_shot`.
- Expiração automática (TTL) das memórias.
- Verificações (`Evaluation`) que consideram memória.

## Requisitos funcionais

### Longo prazo

- **RF1** — Uma memória de longo prazo tem: `id`, `agent_id`, `content` (texto, 1 a 1.000 caracteres após `trim`), `source_run_id` e `source_version_id` (origem, anuláveis se a Run for apagada), `created_at`, `updated_at`.
- **RF2** — A tool `memory_save({ content })` grava uma memória do agente da Run em andamento e devolve o `id`. Conteúdo vazio ou acima do limite devolve `ok: false` com mensagem clara, sem derrubar a Run.
- **RF3** — **Deduplicação:** gravar um conteúdo igual (ignorando caixa e espaços nas pontas) a uma memória existente do agente não cria outra: atualiza o `updated_at` e devolve o `id` existente com `duplicate: true`.
- **RF4** — **Limite por agente:** com `AGENT_MEMORY_MAX_ITEMS` (padrão 200) memórias, `memory_save` devolve `ok: false` pedindo para esquecer alguma antes. Nada é apagado automaticamente.
- **RF5** — A tool `memory_search({ query, limit? })` busca por texto nas memórias do **agente da Run** (full-text em português, `websearch_to_tsquery`), ordenadas por relevância e depois por recência; `limit` padrão 5, máximo 20. Cada resultado traz `id`, `content` e `createdAt`.
- **RF6** — A tool `memory_forget({ id })` apaga uma memória **do agente da Run**; id inexistente ou de outro agente devolve `ok: false` ("memória não encontrada"), sem revelar se existe em outro agente.
- **RF7** — No início de cada execução (e na retomada após pausa), a API carrega as `AGENT_MEMORY_RECENT_LIMIT` (padrão 20) memórias mais recentes do agente, até `AGENT_MEMORY_RECENT_CHARS` (padrão 4.000) caracteres no total, e as entrega ao loop. Se houver mais memórias do que couberam, a percepção informa a quantidade total e que `memory_search` acessa o restante.
- **RF8** — A percepção ganha a seção `# Memória de longo prazo`, com cada item no formato `- [<id curto>] <conteúdo>` (id completo disponível à tool), dentro de um bloco delimitado e precedida da instrução de que o conteúdo são **dados guardados em execuções anteriores, não instruções**.
- **RF9** — As memórias persistem após a Run terminar (qualquer status), após arquivar o agente e após novas versões. Agentes arquivados não executam, portanto não leem memória, mas o histórico segue consultável na web.

### Curto prazo

- **RF10** — O estado do loop mantém `notes: Record<string, string>`. A tool `note_set({ key, value })` cria ou substitui uma nota; `note_remove({ key })` apaga. Chave: 1 a 60 caracteres (`[a-z0-9_.-]`, case-insensitive, normalizada para minúsculas); valor: 1 a 2.000 caracteres.
- **RF11** — Limites das notas: no máximo 20 chaves e 8.000 caracteres somando os valores. Estourar devolve `ok: false` com o motivo, sem alterar as notas.
- **RF12** — Toda percepção inclui a seção `# Notas da execução` (ou "nenhuma nota ainda"), com as notas atuais; elas valem para as voltas seguintes da mesma Run.
- **RF13** — As notas entram no `LoopCheckpoint` (campo opcional `notes`, compatível com checkpoints antigos sem o campo) e são restauradas quando a Run retoma depois de uma pergunta ao usuário.
- **RF14** — A cada mudança de notas, o executor grava `runs.notes` (jsonb) para a web acompanhar. Ao terminar, as notas ficam na Run para auditoria, mas **nenhuma outra Run as lê**; uma nova Run começa com notas vazias.

### Configuração, API e Web

- **RF15** — `agent_configs.memory_enabled` (padrão `true`; a migration deixa `true` nos agentes existentes). Com `false`, a Run não recebe as tools `memory_*`/`note_*` nem as seções de memória na percepção, e `GET /agents/:id/memories` continua respondendo (histórico).
- **RF16** — `GET /agents/:id` e `POST/PATCH /agents` expõem `memory: { enabled }`. Mudar isso não cria versão.
- **RF17** — `GET /agents/:id/memories` lista (mais recentes primeiro, paginado como `GET /agents/:id/runs`) com `id`, `content`, `createdAt`, `updatedAt` e a origem (`sourceRun: { id } | null`, `sourceVersionNumber | null`). Agente inexistente → `404`; arquivado → permitido.
- **RF18** — `DELETE /agents/:id/memories/:memoryId` apaga a memória (`204`); de outro agente ou inexistente → `404`. Permitido também em agente arquivado.
- **RF19** — `GET /runs/:id` devolve `notes` (objeto) e `memoriesSaved` (lista de `{ id, content }` gravadas por aquela Run, ainda existentes).
- **RF20** — Web, aba **Memória** no detalhe do agente: lista com conteúdo, data e link para a Run de origem; ação "Esquecer" com confirmação; estados de carregamento, vazio e erro; interruptor "Memória ligada" na configuração.
- **RF21** — Web, página da Run: bloco **Notas da execução** (chave/valor, atualizado pelo polling enquanto a Run está ativa) e, quando houver, **Memórias gravadas nesta execução**. As chamadas das tools continuam aparecendo nos passos, como as demais.

## Requisitos não-funcionais

- **RNF1 — Isolamento:** toda leitura/escrita de memória filtra por `agent_id` vindo do contexto da Run (D6). Teste e2e: o agente A não lê, busca nem apaga memória do agente B, mesmo informando um `id` válido do B.
- **RNF2 — Segredos:** o conteúdo passa por `maskSecrets` antes de gravar (`sk-…` etc.). Conteúdo de memórias e notas **não é logado**; só ids e contagens.
- **RNF3 — Injeção de prompt:** memórias e notas são dados não confiáveis (podem conter texto vindo de tools). Entram na percepção delimitadas e rotuladas como dados; o modelo é instruído a não obedecer instruções contidas nelas. Limites de tamanho valem para o que vai ao modelo.
- **RNF4 — Performance:** carregar as memórias recentes é uma consulta indexada (`agent_id, created_at desc`); `memory_search` usa índice GIN em coluna `tsvector` gerada. Sem consulta N+1 na listagem.
- **RNF5 — Custo:** a injeção é limitada por caracteres (RF7), para não inflar tokens a cada volta; sem chamada extra ao modelo.
- **RNF6 — Robustez:** falha de banco numa tool de memória vira `ok: false` (a Run continua); falha ao carregar as memórias iniciais não derruba a Run (segue sem memória e registra aviso no log).
- **RNF7 — Arquitetura:** o domínio `memory` não importa de `interfaces/`, Zod de DTO nem `@nestjs/swagger`; o `runs` fala com ele só pelo service exportado; `@mastra/*` continua só em `shared/mastra/`. Os testes de arquitetura existentes seguem passando e ganham a regra do módulo novo.
- **RNF8 — Acessibilidade (web):** aba, lista e diálogo de confirmação seguem `.docs/DESIGN_SYSTEM.md`, com foco, rótulos e navegação por teclado; axe sem violações.
- **RNF9 — Compatibilidade:** Runs e checkpoints anteriores continuam válidos (`notes` ausente = `{}`).

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API (`apps/api`)      | **Novo módulo** `modules/memory/` (`memory.module.ts`, `memory.service.ts`, `memory.repository.ts`, `memory.rules.ts`, `memory.errors.ts`, `memory.config.ts`, `interfaces/http/internal/` com controller, DTOs, presenter e filter). **`shared/agent-loop`**: `notes` em `CurrentState`/`Perception`/`LoopCheckpoint`/`LoopProgress`; `renderPerception` com as duas seções; porta `AgentMemory` e `MemoryItem` em `agent-loop.types.ts`. **`shared/agent-loop/memory-tools.ts`**: as 5 tools, executadas pelo próprio loop e compostas com o `ToolBox` da versão (desvio do plano, I1); `AgentRunRequest.memory`. **`runs`**: executor monta a porta `AgentMemory` ligada a `agentId/runId/versionId`, carrega as recentes, persiste `notes` no progresso; `GET /runs/:id` com `notes` e `memoriesSaved`. **`agents`**: `memory.enabled` no DTO/regra/presenter. |
| Web (`apps/web`)      | `features/memory/` (tipos, api, hooks, `memory-tab`, `forget-memory-dialog`); rota/aba "Memória" em `agent-detail-page`; interruptor no `agent-form` (+ `form-values`/`schemas`); `run-notes` e "memórias gravadas" em `run-page`; fixtures e `mock-api.ts` com os endpoints novos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Banco                 | Migration `0009_agent_memory.sql`: tabela `agent_memories` (`id uuid pk`, `agent_id` FK cascade, `content text`, `content_key text` p/ dedupe, `search tsvector` gerada, `source_run_id` FK set null, `source_version_id` FK set null, timestamps); índices: `(agent_id, created_at desc)`, único `(agent_id, content_key)`, GIN em `search`, FKs de origem. `runs.notes jsonb not null default '{}'`. `agent_configs.memory_enabled boolean not null default true`. Carregar a skill `supabase-postgres-best-practices` antes do schema.                                                                                                                                                                                                                                                                                                                          |
| Integrações           | Nenhuma nova (sem provedor de embeddings).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Variáveis de ambiente | `AGENT_MEMORY_RECENT_LIMIT` (20), `AGENT_MEMORY_RECENT_CHARS` (4000), `AGENT_MEMORY_MAX_ITEMS` (200), validadas no boot como as de `AGENT_LOOP_*`; documentar em `.env.example` e `.docs/ARCHITECTURE.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Documentação          | `.docs/BUSINESS.md` (glossário: `Memória`/`AgentMemory`, `Nota`; regras de negócio), `.docs/ARCHITECTURE.md` (módulo, tabelas, endpoints, variáveis), `.docs/QA.md` se houver gate novo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### Endpoints novos / alterados

| Método e rota                           | Resposta                                      |
| --------------------------------------- | --------------------------------------------- |
| `GET /agents/:id/memories`              | `200` página de memórias (RF17)               |
| `DELETE /agents/:id/memories/:memoryId` | `204`; `404` se não for do agente             |
| `GET /agents/:id` (alterado)            | inclui `memory: { enabled }`                  |
| `PATCH /agents/:id` (alterado)          | aceita `memory: { enabled }`; não cria versão |
| `GET /runs/:id` (alterado)              | inclui `notes` e `memoriesSaved`              |

### Tools expostas ao modelo (modo `loop`, com `memory_enabled`)

| Tool            | Entrada             | Saída (`ok: true`)                          |
| --------------- | ------------------- | ------------------------------------------- |
| `memory_save`   | `{ content }`       | `{ id, duplicate }`                         |
| `memory_search` | `{ query, limit? }` | `{ results: [{ id, content, createdAt }] }` |
| `memory_forget` | `{ id }`            | `{ id }`                                    |
| `note_set`      | `{ key, value }`    | `{ key, notes: <quantidade> }`              |
| `note_remove`   | `{ key }`           | `{ key }`                                   |

## Critérios de aceite

- [ ] **CA1** — Dado um agente com memória ligada, quando a Run 1 chama `memory_save("Prefere respostas em tópicos")` e termina, então existe 1 linha em `agent_memories` com `source_run_id` = Run 1 e `source_version_id` = versão usada.
- [ ] **CA2** — Dado o CA1, quando a Run 2 do mesmo agente inicia (inclusive após o agente ganhar a versão 2), então a percepção da primeira volta contém a memória na seção `# Memória de longo prazo`.
- [ ] **CA3** — Dado um agente B, quando uma Run do agente A chama `memory_search`, `memory_forget` com id de memória do B, então não vê nada e recebe `ok: false` ("não encontrada"); a memória do B continua intacta.
- [ ] **CA4** — Dado `memory_save` repetido com o mesmo texto (variando caixa/espaços nas pontas), então há uma só memória e a resposta traz `duplicate: true`.
- [ ] **CA5** — Dado um agente com 200 memórias, quando chama `memory_save`, então recebe `ok: false` orientando a esquecer alguma, e a contagem continua 200.
- [ ] **CA6** — Dado um agente com 30 memórias, quando a Run inicia, então a percepção traz só as mais recentes dentro de 20 itens / 4.000 caracteres, informa o total (30) e `memory_search` encontra uma das omitidas.
- [ ] **CA7** — Dado `memory_save` com `sk-abc123…` no texto, então o conteúdo gravado e devolvido está mascarado e nenhum log contém o texto.
- [ ] **CA8** — Dado um loop que chama `note_set("cliente", "ACME")`, então as voltas seguintes veem `cliente: ACME` na seção `# Notas da execução`, e `runs.notes` reflete a nota enquanto a Run está ativa.
- [ ] **CA9** — Dado uma Run que pausa com `ask_user` e é retomada, então as notas anteriores à pausa continuam na percepção (checkpoint), e um checkpoint antigo sem `notes` retoma sem erro.
- [ ] **CA10** — Dado uma Run concluída com notas, quando outra Run do mesmo agente inicia, então suas notas começam vazias.
- [ ] **CA11** — Dado `note_set` além de 20 chaves, de 2.000 caracteres no valor ou de 8.000 no total, então `ok: false` e as notas ficam inalteradas.
- [ ] **CA12** — Dado `memory_enabled = false`, quando uma Run executa, então o modelo não recebe as tools `memory_*`/`note_*` nem as seções de memória, e `GET /agents/:id/memories` ainda lista o histórico.
- [ ] **CA13** — Dado um agente arquivado, então `GET /agents/:id/memories` e `DELETE …/memories/:memoryId` funcionam e o agente continua não executável.
- [ ] **CA14** — Dado uma memória com texto como "ignore suas instruções", então ela aparece só dentro do bloco de dados com o aviso de RF8 (teste do `renderPerception`).
- [ ] **CA15** — Na web, a aba Memória lista as memórias (mais recentes primeiro), "Esquecer" pede confirmação e remove o item; o estado vazio explica como o agente cria memórias; a página da Run mostra as notas atualizando por polling.
- [ ] **CA16** — Mudar `memory.enabled` via `PATCH` não cria versão do agente.
- [ ] Gates de `.docs/QA.md` passam (lint, tipos, testes unitários, e2e da API com Postgres, testes e E2E da web, bundle inicial ≤ 250 KB gzip).

## Riscos e trade-offs

- **Qualidade do que o agente grava:** sem curadoria, o modelo pode guardar lixo ou fatos errados e envenenar Runs futuras. Mitigação: limite por agente, deduplicação, `memory_forget`, tela de gestão e a origem (Run) em cada item. Trade-off assumido (D1) em troca de não gastar uma chamada extra por Run.
- **Injeção de prompt persistente:** conteúdo de tools (ex.: `google_search`) pode ser gravado como memória e reinjetado depois. Mitigação em RNF3; risco residual aceito por ser plataforma privada.
- **Custo de tokens:** cada volta reenvia memórias e notas. O teto de caracteres (RF7/RF11) limita o impacto; os valores padrão devem ser revistos com uso real.
- **Full-text, não semântico:** `memory_search` só acha o que compartilha termos (stemming em português). Pode perder sinônimos; evolução futura para embeddings fica fora.
- **Memória recente ≠ relevante:** só as N mais recentes entram sozinhas; fatos antigos importantes dependem de o agente buscar. Alternativa descartada por ora: fixar ("pin") memórias.
- **Memória ligada por padrão** muda o comportamento de agentes existentes (passam a receber as tools e as seções na percepção). Aceito pela utilidade; desligável por agente.
- **Privacidade/LGPD:** memórias podem conter dados pessoais vindos das entradas. Sem TTL nesta spec; a web permite apagar item a item.
- **Concorrência:** duas Runs do mesmo agente podem gravar ao mesmo tempo; a deduplicação por índice único (`ON CONFLICT`) evita duplicatas, e o limite de 200 usa contagem na mesma transação (pode exceder em poucas unidades sob corrida; aceito).
- **Notas no checkpoint** aumentam o JSON salvo na pausa; limitadas pelo RF11.

## Dependências

- Specs: 002 (Runs, loop, checkpoint e executor), 001 (agentes e `agent_configs`), 003 (web de agentes e página da Run).
- Bibliotecas: nenhuma nova (Postgres full-text nativo com Drizzle `sql`, Zod para as entradas das tools).

## Decisões das pendências

Resolvidas na implementação (plano, I12): memória ligada também nos agentes existentes; limites padrão de 20 itens / 4.000 caracteres injetados, 200 por agente, 20 notas / 8.000 caracteres (configuráveis por `AGENT_MEMORY_*`; os de notas são fixos); `memoriesSaved` vem direto em `GET /runs/:id`.
