# [006] Cache em duas camadas no harness dos agentes

| Campo     | Valor                                    |
| --------- | ---------------------------------------- |
| Status    | `approved`                               |
| Criada em | 2026-12-16                               |
| Apps      | `api`                                    |
| Plano     | `.plans/006-agent-harness-cache-plan.md` |

## Objetivo

Evitar chamadas repetidas e pagas ao provedor quando o harness recebe o mesmo input. Esta spec cria um **componente de cache genérico em duas camadas**, Redis em memória (L1) e Postgres em storage (L2), e o aplica ao primeiro caso de uso: o **embedding da consulta** da base de conhecimento. Hoje cada chamada da tool `knowledge_search` e de `POST /knowledge/search` gera um embedding novo na OpenAI, mesmo quando a consulta é idêntica a uma anterior.

O componente nasce genérico (porta `CACHE`, namespaces por tipo) para que as próximas specs cacheiem a busca no Pinecone e as respostas do LLM sem refazer a base.

Perfis atendidos (ver `.docs/BUSINESS.md`):

- **Quem usa agentes**: buscas repetidas respondem mais rápido.
- **Quem mantém a solução**: menos custo e menos exposição a limites do provedor de embeddings; status e limpeza do cache por endpoint.

## Contexto

- **Busca na base de conhecimento (spec 005)**: `KnowledgeService.searchIn` (`apps/api/src/modules/knowledge/knowledge.service.ts`) chama `this.embedder.embed([query], signal)` e depois `VectorStore.query` em cada namespace das coleções. O mesmo `searchIn` atende a tool `knowledge_search` (porta `KnowledgeSearch` de `forVersion`) e `POST /knowledge/search`. É o único ponto que gera embedding de consulta.
- **Embedder**: porta `Embedder` (token `EMBEDDER`) em `shared/knowledge/knowledge-ports.ts`; implementação real `MastraEmbedder` (`shared/mastra/mastra-embedder.ts`, modelo de `KNOWLEDGE_EMBEDDING_MODEL`, 1536 dimensões). Também é usado pelo `IngestionPipeline`, que **não** entra nesta spec: a ingestão já deduplica por `content_hash` e guarda o embedding de cada trecho em `knowledge_chunks.embedding`.
- **Infra local**: `docker-compose.yml` sobe Postgres 17 e Pinecone Local. Não há Redis.
- **Banco**: Drizzle, schema em `shared/database/schema.ts`, migrations em `/migrations`.
- **Convenções**: infraestrutura transversal fica em `shared/` atrás de uma porta com token (como `EMBEDDER`, `VECTOR_STORE`); testes trocam por fakes com `overrideProvider`; config validada no boot (como `runs.config.ts`, `memory.config.ts`); `apps/api/AGENTS.md` pede checar os pacotes first-party do Nest antes de adicionar uma lib (`@nestjs/cache-manager`).

## Escopo

### Dentro

- Componente genérico `shared/cache/`: porta `Cache` (token `CACHE`), camada L1 Redis, camada L2 Postgres, composição read-through, chaves por hash, TTL por camada, degradação quando uma camada falha.
- Tabela `cache_entries` no Postgres (L2) e migration.
- Redis no `docker-compose.yml` (versão fixa) e no `bun run infra:up`.
- Cache do **embedding da consulta** em `KnowledgeService.searchIn` (namespace `embedding.query`), cobrindo a tool `knowledge_search` e `POST /knowledge/search`.
- Endpoints internos de operação: `GET /cache/status` e `DELETE /cache`.
- Variáveis de ambiente novas, validadas no boot, e `.env.example`.
- Atualização de `.docs/ARCHITECTURE.md`, `.docs/DEVELOPMENT.md` e `.docs/BUSINESS.md` (tabela, módulo, infra, variáveis, regra de negócio).

### Fora

- Cache do embedding dos trechos na ingestão.
- Cache do resultado da busca no Pinecone (`VectorStore.query`) — próxima spec (precisa de invalidação por coleção na ingestão/exclusão).
- Cache de respostas do LLM (single shot e voltas do loop/`MastraReasoner`) — próxima spec (ver Pendências para o que já foi decidido).
- Cache semântico (por similaridade); só casamento exato.
- Tela na `apps/web` (status, botão de limpar).
- Varredura periódica de entradas vencidas no Postgres.
- Aquecimento (pré-carga) do cache e deduplicação de chamadas simultâneas (single-flight).

## Requisitos funcionais

- **RF1 — Porta `Cache`** — `shared/cache/cache-port.ts` define uma porta neutra (sem Nest, Redis ou Drizzle), com token `CACHE`:
  - `get<T>(namespace, key): Promise<CacheHit<T> | null>` — `CacheHit` traz `value` e `layer` (`'l1' | 'l2'`).
  - `set<T>(namespace, key, value): Promise<void>`.
  - `getOrSet<T>(namespace, key, produce: () => Promise<T>): Promise<{ value: T; source: 'l1' | 'l2' | 'origin' }>`.
  - `clear(namespace?): Promise<ClearResult>` (sem namespace: tudo).
  - `status(): Promise<CacheStatus>`.
  - `key` é um objeto/array serializável; a porta calcula a chave final (RF3). Valores são JSON.
- **RF2 — Leitura em camadas (read-through)** — `getOrSet` consulta L1 (Redis); em miss, L2 (Postgres); em miss, chama `produce` (origem). Um hit em L2 **repopula** L1. Um valor vindo da origem é gravado nas duas camadas. Falha de `produce` não grava nada e propaga o erro original.
- **RF3 — Chave exata e normalizada** — chave final = `sha256` de um JSON canônico com `[CACHE_SCHEMA_VERSION, namespace, ...key]`. Para `embedding.query`, `key = [model, dimensions, textoNormalizado]`, onde a normalização é `trim` + espaços em branco colapsados em um (sem mudar maiúsculas/minúsculas nem acentos). No Redis a chave é `${CACHE_KEY_PREFIX}${namespace}:${hash}`. Trocar o modelo de embeddings muda a chave e, portanto, invalida naturalmente.
- **RF4 — TTL por camada** — L1 expira em `CACHE_L1_TTL_SECONDS` (padrão 86400, 24 h) via `EX` do Redis; L2 grava `expires_at = now() + CACHE_L2_TTL_SECONDS` (padrão 2592000, 30 dias). Ao repopular L1 a partir de L2, o TTL de L1 é o menor entre `CACHE_L1_TTL_SECONDS` e o tempo restante em L2. Leitura em L2 ignora linhas vencidas e apaga a linha vencida lida (remoção preguiçosa).
- **RF5 — Degradação** — Redis ausente (`REDIS_URL` vazio), fora do ar ou lento (acima de `CACHE_REDIS_TIMEOUT_MS`, padrão 200 ms): o cache opera só com L2, registra um aviso (`cache.l1_unavailable`, no máximo uma vez por minuto) e **nunca** falha a busca nem a Run. Falha do Postgres na L2: idem, vai direto à origem (`cache.l2_unavailable`). Com `CACHE_ENABLED=false`, `getOrSet` sempre chama a origem e não grava.
- **RF6 — Embedding da consulta cacheado** — `KnowledgeService.searchIn` troca `this.embedder.embed([query], signal)` por `cache.getOrSet('embedding.query', [embedder.model, embedder.dimensions, normalizar(query)], () => embedder.embed([query], signal))`, guardando só o vetor. O resultado da busca (trechos, ordem, scores) é idêntico com ou sem cache. A verificação `embedder.configured()` continua antes da busca (sem chave, nem cache hit responde: mantém o comportamento da spec 005).
- **RF7 — Valor validado** — um valor lido do cache que não for um vetor numérico com `dimensions` posições é tratado como miss, apagado das duas camadas e regenerado na origem.
- **RF8 — `GET /cache/status`** — responde `200` com:
  ```json
  {
    "enabled": true,
    "l1": { "configured": true, "reachable": true },
    "l2": { "reachable": true },
    "namespaces": [
      {
        "namespace": "embedding.query",
        "l2Entries": 42,
        "hits": { "l1": 10, "l2": 3 },
        "misses": 5
      }
    ],
    "since": "2026-12-16T12:00:00.000Z"
  }
  ```
  `l2Entries` conta linhas não vencidas no Postgres; `hits`/`misses` são contadores **desta instância** desde `since` (boot ou última limpeza dos contadores). Nunca devolve chaves, textos nem vetores.
- **RF9 — `DELETE /cache`** — query opcional `namespace` (validada contra os namespaces conhecidos, `400` com `issues` se desconhecido). Apaga as entradas do namespace (ou todas) no Redis (por `SCAN` + `UNLINK` no prefixo, nunca `FLUSHDB`) e no Postgres, zera os contadores do namespace e responde `200` com `{ "l1Deleted": n | null, "l2Deleted": n }` (`null` quando L1 indisponível).
- **RF10 — Namespaces registrados** — os namespaces válidos ficam numa lista fechada em `shared/cache/cache-namespaces.ts` (nesta spec só `embedding.query`), usada pela validação do `DELETE` e pelo status.

## Requisitos não-funcionais

- **RNF1 — Desempenho** — hit em L1 adiciona no máximo ~5 ms à busca (local); hit em L2 é uma consulta por chave primária. Um miss adiciona no máximo uma leitura em cada camada antes da origem; a gravação nas camadas após a origem não bloqueia a resposta além do necessário (pode ser `await` em paralelo L1+L2, com erros só logados).
- **RNF2 — Privacidade** — o texto da consulta **não** é gravado em nenhuma camada nem logado: só o hash entra na chave. Logs do cache trazem namespace, camada e categoria do erro, nunca chave, valor, URL com senha do Redis ou mensagem bruta do driver (`maskSecrets`).
- **RNF3 — Isolamento de dependências** — só `src/shared/cache/` importa o cliente Redis. Teste de arquitetura (no padrão de `knowledge.architecture.spec.ts`) garante isso e que o módulo `knowledge` dependa só da porta `CACHE`.
- **RNF4 — Biblioteca** — avaliar primeiro `@nestjs/cache-manager` (exigência de `apps/api/AGENTS.md`); se ele não atender TTL diferente por camada, repopulação com TTL restante, degradação por camada e limpeza por namespace, usar porta própria com o cliente oficial `redis` (node-redis). A decisão e o motivo vão no plano. Versões exatas.
- **RNF5 — Testes sem rede** — unitários com camadas falsas (L1 em memória, L1 que lança/expira o timeout, L2 em memória); e2e com a L2 real no Postgres de teste e **sem** `REDIS_URL` (L1 desligada), além de um caso com L1 falsa via `overrideProvider`. Nenhum teste chama provedor real (embedder continua o `HashingEmbedder` de teste, com contador de chamadas).
- **RNF6 — Observabilidade** — eventos de log estruturados: `cache.hit` (debug, namespace + camada), `cache.miss` (debug), `cache.l1_unavailable` / `cache.l2_unavailable` (warn, com throttle), `cache.invalid_value` (warn), `cache.cleared` (info, namespace + contagens).
- **RNF7 — Boot** — a API sobe sem Redis. Variáveis inválidas (TTL não positivo, URL malformada) falham no boot com mensagem clara, como as demais configs.

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API (`apps/api`)      | Novo `src/shared/cache/`: `cache-port.ts` (porta, tipos, token `CACHE`), `cache-namespaces.ts`, `cache-key.ts` (JSON canônico + sha256 + normalização), `redis-cache-layer.ts` (L1), `postgres-cache-layer.ts` (L2), `layered-cache.ts` (composição, contadores, degradação), `in-memory-cache-layer.ts` (testes), `cache.config.ts`, `cache.module.ts` (global). `KnowledgeService.searchIn` usa `CACHE` (RF6). Novo `src/modules/cache/interfaces/http/internal/` com controller, DTOs Zod, presenter, filter: `GET /cache/status`, `DELETE /cache?namespace=`. OpenAPI em `/internal/docs`. `app.module.ts` importa `CacheModule`. |
| Web (`apps/web`)      | Nenhuma.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Banco                 | Tabela `cache_entries`: `namespace text not null`, `key_hash text not null` (hex sha256), `value jsonb not null`, `expires_at timestamptz not null`, `created_at timestamptz not null default now()`; PK `(namespace, key_hash)`; índice `(namespace, expires_at)` para contagem/limpeza. Gravação com `INSERT ... ON CONFLICT (namespace, key_hash) DO UPDATE` (renova valor e `expires_at`). Migration gerada pelo drizzle-kit. Carregar `supabase-postgres-best-practices`.                                                                                                                                                        |
| Integrações           | Redis (novo, local via Docker). OpenAI (embeddings) passa a ser chamada só em miss.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Infra                 | `docker-compose.yml`: serviço `redis` com imagem de versão fixa (ex.: `redis:8.2-alpine`), porta `6379`, `--maxmemory 256mb --maxmemory-policy allkeys-lru`, sem persistência (é cache). `infra:up` passa a subir os três serviços.                                                                                                                                                                                                                                                                                                                                                                                                   |
| Variáveis de ambiente | `CACHE_ENABLED` (`true`), `REDIS_URL` (`redis://localhost:6379`; vazio = sem L1), `CACHE_KEY_PREFIX` (`cu6:`), `CACHE_L1_TTL_SECONDS` (`86400`), `CACHE_L2_TTL_SECONDS` (`2592000`), `CACHE_REDIS_TIMEOUT_MS` (`200`). Atualizar `.env.example` e a tabela de `.docs/ARCHITECTURE.md`.                                                                                                                                                                                                                                                                                                                                                |
| Docs                  | `ARCHITECTURE.md` (stack, `shared/cache`, `modules/cache`, tabela `cache_entries`, infra, variáveis, princípio do cache); `DEVELOPMENT.md` (setup com Redis, fakes de cache nos testes); `BUSINESS.md` (regra: consultas idênticas reaproveitam o embedding; o texto da consulta não é guardado).                                                                                                                                                                                                                                                                                                                                     |

## Critérios de aceite

- [ ] **CA1** — Dada uma coleção com documentos `ready`, quando `POST /knowledge/search` é chamado duas vezes com a mesma consulta, então o embedder é chamado **uma** vez e as duas respostas têm os mesmos trechos, na mesma ordem e com os mesmos scores.
- [ ] **CA2** — Dadas as consultas `"  política de férias "` e `"política   de férias"`, quando buscadas em sequência, então a segunda é hit (normalização de espaços); já `"Política de férias"` é miss (maiúsculas contam).
- [ ] **CA3** — Dado um agente com `knowledge_search` ligada, quando duas Runs fazem a mesma consulta pela tool, então o embedder é chamado uma vez e a segunda Run recebe os mesmos trechos.
- [ ] **CA4** — Dado um hit só em L2 (L1 vazia), quando a consulta é feita, então o valor vem do Postgres, é regravado no Redis com TTL ≤ tempo restante em L2, e a consulta seguinte é hit em L1.
- [ ] **CA5** — Dado `REDIS_URL` vazio ou Redis fora do ar, quando a busca é feita, então ela responde normalmente usando só L2/origem, `GET /cache/status` mostra `l1.reachable = false` e é registrado no máximo um aviso `cache.l1_unavailable` por minuto.
- [ ] **CA6** — Dado o Postgres da L2 falhando na leitura do cache, quando a busca é feita, então ela responde chamando a origem, sem erro para o cliente.
- [ ] **CA7** — Dado `CACHE_ENABLED=false`, quando a mesma consulta é feita duas vezes, então o embedder é chamado duas vezes e nada é gravado em `cache_entries`.
- [ ] **CA8** — Dada uma linha vencida em `cache_entries`, quando a consulta correspondente é feita, então é miss, a origem é chamada e a linha é substituída com novo `expires_at`.
- [ ] **CA9** — Dado `KNOWLEDGE_EMBEDDING_MODEL` alterado, quando uma consulta já cacheada é feita, então é miss (o modelo faz parte da chave).
- [ ] **CA10** — Dado um valor corrompido no cache (dimensões erradas), quando lido, então é tratado como miss, apagado das duas camadas e regenerado.
- [ ] **CA11** — `GET /cache/status` responde `200` com o formato de RF8, contadores coerentes com os hits/misses feitos, e sem chaves, textos ou vetores.
- [ ] **CA12** — `DELETE /cache?namespace=embedding.query` apaga as entradas do namespace nas duas camadas e a próxima consulta é miss; `DELETE /cache?namespace=foo` responde `400` com `issues`; `DELETE /cache` sem namespace apaga tudo do prefixo e não toca chaves fora de `CACHE_KEY_PREFIX` no Redis.
- [ ] **CA13** — Em nenhuma camada nem nos logs aparece o texto da consulta (verificado em teste: `cache_entries` e chaves Redis só têm hash).
- [ ] **CA14** — Sem a chave da OpenAI, a busca continua respondendo o erro da spec 005 (`missingKey`), mesmo que a consulta esteja no cache.
- [ ] **CA15** — Teste de arquitetura garante que só `src/shared/cache/` importa o cliente Redis e que o módulo `knowledge` depende só da porta `CACHE`.
- [ ] **CA16** — A API sobe sem o serviço Redis no ar; `bun run infra:up` sobe Postgres, Pinecone Local e Redis.
- [ ] Gates de `.docs/QA.md` passam

## Riscos e trade-offs

- **Hit rate baixo no início**: consultas da tool são geradas pelo modelo e variam; o ganho real aparece em consultas recorrentes (agentes de cron, perguntas comuns, testes em `/rag`). Os contadores de RF8 medem isso antes de investir nas próximas camadas.
- **Duas camadas = mais infraestrutura**: Redis vira mais um serviço local. Mitigado por ser opcional (RF5) e sem persistência.
- **Contadores por instância**: com várias instâncias, `hits`/`misses` não são globais. Aceito na v1; agregação fica para quando houver mais de uma instância.
- **Sem varredura**: linhas vencidas em `cache_entries` só somem quando lidas ou por `DELETE /cache`. Com embeddings (~1536 floats ≈ 30 KB em jsonb) e consultas pouco repetidas, a tabela pode crescer; monitorar `l2Entries` e criar a varredura se necessário.
- **Embedding como jsonb**: simples e genérico para a porta, porém maior que `real[]`. Aceito pelo volume esperado; reavaliar se a tabela crescer.
- **Inversão de embedding**: um vetor guardado pode, em tese, revelar algo da consulta. Mitigado: mesma criticidade dos embeddings de trechos já guardados em `knowledge_chunks`, banco interno, e o texto em claro nunca é gravado.
- **Stampede**: consultas idênticas simultâneas podem gerar mais de uma chamada à origem. Aceito (custo baixo de embedding); single-flight fica para a spec de LLM.

## Dependências

- Specs: 005 (base de conhecimento: `KnowledgeService`, `Embedder`), 002 (Runs, para CA3).
- Bibliotecas: `@nestjs/cache-manager` (avaliar) ou `redis` (node-redis oficial), versão exata; nenhuma nova para a L2 (Drizzle + `pg` existentes).
- Infra: imagem Docker do Redis com tag fixa.

## Pendências

Nenhuma bloqueante para esta spec. Decisões já tomadas para as próximas specs de cache (registradas aqui para não se perderem):

- **Busca no Pinecone**: cachear `(coleções, consulta, topK)` no namespace `knowledge.search`, com invalidação por geração da coleção a cada ingestão/exclusão de documento.
- **LLM**: opt-in por agente (flag em `agent_configs`, desligada por padrão, sem criar versão, como `memory_enabled`). Uma Run respondida pelo cache é uma Run normal com tokens e custo zerados, `cache_hit = true` e referência à Run de origem; a web mostra um selo "do cache".
