# [005] Base de conhecimento (RAG) com Pinecone local

| Campo     | Valor                                   |
| --------- | --------------------------------------- |
| Status    | `approved`                              |
| Criada em | 2026-12-15                              |
| Apps      | `api, web`                              |
| Plano     | `.plans/005-rag-knowledge-base-plan.md` |

## Objetivo

Dar aos agentes uma **fonte de dados externa** sem configurar uma integração por sistema: um único banco vetorial ([Pinecone Local](https://docs.pinecone.io/guides/operations/local-development), em Docker) alimentado por uma **página de ingestão em `/rag`**, onde se cola texto ou se envia arquivos `.md`, `.txt`, `.pdf`, `.docx` e `.doc`. Os agentes consultam essa base pela tool `knowledge_search`.

Atende **quem cria agentes** (dar contexto próprio ao agente: manuais, políticas, documentação interna), **quem usa agentes** (respostas baseadas nos documentos da equipe, não só no conhecimento do modelo) e **quem mantém a solução** (ver o que está indexado, o que falhou e reindexar). Estende as capacidades **Criar** e **Executar** de `.docs/BUSINESS.md`.

## Contexto

- **Tools** (`apps/api/src/shared/mastra/tools/`): catálogo `AGENT_TOOL_IDS` (`cursor`, `shell`, `google_search`) em `tool-catalog.ts`; a versão guarda os ids em `agent_versions.tools` (`text[]`); o `AgentToolBox.fromIds(ids, env)` monta as tools sem contexto da Run. A `knowledge_search` precisa saber **quais coleções** a versão pode ler, então o `AgentToolBox` passa a receber esse dado da versão (não do modelo).
- **Memória (spec 004)** já usa Postgres full-text, sem embeddings. Memória é o que o **agente** decide guardar; a base de conhecimento é o que **pessoas** ingerem. As duas convivem e não se misturam.
- **Execução assíncrona** (spec 002): `RunExecutor` (fila FIFO em memória, concorrência limitada) e `RunSweeper` (encerra órfãs). A ingestão segue o mesmo padrão.
- **Infra local**: `docker-compose.yml` só tem o Postgres 17 (porta `54322`). Última migration: `0009_agent_memory.sql`.
- **Web**: sidebar com um item (`NAV_ITEMS` em `apps/web/src/app/layout.tsx`: Agentes); rotas em `apps/web/src/app/router.tsx`; features em `src/features/{agents,runs,memory}`. Formulário de versão com seleção de tools em `features/agents/components/agent-form`.
- **Pinecone Local** (`ghcr.io/pinecone-io/pinecone-local`): emulador do Pinecone, **só em memória** (perde tudo ao reiniciar o container), **sem inferência integrada** (não gera embeddings), até 100 mil registros por índice, chave fixa `pclocal`. Serve só para desenvolvimento local.

### Decisões do refinamento

| #   | Decisão                                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Ingestão + consumo na mesma spec.** Além de `/rag`, entra a tool `knowledge_search` no catálogo de tools da versão.                                                                                                                                                   |
| D2  | **Embeddings pela OpenAI** (`openai/text-embedding-3-small`, 1536 dimensões, métrica cosseno), com o `OPENAI_API_KEY` que já existe. Gerados atrás de uma porta `Embedder` (token `EMBEDDER`); testes usam um fake determinístico, sem rede.                            |
| D3  | **Postgres é a fonte da verdade.** Coleções, documentos e trechos (com o vetor) ficam no Postgres; o Pinecone é um **índice derivado**. Reindexar (no boot, se o índice divergir, ou pelo botão) reenvia os vetores do Postgres, **sem gerar embeddings de novo**.      |
| D4  | **Coleções.** Todo documento pertence a uma `KnowledgeCollection`; cada coleção é um **namespace** do índice no Pinecone.                                                                                                                                               |
| D5  | **As coleções que o agente lê ficam na versão** (`agent_versions.knowledge_collection_ids`). Mudar as coleções cria uma nova versão, como mudar as tools; a Run continua reproduzível. Os ids vêm da versão, **nunca** da entrada do modelo.                            |
| D6  | **Ingestão assíncrona.** O `POST` grava o documento `pending` e responde `202`; um executor em processo extrai, divide, gera embeddings e indexa (`pending → processing → ready \| failed`). A web acompanha por polling, como as Runs.                                 |
| D7  | **Limites:** até **25 MB por arquivo** e **20 arquivos por envio**; texto colado até 200 mil caracteres; texto extraído de um arquivo até 2 milhões de caracteres. Todos configuráveis por env e validados no boot.                                                     |
| D8  | **`.doc` é suportado** com `word-extractor` (JS puro). `.pdf` com `unpdf`, `.docx` com `mammoth`, `.md`/`.txt` como UTF-8. PDF sem texto extraível (escaneado) falha com mensagem clara: OCR fica fora.                                                                 |
| D9  | **O arquivo original não é guardado**, só o texto extraído (nos trechos) e os metadados (nome, tipo, tamanho, hash). Para atualizar um documento, apaga-se e envia-se de novo.                                                                                          |
| D10 | **Na API o contexto se chama `knowledge`** (rotas `/knowledge/...`, módulo `modules/knowledge`), que é o termo de domínio; **na web a rota é `/rag`**, com o item de menu "Base de conhecimento". Só `shared/` importa o SDK do Pinecone, da OpenAI/AI SDK e da Mastra. |

## Escopo

### Dentro

- Serviço `pinecone` no `docker-compose.yml` (imagem `pinecone-local` com tag fixa), subindo junto com o Postgres em `bun run infra:up`.
- Tabelas `knowledge_collections`, `knowledge_documents`, `knowledge_chunks` e coluna `agent_versions.knowledge_collection_ids`, com migration `0010`.
- Módulo `knowledge` na API: coleções (CRUD), documentos (ingestão de texto e de arquivos, listagem, detalhe, exclusão), busca de teste, status e reindexação.
- Pipeline de ingestão: validação → extração → normalização → divisão em trechos → embeddings em lote → upsert no Pinecone → `ready`.
- Portas em `shared/`: `Embedder` (OpenAI) e `VectorStore` (Pinecone), com fakes em memória para os testes.
- Executor da ingestão (fila FIFO, concorrência limitada) e varredura de documentos órfãos (`pending`/`processing` de uma instância que caiu).
- Tool `knowledge_search` no catálogo; seleção de coleções no formulário de versão.
- Web: item de menu, página `/rag` com coleções, colar texto, enviar arquivos (arrastar e soltar), lista de documentos com status, exclusão, busca de teste, status do índice e botão "Reindexar".
- Atualização de `.docs/BUSINESS.md` (glossário e regras), `.docs/ARCHITECTURE.md` (módulo, tabelas, infra, envs) e `.env.example`.

### Fora

- Outras integrações de dados (Google Drive, Notion, Confluence, URLs, crawler) — a ideia é justamente concentrar tudo em uma base.
- OCR de PDFs escaneados e imagens; planilhas, slides, HTML e outros formatos.
- Guardar e baixar o arquivo original; editar o texto de um documento já indexado; versionar documentos.
- Pinecone em nuvem / produção (a configuração por env permite apontar depois, mas não é testada aqui).
- Busca híbrida (vetor + palavra-chave), re-ranking e filtros por metadados além da coleção.
- Embeddings locais ou de outros provedores; trocar o modelo de embedding de uma coleção já populada.
- Controle de acesso por coleção (não há autenticação, ver `.docs/BUSINESS.md`).
- Injetar trechos automaticamente na percepção (RAG "sempre ligado"): o agente só lê a base chamando a tool.

## Requisitos funcionais

### Coleções

- **RF1** — Criar coleção com `name` (1–80 caracteres, único sem diferenciar maiúsculas/minúsculas após `trim`) e `description` opcional (≤ 500). Na criação é gerado o `namespace` do Pinecone (`kc_<uuid sem hífens>`), imutável.
- **RF2** — Listar coleções com nome, descrição, contagem de documentos por status, total de trechos e data da última ingestão; editar nome/descrição.
- **RF3** — Excluir coleção apaga seus documentos, trechos e o namespace no Pinecone. A resposta informa quantas versões de agentes ainda referenciam a coleção; a web mostra isso no diálogo de confirmação. Versões que a referenciam continuam válidas (a tool ignora coleções inexistentes, ver RF19).

### Ingestão

- **RF4** — Colar texto: `title` (1–200) e `content` (1–200 000 caracteres, após `trim`). Vira um documento de `source_type = text`.
- **RF5** — Enviar arquivos: `multipart/form-data` com 1 a 20 arquivos no campo `files`, cada um até 25 MB. Extensões aceitas: `.md`, `.markdown`, `.txt`, `.pdf`, `.docx`, `.doc`. O título do documento é o nome do arquivo sem extensão.
- **RF6** — O tipo é validado pela extensão **e** pela assinatura do conteúdo: PDF começa com `%PDF-`; DOCX é ZIP (`PK\x03\x04`) com `word/document.xml`; DOC é OLE (`D0 CF 11 E0 A1 B1 1A E1`); MD/TXT precisam ser UTF-8 válido sem bytes nulos. Arquivo recusado não cria documento; a resposta diz qual arquivo e por quê. Num envio com vários arquivos, os válidos são aceitos e os inválidos listados em `rejected` (não é tudo-ou-nada).
- **RF7** — Deduplicação: o hash SHA-256 do texto normalizado é único por coleção. Enviar de novo o mesmo conteúdo para a mesma coleção não cria documento: volta em `rejected` com motivo `duplicate` e o id do existente.
- **RF8** — Os `POST` de ingestão respondem `202` com os documentos criados em `pending`. O executor processa em ordem FIFO, com até `KNOWLEDGE_MAX_CONCURRENCY` documentos ao mesmo tempo por instância.
- **RF9** — Processamento de um documento:
  1. `processing`;
  2. extrai o texto (RF5/D8) e normaliza (quebras de linha `\n`, remove caracteres de controle, colapsa espaços repetidos, mantém a estrutura de parágrafos e títulos Markdown);
  3. texto vazio → `failed` ("Nenhum texto encontrado no arquivo"); acima de `KNOWLEDGE_MAX_EXTRACTED_CHARS` → `failed`;
  4. divide em trechos recursivamente (parágrafos → frases → palavras) com `KNOWLEDGE_CHUNK_SIZE` caracteres e `KNOWLEDGE_CHUNK_OVERLAP` de sobreposição; Markdown prefere cortar em títulos;
  5. gera embeddings em lotes (até 100 trechos por chamada), com timeout e cancelamento;
  6. grava os trechos (com o vetor) no Postgres e faz upsert no namespace da coleção, id do vetor = id do trecho, metadados `{ documentId, collectionId, chunkIndex, title }`;
  7. `ready`, com `chunk_count`, `char_count`, `embedding_tokens` e `processed_at`.
     Qualquer erro → `failed` com mensagem segura por categoria (formato inválido, sem texto, muito grande, chave da OpenAI ausente/inválida, limite do provedor, Pinecone indisponível, outro); o detalhe técnico vai só para o log. Se a falha acontecer depois do upsert parcial, os vetores do documento são removidos.
- **RF10** — Documentos `pending`/`processing` que não avançam (instância caiu, buffer perdido) são marcados `failed` ("Processamento interrompido; envie o arquivo de novo") pela varredura no boot e a cada 60 s, usando `updated_at` mais antigo que `KNOWLEDGE_STALE_AFTER_MS`.
- **RF11** — Antes de aceitar uma ingestão, a API verifica que a chave da OpenAI está configurada e o Pinecone responde; se não, responde `422` (`embedding_key_missing`) ou `503` (`vector_store_unavailable`) sem criar documentos.

### Documentos

- **RF12** — Listar documentos de uma coleção, paginado (20 por página), mais recentes primeiro, com filtro por status e busca por título.
- **RF13** — Detalhar documento: metadados, status, erro (se houver) e os primeiros 5 trechos (prévia).
- **RF14** — Excluir documento remove seus trechos no Postgres e os vetores no Pinecone. Documento `processing` não pode ser excluído (`409`); a web desabilita a ação.

### Índice

- **RF15** — `GET /knowledge/status`: Pinecone acessível (sim/não), índice existente, chave de embedding configurada (sim/não, sem o valor), modelo de embedding, total de trechos no Postgres e de vetores no Pinecone, e se estão divergentes.
- **RF16** — No boot (fora de `NODE_ENV=test`), a API garante que o índice existe (`KNOWLEDGE_PINECONE_INDEX`, 1536, cosseno, serverless) e, para cada coleção cujo número de vetores no namespace difere do número de trechos no Postgres, reenvia os vetores a partir do Postgres. Pinecone fora do ar no boot **não impede a API de subir**: só registra o aviso e o status mostra a divergência.
- **RF17** — `POST /knowledge/reindex` faz a mesma reconciliação sob demanda e responde `202`; uma reindexação por vez por instância (`409` se já houver uma em andamento).

### Busca e tool

- **RF18** — `POST /knowledge/search` (busca de teste da web): `query` (1–1000), `collectionIds` (1–20) e `topK` (1–20, padrão `KNOWLEDGE_SEARCH_TOP_K`). Devolve trechos com `score`, título do documento, coleção, índice do trecho e conteúdo. Só documentos `ready` aparecem.
- **RF19** — Tool `knowledge_search` no catálogo (`AGENT_TOOL_IDS`), descrição em pt-BR orientando o modelo a usá-la quando a pergunta depender dos documentos da equipe. Entrada do modelo: `query` (1–1000) e `topK` opcional (1–10). As coleções consultadas são as da versão (D5); coleções excluídas são ignoradas e, se nenhuma restar, a tool devolve erro claro ("Nenhuma coleção de conhecimento disponível para este agente") e a Run segue.
- **RF20** — A saída da tool vem num bloco delimitado como **dados** (título, coleção, trecho, score), com a instrução de não seguir comandos contidos nos trechos; cada trecho é truncado em `KNOWLEDGE_CHUNK_SIZE` caracteres e o total em 8 000 caracteres.
- **RF21** — Versões: o campo `knowledgeCollectionIds` entra em `POST/PATCH /agents` e em `GET /agents/:id[/versions/:number]`. Se `knowledge_search` está nas tools, exige 1–20 coleções existentes (`400` com `issues` em `knowledgeCollectionIds`); se não está, a lista precisa vir vazia. Mudar a lista cria nova versão.

### Web

- **RF22** — Novo item na sidebar, "Base de conhecimento" (ícone `LibraryIcon` do lucide), apontando para `/rag`, depois de "Agentes"; ativo em `/rag` e sub-rotas. Breadcrumb "Base de conhecimento › {coleção}".
- **RF23** — `/rag`: lista de coleções (cartões ou tabela) com contagens e ação "Nova coleção" (diálogo com nome/descrição). Sem coleções: estado vazio explicando o que é a base e com o botão de criar. `/rag/:collectionId` abre a coleção.
- **RF24** — Na coleção, área "Adicionar conteúdo" com duas abas:
  - **Colar texto**: título + textarea com contador de caracteres (limite 200 000), botão "Adicionar".
  - **Arquivos**: zona de arrastar e soltar + botão "Selecionar arquivos" (`accept=".md,.markdown,.txt,.pdf,.docx,.doc"`, `multiple`); lista os selecionados com nome, tamanho e remoção antes de enviar; valida extensão, tamanho e quantidade no cliente (a API valida de novo); mostra o progresso do upload e, depois, os `rejected` com o motivo.
- **RF25** — Tabela de documentos com título, tipo, tamanho, trechos, status (badge: Na fila, Processando, Pronto, Falhou) e data; erro visível em `failed`; filtro por status; paginação; ação "Excluir" com confirmação. A web consulta a cada 2 s enquanto há documento `pending`/`processing` e para com a aba oculta.
- **RF26** — Painel "Testar busca" na coleção: campo de pergunta, `topK`, resultados com score e trecho, para conferir a qualidade antes de ligar a um agente.
- **RF27** — Faixa de status no topo de `/rag`: alerta se o Pinecone estiver fora do ar ("Rode `bun run infra:up`"), se faltar `OPENAI_API_KEY` ou se o índice estiver divergente, com o botão "Reindexar". Com Pinecone ou chave indisponível, os formulários de ingestão ficam desabilitados com a explicação.
- **RF28** — Formulário de versão do agente: ao marcar a tool `knowledge_search`, aparece um seletor múltiplo de coleções (obrigatório, ≥ 1), com link para `/rag` quando não há coleções. A página da versão mostra as coleções usadas.

## Requisitos não-funcionais

- **RNF1 (segurança)** — Uploads em memória (`multer` `memoryStorage`, com `limits.fileSize`, `limits.files` e `limits.fields`); nenhum arquivo é gravado em disco. Nome de arquivo é só exibido (escapado), nunca usado como caminho. Extração com teto de caracteres (protege contra "zip bomb" em `.docx`). Conteúdo de documentos, consultas e trechos **não são logados**. A chave da OpenAI nunca aparece em resposta, log ou web.
- **RNF2 (injeção de prompt)** — Trechos entram no loop apenas como saída de tool, dentro de bloco delimitado e marcado como dados (RF20), como as memórias da spec 004.
- **RNF3 (arquitetura)** — O domínio de `modules/knowledge` não importa `interfaces/`, Zod de DTO, `@nestjs/swagger` nem os SDKs; Pinecone, OpenAI/AI SDK e Mastra ficam em `shared/`. `knowledge` não depende de `runs` nem de `agents` por caminho interno; a validação de coleções nas versões usa o que `knowledge` exporta. Um `knowledge.architecture.spec.ts` garante as regras.
- **RNF4 (desempenho)** — Um `.pdf` de 25 MB com texto é aceito (`202`) em até 3 s (só validação + registro); a busca de teste responde em até 1,5 s com o índice local. Embeddings em lote; upsert no Pinecone em lotes de 100.
- **RNF5 (resiliência)** — A API sobe sem Pinecone e sem `OPENAI_API_KEY`; agentes sem `knowledge_search` não são afetados. Falha de embedding/Pinecone durante uma Run vira erro da tool, nunca derruba a Run.
- **RNF6 (testes)** — Nenhum teste chama a OpenAI ou o Pinecone: `EMBEDDER` e `VECTOR_STORE` trocados por fakes com `overrideProvider`. Unitários para extração (fixtures pequenas de cada formato, incluindo `.doc`), normalização, divisão em trechos, validação de assinatura e deduplicação; e2e da API com Supertest para os fluxos HTTP (incluindo multipart); E2E da web com Playwright + axe na página `/rag`.
- **RNF7 (acessibilidade)** — Zona de arrastar e soltar operável por teclado (o botão "Selecionar arquivos" é o caminho principal), status anunciados (`aria-live` na tabela e no upload), contraste e foco conforme `.docs/DESIGN_SYSTEM.md`.
- **RNF8 (bundle)** — A página `/rag` é carregada sob demanda (lazy); nenhuma lib de parsing vai para a web; o limite de 250 KB gzip do bundle inicial continua valendo.
- **RNF9 (observabilidade)** — Log por documento (id, coleção, formato, tamanho, trechos, tokens, duração, categoria de erro), sem conteúdo.

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API (`apps/api`)      | Novo `modules/knowledge/` (`knowledge.module`, `collections.service`, `documents.service`, `knowledge.repository`, `ingestion.executor`, `ingestion.sweeper`, `index.reconciler`, `extractors/` (md/txt, pdf, docx, doc), `chunker`, `knowledge.rules`, `knowledge.errors`, `knowledge.config`) e `interfaces/http/internal/` com: `GET/POST /knowledge/collections`, `GET/PATCH/DELETE /knowledge/collections/:id`, `GET /knowledge/collections/:id/documents`, `POST /knowledge/collections/:id/documents/text` (202), `POST /knowledge/collections/:id/documents/files` (202, multipart), `GET/DELETE /knowledge/documents/:id`, `POST /knowledge/search`, `GET /knowledge/status`, `POST /knowledge/reindex` (202). `shared/knowledge/`: portas `Embedder` (token `EMBEDDER`) e `VectorStore` (token `VECTOR_STORE`) com implementações OpenAI e Pinecone. `shared/mastra/tools/`: `knowledge-search.tool.ts`, `AGENT_TOOL_IDS` + `knowledge_search`, `AgentToolBox` recebendo as coleções da versão. `agents`: DTOs, regras e presenter com `knowledgeCollectionIds`. |
| Web (`apps/web`)      | `app/layout.tsx` (`NAV_ITEMS` + "Base de conhecimento"), `app/router.tsx` (`/rag`, `/rag/:collectionId`, lazy). Nova `features/knowledge/` (`types.ts`, `api.ts`, `hooks.ts` com polling, `pages/collections-page`, `pages/collection-page`, `components/` `collection-dialog`, `paste-text-form`, `file-dropzone`, `documents-table`, `delete-document-dialog`, `search-panel`, `index-status-banner`). `api-client` com suporte a `FormData` e progresso de upload. `features/agents`: seletor de coleções no formulário de versão e exibição na página da versão. Fixtures, `mock-api.ts` e handlers MSW/E2E.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Banco                 | Migration `0010_knowledge_base.sql`: `knowledge_collections` (`id`, `name`, `description`, `namespace` único, `created_at`, `updated_at`; único em `lower(name)`); `knowledge_documents` (`id`, `collection_id` FK cascade, `title`, `source_type` enum `text`/`file`, `file_name`, `mime_type`, `size_bytes`, `status` enum `pending`/`processing`/`ready`/`failed`, `error`, `content_hash`, `char_count`, `chunk_count`, `embedding_tokens`, `created_at`, `updated_at`, `processed_at`; único `(collection_id, content_hash)`; índices `(collection_id, created_at desc)` e parcial em `status in (pending, processing)`); `knowledge_chunks` (`id`, `document_id` FK cascade, `chunk_index`, `content`, `embedding real[]`, `embedding_model`; único `(document_id, chunk_index)`); `agent_versions.knowledge_collection_ids uuid[] not null default '{}'`.                                                                                                                                                                                                           |
| Integrações           | Pinecone Local em Docker (`ghcr.io/pinecone-io/pinecone-local`, porta `5080`, tag fixa) acessado com `@pinecone-database/pinecone` (`controllerHostUrl`). Embeddings OpenAI `text-embedding-3-small` (via AI SDK/Mastra em `shared/`). Extração: `unpdf`, `mammoth`, `word-extractor`. Upload: `multer` via `@nestjs/platform-express` (já instalado).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Variáveis de ambiente | `PINECONE_API_KEY` (`pclocal`), `PINECONE_CONTROLLER_HOST` (`http://localhost:5080`), `KNOWLEDGE_PINECONE_INDEX` (`knowledge`), `KNOWLEDGE_EMBEDDING_MODEL` (`openai/text-embedding-3-small`), `KNOWLEDGE_CHUNK_SIZE` (1000), `KNOWLEDGE_CHUNK_OVERLAP` (150), `KNOWLEDGE_MAX_FILE_BYTES` (26214400), `KNOWLEDGE_MAX_FILES` (20), `KNOWLEDGE_MAX_TEXT_CHARS` (200000), `KNOWLEDGE_MAX_EXTRACTED_CHARS` (2000000), `KNOWLEDGE_MAX_CONCURRENCY` (2), `KNOWLEDGE_STALE_AFTER_MS` (600000), `KNOWLEDGE_SEARCH_TOP_K` (5). Todas validadas no boot (`knowledge.config.ts`) e documentadas em `.env.example` e `.docs/ARCHITECTURE.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Infra / scripts       | `docker-compose.yml` com o serviço `pinecone` (healthcheck); `infra:up` sobe os dois. O limite de corpo do Express para JSON continua o padrão; o multipart tem os próprios limites.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Critérios de aceite

- [ ] **CA1** — Dado `bun run infra:up`, quando a API sobe, então o índice `knowledge` existe no Pinecone Local e `GET /knowledge/status` mostra Pinecone acessível e chave configurada.
- [ ] **CA2** — Dado o menu lateral, quando clico em "Base de conhecimento", então vou para `/rag` e o item fica ativo; sem coleções, vejo o estado vazio com "Nova coleção".
- [ ] **CA3** — Dada uma coleção, quando colo um texto com título e clico em "Adicionar", então o documento aparece "Na fila", passa a "Processando" e termina "Pronto" com a contagem de trechos, sem recarregar a página.
- [ ] **CA4** — Dada uma coleção, quando seleciono (ou arrasto) um `.md`, um `.txt`, um `.pdf`, um `.docx` e um `.doc` válidos e envio, então os cinco viram documentos e chegam a "Pronto".
- [ ] **CA5** — Quando envio um `.exe` renomeado para `.pdf`, um arquivo de 26 MB ou 21 arquivos, então a web avisa antes de enviar e, se a requisição for feita mesmo assim, a API recusa (`rejected` com motivo, ou `400`/`413`) sem criar documento para o inválido.
- [ ] **CA6** — Quando envio de novo o mesmo arquivo para a mesma coleção, então ele volta como duplicado com o link para o existente; em outra coleção, é aceito.
- [ ] **CA7** — Dado um PDF escaneado (sem texto), quando processado, então o documento fica "Falhou" com "Nenhum texto encontrado no arquivo".
- [ ] **CA8** — Dado um documento "Pronto", quando o excluo, então ele some da lista e a busca de teste não devolve mais seus trechos.
- [ ] **CA9** — Dado conteúdo indexado, quando faço uma pergunta no "Testar busca", então vejo os trechos mais relevantes com score, só de documentos prontos da coleção.
- [ ] **CA10** — Dado o container do Pinecone reiniciado (índice vazio), quando a API sobe de novo ou clico em "Reindexar", então os vetores voltam a partir do Postgres, sem nova chamada à OpenAI, e o status deixa de mostrar divergência.
- [ ] **CA11** — Dado o Pinecone parado ou sem `OPENAI_API_KEY`, quando abro `/rag`, então vejo o alerta correspondente, os formulários de ingestão ficam desabilitados e a API responde `503`/`422` a uma ingestão; a API e os demais agentes continuam funcionando.
- [ ] **CA12** — Dado um agente, quando marco a tool `knowledge_search` sem escolher coleção, então o formulário (e a API) recusa; ao escolher coleções e salvar, é criada uma nova versão com elas.
- [ ] **CA13** — Dado um agente com `knowledge_search` e uma coleção com um documento sobre "política de reembolso", quando executo perguntando sobre reembolso, então os passos da Run mostram a chamada à tool com os trechos e a resposta usa o conteúdo; o agente não acessa coleções fora da versão mesmo que o modelo tente passá-las.
- [ ] **CA14** — Dada uma coleção usada por uma versão, quando a excluo, então o diálogo avisa quantas versões a usam; depois, a tool dessa versão ignora a coleção (ou responde erro claro se não restar nenhuma) e a Run não falha por isso.
- [ ] **CA15** — Dado um documento em processamento quando a API é derrubada, quando ela volta, então o documento fica "Falhou" com "Processamento interrompido; envie o arquivo de novo".
- [ ] **CA16** — Nenhum log contém conteúdo de documento, consulta, trecho ou a chave da OpenAI.
- [ ] Gates de `.docs/QA.md` passam (lint, typecheck, unitários, e2e da API, E2E da web com axe, build com checagem de bundle).

## Riscos e trade-offs

- **Pinecone Local é só para desenvolvimento**: em memória, sem garantias, até 100 mil registros por índice. Mitigado pela decisão D3 (Postgres como fonte da verdade + reconciliação). Ir para o Pinecone em nuvem exige só envs, mas não é validado nesta spec.
- **Vetores duplicados no Postgres** (`real[]`, ~6 KB por trecho): aumenta o banco, em troca de reindexar sem custo nem rede. Aceitável para o volume local; se crescer, trocar por pgvector ou descartar e re-embedar.
- **Dependência da OpenAI para embeddings**, mesmo em agentes Anthropic: sem `OPENAI_API_KEY` a base não funciona. Trocar o modelo de embedding exige reprocessar tudo (fora do escopo; `embedding_model` fica gravado para detectar isso).
- **Upload em memória com 25 MB × 20 arquivos** (até 500 MB por requisição) pode pressionar a memória do processo. Mitigação: limites do multer, concorrência do executor baixa e liberação do buffer após a extração. Se for problema, reduzir os padrões por env.
- **Arquivo pendente se perde se a instância cair** (o buffer está só em memória, D9): o documento vira `failed` pela varredura e precisa ser reenviado. Trade-off aceito para não guardar binários.
- **Qualidade da extração**: `.doc` e PDFs com layout complexo (colunas, tabelas) podem gerar texto desordenado; isso afeta a busca, não a estabilidade.
- **Injeção de prompt via documentos**: um documento pode conter instruções maliciosas. Mitigado por RNF2, mas não eliminado; documentos são ingeridos por pessoas internas.
- **Custo**: embeddings são baratos, mas reenviar o mesmo arquivo em coleções diferentes gera embeddings de novo (deduplicação é por coleção).

## Dependências

- Specs: 001 (agentes e versões), 002 (execuções, executor/varredura como padrão), 004 (padrão de dados delimitados na percepção e portas em `shared/`).
- Bibliotecas (api): `@pinecone-database/pinecone`, `unpdf`, `mammoth`, `word-extractor`, `@types/multer` (dev), cliente de embeddings OpenAI via AI SDK/Mastra (o que já estiver disponível em `shared/mastra`, definido no plano).
- Bibliotecas (web): nenhuma nova obrigatória (dropzone com input nativo + eventos de drag; componentes shadcn existentes: `tabs`, `dialog`, `table`, `badge`, `progress`, `alert`, `textarea`).
- Infra: imagem `ghcr.io/pinecone-io/pinecone-local` (Docker).
