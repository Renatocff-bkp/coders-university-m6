# Plano — [006] Cache em duas camadas no harness dos agentes

Spec: [`.specs/006-agent-harness-cache.md`](../.specs/006-agent-harness-cache.md)

## Decisões (feature-concept)

| #   | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Biblioteca (RNF4)**: porta própria + `@redis/client` **6.4.0** (núcleo oficial do node-redis), não `@nestjs/cache-manager` 12.0.5. Motivos: o cache-manager 7 aplica o mesmo TTL a todas as stores (a spec pede TTL por camada e TTL restante ao repopular), não limpa por namespace, exigiria um store Keyv do Postgres com tabela fora das migrations Drizzle, e o cache-manager 7 depende de `keyv@5` enquanto `@keyv/redis@6` pede `keyv@6`. |
| D2  | **Sem `REDIS_URL` (vazio ou ausente) = sem L1.** O valor `redis://localhost:6379` vai só no `.env.example`. Como os testes não carregam o `.env`, unit e e2e rodam sem Redis por padrão.                                                                                                                                                                                                                                                           |
| D3  | **Testes da L1**: unitários com um cliente Redis falso (interface mínima `RedisLike`). E2E sem Redis (L2 real no Postgres de teste) e um caso com L1 falsa em memória via `overrideProvider`. Smoke manual contra o Redis do Docker no fim.                                                                                                                                                                                                        |
| D4  | **Cliente Redis resiliente**: `disableOfflineQueue: true` (comando com o cliente desconectado falha na hora), `reconnectStrategy` com backoff até 5 s, listener de `error` (sem ele o processo cai), `connect()` no boot sem `await` bloqueante. Cada operação da L1 corre contra `CACHE_REDIS_TIMEOUT_MS`; estourou = trata como indisponível.                                                                                                    |
| D5  | **Gravação após a origem**: `await Promise.allSettled([l1.set, l2.set])`; erros só logados. Determinístico nos testes e barato (duas escritas por chave).                                                                                                                                                                                                                                                                                          |
| D6  | **HTTP**: `src/modules/cache/interfaces/http/internal/` usa a porta `CACHE` (o `CacheModule` é global em `shared/cache`). Não há domínio próprio no módulo `cache`: o domínio é a porta. Erros de validação seguem o `InternalValidationPipe`.                                                                                                                                                                                                     |
| D7  | **Contadores**: por namespace, em memória da instância; `since` é o boot e passa a ser a hora do `DELETE /cache` sem namespace. `DELETE ?namespace=` zera só os contadores daquele namespace.                                                                                                                                                                                                                                                      |
| D8  | **Uso no knowledge**: `KnowledgeService.searchIn` chama um helper privado `embedQuery(query, signal)` que usa `cache.getOrSet('embedding.query', ...)` e valida o valor (RF7). O `configured()` continua antes (CA14). Só o vetor é guardado (`number[]`).                                                                                                                                                                                         |
| D9  | **Redis**: imagem com tag fixa (`redis:8.2-alpine`, confirmada no `docker pull`), `--save "" --appendonly no --maxmemory 256mb --maxmemory-policy allkeys-lru`, healthcheck `redis-cli ping` para o `infra:up --wait`.                                                                                                                                                                                                                             |
| D10 | **L2 em lote para status**: `SELECT namespace, count(*) WHERE expires_at > now() GROUP BY namespace`. Limpeza: `DELETE ... WHERE namespace = $1` (ou tudo). Remoção preguiçosa da linha vencida lida.                                                                                                                                                                                                                                              |

## Passos

1. **Infra e dependência**
   - `docker-compose.yml`: serviço `redis` (D9).
   - `bun add @redis/client@6.4.0 --exact` em `apps/api`.
   - `.env.example`: bloco do cache (spec 006).
2. **`shared/cache/` (componente genérico)**
   - `cache-port.ts`: `Cache`, `CacheHit`, `CacheSource`, `ClearResult`, `CacheStatus`, `CacheLayer` (interface interna de camada: `get`, `set(ttlSeconds)`, `delete`, `clear(namespace?)`, `ping`, `count?`), token `CACHE`.
   - `cache-namespaces.ts`: `CACHE_NAMESPACES = ['embedding.query'] as const`.
   - `cache-key.ts`: JSON canônico (chaves de objeto ordenadas) + `sha256`; `normalizeCacheText` (trim + colapsar espaços); `CACHE_SCHEMA_VERSION = 1`.
   - `cache.config.ts`: `loadCacheConfig(env)` com `enabled`, `redisUrl | null`, `keyPrefix`, `l1TtlSeconds`, `l2TtlSeconds`, `redisTimeoutMs`; valida inteiros positivos, URL `redis(s)://` e prefixo não vazio.
   - `redis-cache-layer.ts` (L1): `RedisLike` mínima; chave `${prefix}${namespace}:${hash}`; `SET ... EX`; `clear` via `SCAN MATCH prefix[namespace:]* COUNT 500` + `UNLINK` em lotes; timeout por operação (D4).
   - `postgres-cache-layer.ts` (L2): Drizzle; `get` com `expires_at` (retorna também o tempo restante), apaga vencida; upsert `ON CONFLICT DO UPDATE`.
   - `in-memory-cache-layer.ts`: camada falsa para testes (com relógio injetável).
   - `layered-cache.ts`: `LayeredCache implements Cache` (read-through, repopulação com TTL = min(L1, restante), degradação com aviso a cada 60 s por camada, `CACHE_ENABLED=false`, contadores, `clear`, `status`, logs RNF6 sem chave/valor e com `maskSecrets`).
   - `cache.module.ts`: `@Global()`, providers de config, L1 (se `redisUrl`), L2, `CACHE`; fecha o cliente Redis no `onApplicationShutdown`.
3. **Banco**
   - Carregar `supabase-postgres-best-practices`.
   - `schema.ts`: `cache_entries` (PK `(namespace, key_hash)`, índice `(namespace, expires_at)`).
   - `bun run db:generate`, revisar o SQL, `bun run db:migrate`.
4. **Knowledge**
   - `KnowledgeService`: injeta `CACHE`; `embedQuery` (D8) com validação de dimensões (RF7 → `cache.delete` e regera).
   - `knowledge.architecture.spec.ts`: proibir import do cliente Redis no domínio; novo teste global “só `shared/cache/` importa `@redis/client`/`redis`”.
5. **HTTP**
   - `modules/cache/interfaces/http/internal/`: `cache-internal-http.module.ts`, `cache.controller.ts` (`GET /cache/status`, `DELETE /cache?namespace=`), `dto/cache-request.dto.ts` (Zod, `namespace` em `CACHE_NAMESPACES`, mensagens pt-BR), `dto/cache-response.dto.ts`, `cache.presenter.ts`; Swagger tag `cache`.
   - `app.module.ts`: importa `CacheModule` e `CacheInternalHttpModule`.
6. **Testes**
   - Unit: `cache-key.spec.ts`, `cache.config.spec.ts`, `redis-cache-layer.spec.ts` (cliente falso: hit/miss, TTL, prefixo, SCAN+UNLINK só do prefixo, timeout, erro), `layered-cache.spec.ts` (read-through, repopulação com TTL restante, degradação L1/L2 com throttle de log, disabled, contadores, clear).
   - Unit do knowledge: hit não chama o embedder; valor inválido regenera.
   - E2E `test/cache.e2e-spec.ts`: CA1, CA2, CA3, CA7, CA8, CA9, CA10, CA11, CA12, CA13, CA14 (L2 real, embedder `HashingEmbedder` com contador) e CA4/CA5 com L1 em memória/indisponível via `overrideProvider`. Ajustar `knowledge.e2e-spec.ts` se as contagens de chamadas ao embedder mudarem; `TRUNCATE` inclui `cache_entries`.
7. **Docs**
   - `ARCHITECTURE.md` (stack, árvore, princípio do cache, tabela, infra, variáveis, rotas), `DEVELOPMENT.md` (setup e fakes), `BUSINESS.md` (regra do cache de consultas).
8. **QA**
   - `format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build`.
   - Smoke manual: `infra:up` com Redis, API com `REDIS_URL`, duas buscas → `GET /cache/status` com hit em L1; `docker stop` do Redis → busca continua; `DELETE /cache`.

## Fora deste plano

O que a spec deixa fora (Pinecone, LLM, ingestão, web, varredura, single-flight).
