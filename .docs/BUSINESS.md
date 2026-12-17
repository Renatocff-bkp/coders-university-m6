# Negócio

## Visão

Uma plataforma interna para **gerenciar nossos agentes de IA customizados e privados** em um só lugar: criar, configurar, executar, versionar e verificar cada agente, com histórico do que ele fez e de quanto custou.

Hoje os agentes vivem espalhados (prompts em arquivos, scripts soltos, configurações copiadas entre projetos). A plataforma centraliza a definição de cada agente e torna suas execuções observáveis e reproduzíveis.

## Público

| Perfil                | Necessidade                                                                   |
| --------------------- | ----------------------------------------------------------------------------- |
| Quem cria agentes     | Definir instruções, modelo e ferramentas; iterar com segurança (versões)      |
| Quem usa agentes      | Executar um agente com uma entrada e acompanhar o resultado                   |
| Quem mantém a solução | Verificar se os agentes continuam funcionando, ver falhas, custo e desempenho |

A plataforma é **privada**: uso interno, sem cadastro público.

## Capacidades

As quatro capacidades centrais do produto:

1. **Criar** — cadastrar um agente com nome, descrição, instruções (system prompt), modelo, parâmetros e ferramentas.
2. **Executar** — rodar um agente com uma entrada e obter a saída, acompanhando o andamento (status, logs, tokens, duração).
3. **Atualizar** — editar a configuração de um agente; cada alteração publicada gera uma nova versão, e as versões anteriores continuam consultáveis.
4. **Verificar** — consultar o histórico de execuções e rodar verificações (casos de teste com entrada e resultado esperado) para saber se o agente se comporta como deveria.

## Glossário (linguagem ubíqua)

Use estes termos no código, na API, na interface e nas specs. O modelo de dados detalhado é decidido em cada spec; aqui fica o significado.

| Termo         | Código (en)           | Significado                                                                                                                                                |
| ------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agente        | `Agent`               | Um agente customizado: identidade (nome, slug, descrição) e status (ativo/arquivado).                                                                      |
| Configuração  | `AgentConfig`         | Configuração atual de um agente: aponta para a versão atual e guarda os triggers. 1:1 com o agente.                                                        |
| Trigger       | `Trigger`             | Forma de disparar um agente: `endpoint` (execução manual pelo endpoint interno) e/ou `cron` (expressão de 5 campos + timezone).                            |
| Versão        | `AgentVersion`        | Configuração imutável de um agente: instruções e modelo (parâmetros e ferramentas no futuro). Numerada a partir de 1.                                      |
| Ferramenta    | `Tool`                | Capacidade que o agente pode chamar durante a execução (ex.: busca HTTP, consulta a banco, servidor MCP).                                                  |
| Execução      | `Run`                 | Uma chamada do agente com uma entrada. Tem status, saída, erro, tokens, custo estimado e duração.                                                          |
| Passo         | `RunStep`             | Evento dentro de uma execução: mensagem do modelo, chamada de ferramenta, resultado de ferramenta, erro.                                                   |
| Caso de teste | `TestCase`            | Entrada + critério de sucesso usado para verificar uma versão do agente.                                                                                   |
| Memória       | `AgentMemory`         | Fato de longo prazo que o agente decidiu guardar (`memory_save`) e que volta nas execuções seguintes. Pertence ao agente, vale para todas as versões.      |
| Nota          | `RunNote`             | Anotação de curto prazo (chave → valor) que o agente faz durante uma execução (`note_set`). Vale só para aquela execução.                                  |
| Coleção       | `KnowledgeCollection` | Conjunto de documentos sobre um assunto na base de conhecimento (`/rag`). Cada versão de agente escolhe quais coleções a tool `knowledge_search` consulta. |
| Documento     | `KnowledgeDocument`   | Texto colado ou arquivo (`.md`, `.txt`, `.pdf`, `.docx`, `.doc`) dentro de uma coleção. Status: `pending` → `processing` → `ready` \| `failed`.            |
| Trecho        | `KnowledgeChunk`      | Pedaço de um documento com o seu embedding; é o que a busca devolve ao agente, como dado.                                                                  |
| Aprovação     | `RunApproval`         | Rodada de revisão do plano de uma execução (spec 007): resumo, passos com as ferramentas previstas e a decisão (aprovar, pedir ajustes ou cancelar).       |
| Verificação   | `Evaluation`          | Rodada de casos de teste contra uma versão, com o resultado de cada caso (passou/falhou).                                                                  |

### Status de uma execução

`queued` → `running` → `succeeded` | `failed` | `cancelled`

Pausas: `running` → `waiting_input` (perguntas ao usuário) ou `waiting_approval` (plano aguardando revisão, spec 007) → `queued` ao responder/aprovar; cancelar na revisão leva a `cancelled`.

## Formas de execução

Ambas internas (spec 002). A execução é assíncrona: a Run nasce `queued` e a interface acompanha o andamento.

1. **Manual (endpoint)** — pela interface, o usuário abre os detalhes de um agente e clica em executar; a interface chama um endpoint interno da API. Permitido quando `triggers.endpoint.enabled = true` (padrão).
2. **Automática (cron)** — o agente roda em background no horário de `triggers.cron` (`enabled`, `expression`, `timezone` IANA, padrão `UTC`), com uma entrada padrão ("Execução agendada de {data} ({fuso})."). Se já há uma execução em andamento do agente, o disparo é pulado. Desligar a execução manual não impede o cron.

**Não há integrações externas**: nenhum endpoint é público e não existe webhook para terceiros. A única fonte de dados externa dos agentes é a **base de conhecimento** (spec 005), alimentada manualmente em `/rag`.

## Regras de negócio

- Uma versão publicada **não é editada**: mudar as instruções ou o modelo de um agente cria a versão seguinte (spec 002). Mudar nome, descrição ou triggers não cria versão.
- Não pode haver dois agentes **ativos** com o mesmo nome (sem diferenciar maiúsculas/minúsculas, após `trim`). Arquivados não bloqueiam o nome.
- O modelo de um agente precisa estar na lista de modelos permitidos (`apps/api/src/shared/mastra/models.ts`).
- Arquivar é soft delete e não altera os triggers; agentes arquivados não podem ser editados nem executados.
- Toda execução registra **qual versão** do agente foi usada, para que o resultado seja reproduzível. Uma execução na fila roda a versão em que foi criada, mesmo que o agente seja editado antes.
- O custo de uma execução é estimado pelos preços por token do modelo no momento da execução e gravado nela; mudar o preço depois não altera execuções antigas.
- Um agente só é executável manualmente se estiver ativo, com execução manual ligada, modelo permitido e a chave do provedor configurada na API (nesta ordem de verificação).
- Um agente arquivado não pode ser executado, mas seu histórico continua acessível.
- **Memória (spec 004)**: cada agente tem a própria memória de longo prazo; agentes nunca leem nem apagam a memória de outro, nem numa cadeia de trigger Agent. O agente decide o que guardar; quem cria agentes vê e esquece memórias na aba Memória. Notas valem só para a execução em que foram feitas (inclusive depois de uma pausa para perguntas). A memória é ligada por padrão, pode ser desligada por agente sem criar versão e não é usada no modo single shot. Memórias continuam guardadas quando o agente é arquivado ou ganha uma versão nova.
- **Base de conhecimento (spec 005)**: nome de coleção único (sem diferenciar maiúsculas/minúsculas); o mesmo conteúdo (texto normalizado) não entra duas vezes na mesma coleção. Arquivos de até 25 MB, até 20 por envio; PDF escaneado (sem texto) falha com mensagem clara, sem OCR. Ligar a tool `knowledge_search` exige escolher de 1 a 20 coleções, e mudar a lista cria nova versão. O agente só busca nas coleções da versão; excluir uma coleção avisa quantas versões a usam e a busca desses agentes passa a ignorá-la. Os trechos chegam ao modelo como dados, nunca como instruções.
- **Cache (spec 006)**: consultas idênticas à base de conhecimento (mesmo texto, ignorando espaços extras, e mesmo modelo de embeddings) reaproveitam o embedding guardado, sem chamar o provedor; o resultado da busca é o mesmo. O texto da consulta não é guardado, só um hash. O cache pode ser esvaziado por `DELETE /cache`; os trechos e as respostas do LLM ainda não são cacheados.
- **Aprovação (spec 007)**: uma versão pode **exigir aprovação** (toggle em Ferramentas; mudar cria nova versão). No modo loop o agente primeiro propõe um plano sem rodar nenhuma ferramenta e a execução pausa em `waiting_approval`. Aprovar retoma com as ferramentas; pedir ajustes exige um comentário e o agente replaneja (até `AGENT_LOOP_MAX_PLAN_ROUNDS` vezes); cancelar encerra a execução como `cancelled`. Execuções por cron e por trigger Agent pausam igual. Se o agente não propõe plano, a execução falha ("O agente não propôs um plano."). No modo single shot a opção não vale.
- Segredos usados por agentes (chaves de provedores de LLM, tokens de ferramentas) **nunca** aparecem na interface, em logs ou na resposta da API.

## Fora do escopo (por enquanto)

- Marketplace ou compartilhamento público de agentes.
- Multi-tenant / múltiplas organizações.
- Cobrança.

## Em aberto

Decisões que ainda serão tomadas em specs (registre aqui quando forem resolvidas):

- Como a chave de cada provedor de LLM é configurada. _Resolvido em parte (spec 001)_: agentes são geridos com a [Mastra](https://mastra.ai) (`@mastra/core`) e os provedores suportados são Anthropic e OpenAI, no formato `provider/model` do model router.
- Autenticação de quem acessa a plataforma (usuário único, login próprio, SSO).
- ~~Execução síncrona ou assíncrona~~ _Resolvido (spec 002)_: assíncrona, em processo, com acompanhamento por polling.
- ~~Fontes de dados externas~~ _Resolvido (spec 005)_: uma base de conhecimento única (Pinecone Local + embeddings da OpenAI), sem integrações por sistema.
- Formato dos critérios de sucesso de um caso de teste (comparação exata, regex, avaliação por LLM).
