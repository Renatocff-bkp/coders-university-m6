# [003] Aplicação web de agentes

| Campo     | Valor                               |
| --------- | ----------------------------------- |
| Status    | `implemented`                       |
| Criada em | 2026-12-05                          |
| Apps      | `web`                               |
| Plano     | `.plans/003-web-agents-app-plan.md` |

## Objetivo

Criar a `apps/web` (React + Vite + Tailwind + shadcn/ui), a interface de gerenciamento dos agentes de IA, integrada à API interna da spec 001. **Quem cria agentes** e **quem usa agentes** (perfis de `.docs/BUSINESS.md`) passam a ver a lista de agentes, abrir os detalhes, criar, editar e arquivar, sem usar `curl` ou o Swagger.

A interface precisa ser **profissional e com identidade própria**: a direção visual abaixo foi definida com a skill `frontend-design` e os requisitos de qualidade com a skill `web-design-guidelines`. Ambas são **obrigatórias durante a implementação** — não basta carregá-las: o plano de design é seguido e cada tela é revisada contra as diretrizes antes de entregar (ver RNF1 e CA16).

Autenticação está fora por enquanto.

## Contexto

- A `apps/web` não existe. `.docs/ARCHITECTURE.md` já prevê a estrutura (`src/app`, `src/features/<contexto>`, `src/components/ui`, `src/lib`), o proxy do Vite (`/api` → `http://localhost:8080`) e `VITE_API_URL`. `.docs/DESIGN_SYSTEM.md` define base Tailwind + shadcn/ui + `lucide-react`, componentes previstos, mapeamento de status e regras (estados de carregamento/vazio/erro, confirmação de ações destrutivas, AA, textos em português).
- A API da spec 001 (`approved`, ainda não implementada) expõe, sem prefixo: `POST /agents`, `GET /agents?status&limit&offset`, `GET /agents/:id`, `PATCH /agents/:id`, `DELETE /agents/:id` (arquiva). O agente tem `name`, `description`, `status`, `instructions`, `model` (lista permitida de 6 modelos Anthropic/OpenAI), `triggers.endpoint.enabled` e `triggers.cron { enabled, expression, timezone }`.
- **Execução** (manual e por cron) será a spec 002 da API. Nesta spec a web só reserva o lugar: o botão "Executar" aparece desabilitado.
- O monorepo usa Bun workspaces + Turborepo; os gates de `.docs/QA.md` (`format:check`, `lint`, `check-types`, `test`, `test:e2e`, `build`) rodam em todos os workspaces, então a `apps/web` precisa desses scripts.
- A API usa oxlint e Vitest; a web segue as mesmas ferramentas para manter um padrão único.
- Conferido nos pacotes publicados (2026-12-05):
  - `react-router@8.5.3` (dist-tag `latest`; exige React ≥ 19.2.7) exporta `useBlocker`, que só funciona com **data router** (`createBrowserRouter` + `RouterProvider`). A web usa esse modo (sem framework mode/SSR).
  - `cronstrue@3.64.0` tem o locale `pt_BR`.
  - `cron@4.4.2` depende de `luxon` e expõe `CronTime#sendAt(n)` com fuso, o que permite calcular as próximas execuções no navegador com o mesmo pacote da API.
  - `@hookform/resolvers@7.0.12` suporta `zod` ^3.25 / ^4 (`@hookform/resolvers/zod`).
- A spec 001 foi ajustada neste refinamento: erros `400` trazem `issues: [{ path, message }]` (CA21 da 001), o que permite o mapeamento por campo do RF17.

## Escopo

### Dentro

- Scaffold da `apps/web` no monorepo (Vite + React + TypeScript estrito, Tailwind v4, shadcn/ui), com scripts para os gates e integração no Turborepo.
- Layout de aplicação: sidebar, cabeçalho com breadcrumb, seletor de tema, skip link.
- Telas: lista de agentes, detalhe, criar, editar; ação de arquivar com confirmação.
- Cliente HTTP e hooks com TanStack Query; formulários com React Hook Form + Zod.
- Leitura da agenda (cron) em linguagem natural e próximas execuções calculadas no navegador.
- Tema claro e escuro (segue o sistema, com seletor manual persistido).
- Testes unitários/componentes (Vitest + Testing Library + MSW) e E2E (Playwright) dos fluxos principais.
- Atualização de `.docs/DESIGN_SYSTEM.md` (tokens, fontes, componentes instalados) e `.docs/ARCHITECTURE.md` (web deixa de ser "planejada").

### Fora

- Execução de agentes, histórico de execuções, logs e streaming (entram com a spec 002 da API).
- Autenticação, usuários e permissões.
- Busca textual e ordenação por coluna (a API da 001 não oferece).
- Desarquivar agente (a API não oferece).
- Versionamento de agentes.
- Internacionalização além do português.
- Deploy/hospedagem da web em produção.
- Pacote compartilhado de contratos (`packages/contracts`) — ver Riscos.

## Requisitos funcionais

### Navegação e layout

- **RF1** — Rotas (React Router):

| Rota               | Tela                                          |
| ------------------ | --------------------------------------------- |
| `/`                | redireciona para `/agents`                    |
| `/agents`          | lista de agentes                              |
| `/agents/new`      | criar agente                                  |
| `/agents/:id`      | detalhe do agente                             |
| `/agents/:id/edit` | editar agente                                 |
| `*`                | página "não encontrada" com link para a lista |

- **RF2** — Layout com `Sidebar` (shadcn) contendo o item "Agentes" (único por enquanto, estrutura pronta para "Execuções" no futuro), cabeçalho com `Breadcrumb` (ex.: Agentes › Resumidor de PRs › Editar) e seletor de tema. A sidebar recolhe para ícones em telas médias e vira `Sheet` no mobile. Skip link "Ir para o conteúdo" é o primeiro elemento focável.
- **RF1.1** — Roteamento com data router (`createBrowserRouter`). Telas de formulário carregadas com `lazy` da rota. Cada rota define o título da aba: "Agentes", "Novo agente — Agentes", "{nome} — Agentes", "Editar {nome} — Agentes", "Página não encontrada — Agentes". Um `errorElement` na rota raiz mostra "Algo deu errado ao exibir esta página" com botões "Recarregar" e "Voltar para agentes" (erros inesperados de render não deixam a tela em branco).
- **RF3** — Tema: claro e escuro, seguindo `prefers-color-scheme` por padrão; o seletor oferece Claro / Escuro / Sistema e persiste em `localStorage`. O tema é aplicado antes da primeira pintura (script inline no `index.html`) para não piscar. `color-scheme` e `<meta name="theme-color">` acompanham o tema.

### Lista de agentes (`/agents`)

- **RF4** — Tabela densa com colunas: **Agente** (nome + descrição truncada em 1 linha), **Modelo** (nome amigável, ex.: "Claude Sonnet 5.5"), **Como roda** (indicadores "Manual" e/ou "Agendado"; "—" se nenhum), **Status** (`Badge`), **Atualizado** (data relativa via `Intl.RelativeTimeFormat`, com data completa no `title`). Cada linha é um link (`<a>`) para o detalhe — Ctrl/Cmd+clique abre em nova aba.
- **RF5** — Filtro de status com abas/segmentos "Ativos" (padrão) · "Arquivados" · "Todos" e paginação de 20 por página. Filtro e página ficam na URL (`?status=archived&page=2`); recarregar ou compartilhar o link mantém o estado. Página fora do intervalo volta para a última página válida. Valores inválidos na URL (`status` desconhecido, `page` não numérico ou < 1) são substituídos pelos padrões (`active`, 1) com `replace`, sem criar entrada no histórico. `page` vira `offset = (page - 1) × 20` e `limit = 20` na chamada à API; `status=active` e `page=1` são omitidos da URL.
- **RF6** — Botão primário "Novo agente" no cabeçalho da página.
- **RF7** — Estados: carregando (`Skeleton` com o formato da tabela), vazio (sem agentes: "Nenhum agente ainda" + botão "Criar agente"; filtro sem resultado: mensagem específica do filtro) e erro (`Alert` com o motivo e botão "Tentar de novo").

### Detalhe do agente (`/agents/:id`)

- **RF8** — Cabeçalho com nome (`h1`), descrição, `Badge` de status e ações: "Editar" (link), menu "⋯" com "Arquivar agente" e "Executar" desabilitado com dica "A execução estará disponível em breve". Agente arquivado: sem "Editar"/"Arquivar", com aviso "Este agente está arquivado e não pode ser editado".
- **RF9** — Corpo em duas colunas: à esquerda, as **instruções** renderizadas como documento legível (texto puro preservando quebras de linha, fonte serifada, largura máx. ~68 caracteres); à direita, um trilho com **Modelo**, **Execução manual** (permitida / desligada), **Agenda** (ver RF10) e datas de criação, atualização e arquivamento. Em telas estreitas o trilho vai para cima das instruções.
- **RF10** — Leitura da agenda: com cron ligado, mostra a frase em português (ex.: "Às 09:00, de segunda a sexta-feira"), o fuso (ex.: "Horário de São Paulo") e as **próximas 3 execuções** formatadas com `Intl.DateTimeFormat` no fuso do agente. A expressão crua aparece em fonte mono como detalhe secundário. Cron desligado: "Sem agenda".
- **RF11** — Instruções longas (até 20.000 caracteres) não quebram o layout; o documento rola com a página, não em caixa interna.
- **RF12** — `404` da API mostra "Agente não encontrado" com link para a lista; outros erros, `Alert` com "Tentar de novo".
- **RF12.1** — Modelo fora da lista conhecida pela web (ex.: removido da lista permitida): o detalhe mostra o id cru (mono, `translate="no"`) com o aviso "Este modelo não está mais disponível. Escolha outro ao editar o agente." Na lista, a coluna Modelo mostra o id cru.

### Criar e editar (`/agents/new`, `/agents/:id/edit`)

- **RF13** — Formulário em página própria, em seções: **Identidade** (nome, descrição), **Instruções** (textarea grande, auto-expansível, contador de caracteres `n / 20.000`), **Modelo** (`Select` agrupado por provedor, nomes amigáveis), **Como o agente roda** (`Switch` "Permitir execução manual" — padrão ligado; `Switch` "Executar em uma agenda" que revela expressão cron + fuso).
- **RF14** — Campo de agenda: input da expressão cron com exemplo no placeholder (`0 9 * * 1-5…`), atalhos ("A cada hora", "Todo dia às 9h", "Dias úteis às 9h", "Toda segunda às 9h") que preenchem a expressão, `Combobox` de fuso (lista de `Intl.supportedValuesOf('timeZone')`, padrão o fuso do navegador na criação) e **pré-visualização ao vivo** da frase e das próximas 3 execuções (mesmo componente do RF10). Expressão inválida mostra o erro inline sem esperar o envio.
- **RF15** — Validação no cliente com Zod espelhando as regras da spec 001 (nome 1–100 com trim, descrição até 500, instruções 1–20.000, modelo da lista, cron de 5 campos válido e obrigatório se a agenda estiver ligada, fuso IANA). Erros aparecem ao lado do campo; ao enviar com erro, o foco vai para o primeiro campo inválido.
- **RF16** — Envio: o botão ("Criar agente" / "Salvar alterações") fica habilitado até o envio começar, então mostra spinner e "Criando…" / "Salvando…". No `PATCH`, só os campos alterados são enviados. Sucesso → toast ("Agente criado" / "Alterações salvas") e navegação para o detalhe.
- **RF17** — Erros da API: `409` de nome duplicado vira erro inline no campo nome ("Já existe um agente ativo com este nome. Escolha outro nome."); `409` de agente arquivado leva ao detalhe com o aviso de arquivado; `400` mapeia as mensagens para os campos quando possível, senão `Alert` no topo do formulário; erro de rede mantém o que foi digitado.
  - **Distinguir os dois `409`**: no `POST` só existe conflito de nome. No `PATCH`, a web refaz o `GET /agents/:id`; se o agente estiver `archived`, segue o fluxo de arquivado, senão trata como conflito de nome. Assim não depende do texto da mensagem.
  - **Mapear `400`**: cada item de `issues` com `path` igual a um campo do formulário (`name`, `description`, `instructions`, `model`, `triggers.cron.expression`, `triggers.cron.timezone`) vira erro daquele campo via `setError`; itens com `path` vazio ou desconhecido vão para o `Alert` do topo; sem `issues`, o `Alert` mostra `message`. O foco vai para o primeiro campo com erro.
  - Erro de rede/timeout: toast "Não foi possível salvar. Verifique sua conexão e tente de novo." e o formulário continua preenchido e editável.
- **RF17.1** — Regras de envio do formulário:
  - Agenda desligada: `triggers.cron` é enviado só com `{ enabled: false }`; a expressão e o fuso salvos não são apagados. Ao religar na edição, os campos voltam preenchidos com o que estava salvo.
  - Na criação, o fuso padrão é o do navegador (`Intl.DateTimeFormat().resolvedOptions().timeZone`) e só é enviado com a agenda ligada (com ela desligada, a API usa `UTC`).
  - Modelo fora da lista (RF12.1): o `Select` abre vazio com o erro "Escolha um modelo disponível", e o envio fica bloqueado até a troca — inclusive quando só outros campos mudaram, porque a API valida o estado mesclado.
  - Strings são enviadas com `trim` aplicado em `name` e `description` (como a API faz), para o "só campos alterados" do RF16 não enviar diferenças só de espaço.
- **RF18** — Alterações não salvas: sair da página (link interno ou fechar a aba) com o formulário modificado pede confirmação (bloqueio do router + `beforeunload`).
- **RF19** — Editar agente arquivado (URL direta) mostra o aviso e não renderiza o formulário.

### Arquivar

- **RF20** — "Arquivar agente" abre `AlertDialog`: título "Arquivar “{nome}”?", texto explicando que o agente deixa de aparecer na lista de ativos, não poderá ser editado e que o histórico é mantido; botões "Cancelar" e "Arquivar agente" (destrutivo). Sucesso → toast "Agente arquivado", cache da lista e do detalhe invalidados, permanece no detalhe agora arquivado.

### Integração com a API

- **RF21** — Cliente HTTP único em `src/lib/api-client.ts` (fetch) com base `VITE_API_URL` (padrão `/api`). Em desenvolvimento o Vite faz proxy de `/api` para `http://localhost:8080` **removendo o prefixo `/api`** (as rotas da API não têm prefixo). Erros viram um tipo `ApiError { status, message, fieldErrors? }`.
- **RF22** — Hooks em `src/features/agents/hooks.ts`: `useAgents({ status, page })`, `useAgent(id)`, `useCreateAgent()`, `useUpdateAgent(id)`, `useArchiveAgent(id)`, com chaves de query consistentes e invalidação após mutações. Lista mantém os dados anteriores enquanto a próxima página carrega (`placeholderData: keepPreviousData`).
- **RF23** — Tipos e schemas do agente em `src/features/agents/schemas.ts` (Zod), espelhando o contrato da 001; a lista de modelos com nomes amigáveis em `src/features/agents/models.ts`.
- **RF24** — Padrões do TanStack Query: `staleTime` de 30s; `retry` só para erro de rede/5xx (até 2 tentativas), nunca para 4xx; `refetchOnWindowFocus` ligado para a lista e o detalhe. Mutações não têm retry. Chaves: `['agents', 'list', { status, page }]` e `['agents', 'detail', id]`; criar/editar/arquivar invalidam `['agents', 'list']` e atualizam o detalhe com a resposta da API (`setQueryData`).
- **RF25** — Mapeamento de nomes amigáveis em `models.ts`:

| `model`                       | Nome na interface | Provedor  |
| ----------------------------- | ----------------- | --------- |
| `anthropic/claude-opus-5-5`   | Claude Opus 5.5   | Anthropic |
| `anthropic/claude-sonnet-5-5` | Claude Sonnet 5.5 | Anthropic |
| `anthropic/claude-haiku-5-5`  | Claude Haiku 5.5  | Anthropic |
| `openai/gpt-5.6`              | GPT-5.6           | OpenAI    |
| `openai/gpt-5.5`              | GPT-5.5           | OpenAI    |
| `openai/gpt-5.4-mini`         | GPT-5.4 mini      | OpenAI    |

- **RF26** — Utilitários de agenda em `src/lib/cron.ts`, carregados sob demanda (o `luxon` do pacote `cron` não entra no bundle inicial): `describeCron(expression)` (cronstrue, `pt_BR`, 24h), `nextRuns(expression, timezone, 3)` (`CronTime#sendAt`) e `validateCron(expression)` (5 campos + `validateCronExpression`, as mesmas regras da 001). O nome do fuso exibido vem de `Intl.DateTimeFormat('pt-BR', { timeZone, timeZoneName: 'longGeneric' })` (ex.: "Horário de Brasília"); se indisponível, mostra o id IANA.
- **RF27** — Datas em `pt-BR` fixo (a interface só existe em português): relativas com `Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })` ("há 5 minutos", "ontem") e absolutas com `Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' })` no fuso do navegador (exceto as próximas execuções, no fuso do agente).

## Direção visual (frontend-design)

**Assunto, público e tarefa principal**: console interno para operar agentes de IA. Quem usa são as pessoas do time que escrevem instruções e configuram agendas; a tarefa principal é **ler e ajustar o que cada agente faz e quando roda**. O vocabulário do domínio — instruções escritas, agendas, modelos — guia as escolhas: o texto das instruções é tratado como um documento a ser lido, e "quando roda" ganha uma leitura humana em vez de uma expressão cron crua.

### Tokens

Cores (claro / escuro):

| Token     | Claro     | Escuro    | Uso                                                |
| --------- | --------- | --------- | -------------------------------------------------- |
| `canvas`  | `#F3F5F8` | `#121826` | fundo da aplicação (cinza-azulado frio, não creme) |
| `surface` | `#FFFFFF` | `#1A2131` | tabela, trilho, formulário                         |
| `ink`     | `#18202F` | `#E6EAF1` | texto principal                                    |
| `slate`   | `#596377` | `#9AA4B6` | texto secundário, rótulos                          |
| `line`    | `#DCE1E9` | `#2A3346` | bordas e divisores                                 |
| `cobalt`  | `#2E49D6` | `#8296FF` | ação primária, foco, indicador "Manual"            |
| `amber`   | `#9A5B08` | `#E3A94B` | indicador "Agendado" e leitura da agenda           |
| `success` | `#1D7A4B` | `#5BC891` | status ativo                                       |
| `danger`  | `#B42318` | `#F97066` | erro, ações destrutivas                            |

As cores carregam informação: **cobalto = manual, âmbar = agendado**, usadas de forma consistente em lista, detalhe e formulário. Todos os pares texto/fundo passam AA (4,5:1; 3:1 para elementos de UI) nos dois temas — verificar na implementação. Os tokens viram variáveis CSS mapeadas para os tokens do shadcn (`--background`, `--primary`, ...).

Tipografia (auto-hospedada via `@fontsource-variable`, sem CDN):

| Papel     | Fonte           | Uso                                                         |
| --------- | --------------- | ----------------------------------------------------------- |
| Interface | Instrument Sans | tudo na UI; base 14px, escala 12 / 14 / 16 / 20 / 28        |
| Documento | Source Serif 4  | só o corpo das instruções; 17px, entrelinha 1,65, ≤68ch     |
| Código    | JetBrains Mono  | só expressão cron e id técnico do modelo (`translate="no"`) |

Pesos: 400 texto, 500 rótulos e células de destaque, 600 títulos. Títulos com `text-wrap: balance`; números de tabela com `tabular-nums`.

### Layout

```
┌──────────┬──────────────────────────────────────────────────────┐
│ ▣ Agentes│ Agentes                                [Novo agente] │
│          │ [Ativos] Arquivados  Todos                           │
│          ├──────────────────────────────────────────────────────┤
│          │ Agente              Modelo       Como roda  Status   │
│          │ Resumidor de PRs    Sonnet 5.5   ● ●        Ativo    │
│          │ Resume pull req…                                     │
│          │ Triagem de issues   GPT-5.6      ●          Ativo    │
│          │                                    ‹ 1 2 3 ›         │
└──────────┴──────────────────────────────────────────────────────┘

Detalhe:
┌──────────┬──────────────────────────────────────────────────────┐
│          │ Agentes › Resumidor de PRs                           │
│          │ Resumidor de PRs  Ativo          [Editar] [⋯]        │
│          │ Resume pull requests abertos                         │
│          ├─────────────────────────────────┬────────────────────┤
│          │ Instruções                      │ Modelo             │
│          │                                 │ Claude Sonnet 5.5  │
│          │ Você é um assistente que lê     │ Execução manual    │
│          │ cada pull request aberto e      │ Permitida          │
│          │ escreve um resumo em…           │ Agenda             │
│          │ (serifa, ≤68ch)                 │ Às 09:00, seg–sex  │
│          │                                 │ Horário de SP      │
│          │                                 │ seg 7 dez, 09:00   │
│          │                                 │ ter 8 dez, 09:00   │
└──────────┴─────────────────────────────────┴────────────────────┘
```

- Conteúdo alinhado à esquerda; lista com largura máx. ~1200px; detalhe em grade `minmax(0, 68ch)` + trilho de 320px.
- Raio de borda com hierarquia: 6px em controles, 10px em superfícies; sem sombras decorativas — superfícies se separam por `line` e pelo contraste `canvas`/`surface`. Sombra só em elementos flutuantes (menu, diálogo, toast).

### Princípios

1. **O elemento memorável é o documento de instruções** com a agenda legível ao lado. Todo o resto fica quieto e disciplinado.
2. **Densidade de ferramenta**: tabela compacta (linhas de 44px), pouco espaço ocioso, nada de cards em grade.
3. **Cor com significado**, nunca decoração: sem gradientes, sem acentos aleatórios.
4. **Movimento só em resposta à ação** (abrir menu/diálogo, revelar campos da agenda, toast), 150–200ms em `transform`/`opacity`, desligado em `prefers-reduced-motion`. Nenhuma animação de entrada de página.

### Revisão do plano contra padrões genéricos

| Escolha inicial considerada                        | Problema                                   | Decisão                                                           |
| -------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| Fundo quase preto com um acento verde-ácido        | Padrão genérico de "ferramenta dev"        | Tema segue o sistema; escuro azul-ardósia `#121826`, não `#111`   |
| Indigo como único acento                           | Cor de SaaS padrão, sem significado        | Dois acentos com função: cobalto (manual) e âmbar (agendado)      |
| Cards arredondados em grade para os agentes        | "SaaS card kit"; contraria o DESIGN_SYSTEM | Tabela densa                                                      |
| Rótulos em CAPS com tracking e mono para metadados | Marcas de página gerada                    | Rótulos em caixa de frase, Instrument Sans 500; mono só p/ código |
| Expressão cron crua como informação principal      | Linguagem do sistema, não do usuário       | Frase em português + próximas execuções; expressão é secundária   |
| Instruções em `<pre>` mono numa caixa com rolagem  | Ilegível para textos longos                | Documento serifado com largura de leitura                         |

### Texto da interface

- Português, caixa de frase em títulos e botões (a regra de "Title Case" das diretrizes é para inglês e **não se aplica**), voz ativa, segunda pessoa implícita, sem desculpas nas mensagens de erro.
- Termos para o usuário: "Como roda" (não "triggers"), "Execução manual", "Agenda", "Instruções", "Arquivar". Uma ação mantém o nome no fluxo: botão "Arquivar agente" → toast "Agente arquivado".
- Reticências `…` (não `...`), aspas curvas “ ”, estados de carregamento terminam em `…`.

| Situação                | Texto                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| Lista vazia             | "Nenhum agente ainda" / "Crie o primeiro agente para começar." [Criar agente]                             |
| Filtro arquivados vazio | "Nenhum agente arquivado."                                                                                |
| Erro ao carregar        | "Não foi possível carregar os agentes. Verifique se a API está rodando e tente de novo." [Tentar de novo] |
| Nome duplicado          | "Já existe um agente ativo com este nome. Escolha outro nome."                                            |
| Executar desabilitado   | "A execução estará disponível em breve."                                                                  |

## Requisitos não-funcionais

- **RNF1** — Processo de design obrigatório: a implementação carrega **e aplica** `frontend-design` (seguir os tokens, layout e princípios acima; desvios precisam ser registrados na spec), `shadcn` (instalar/compor componentes), `web-design-guidelines` (revisar cada tela e corrigir os achados antes de entregar) e `vercel-react-best-practices`. O plano de implementação deve ter uma etapa explícita de revisão visual com screenshots nos dois temas e em 375px / 768px / 1280px.
- **RNF2** — Acessibilidade (WCAG 2.2 AA), conforme `web-design-guidelines`: HTML semântico (`<table>`, `<button>`, `<a>`), hierarquia de headings, skip link, foco visível (`focus-visible:ring`) em tudo que é interativo, nunca `outline-none` sem substituto, `aria-label` em botões só de ícone, ícones decorativos com `aria-hidden`, toasts e erros de validação em `aria-live="polite"`, rótulos clicáveis em todos os campos, navegação completa por teclado, contraste AA nos dois temas.
- **RNF3** — Formulários: `name` e `autocomplete="off"` nos campos, nunca bloquear colar, `spellCheck={false}` na expressão cron, placeholders com exemplo terminando em `…`.
- **RNF4** — Movimento: respeitar `prefers-reduced-motion`; animar só `transform`/`opacity`; nunca `transition: all`.
- **RNF5** — Conteúdo: textos longos com `truncate`/`line-clamp`/`break-words`, filhos flex com `min-w-0`; datas e números sempre via `Intl.*`; identificadores (modelo, cron) com `translate="no"`.
- **RNF6** — Responsivo de 375px a 1440px, sem rolagem horizontal da página; a tabela vira lista empilhada abaixo de 640px (marcação própria `<ul>` de links com nome, modelo, como roda e status — não uma tabela escondida por CSS, para leitores de tela não lerem conteúdo duplicado). `touch-action: manipulation` e `overscroll-behavior: contain` em diálogos e sheets.
- **RNF7** — Performance: bundle inicial ≤ 250 KB gzip (verificado no `build`); rotas de formulário carregadas sob demanda (`React.lazy`); fontes com `font-display: swap` e preload das variáveis principais; sem leituras de layout durante o render.
- **RNF8** — Segurança: nenhum segredo em variáveis `VITE_*`; nenhum HTML vindo da API é injetado (instruções renderizadas como texto, nunca `dangerouslySetInnerHTML`).
- **RNF9** — Testes não chamam a API real: unitários com MSW; E2E com Playwright interceptando as rotas (`page.route`) com fixtures que seguem o contrato da 001, para que `test:e2e` rode sem Postgres.
- **RNF10** — Lint com oxlint habilitando os plugins `react`, `react-hooks` e `jsx-a11y` (as regras de acessibilidade viram gate, não só revisão manual) e `--type-aware`, como na API.
- **RNF11** — Fixtures e handlers compartilhados: `src/test/fixtures/agents.ts` (agentes válidos, arquivado, com cron, sem agenda, com modelo antigo, com instruções de 20.000 caracteres) e `src/test/msw/handlers.ts` (os 5 endpoints da 001, incluindo respostas `400` com `issues`, `404` e os dois `409`). Os E2E reaproveitam as mesmas fixtures nos `page.route`.

### Estratégia de testes

| Camada            | Ferramenta                           | O que cobre                                                                                                                                                                   |
| ----------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitário (lógica) | Vitest                               | `cron.ts` (descrição, próximas execuções em fusos diferentes, validação), `format.ts`, `api-client.ts` (`ApiError`, `issues`), diff do `PATCH`, parsing dos parâmetros da URL |
| Componente        | Vitest + Testing Library + MSW       | `agents-table` (estados), `agent-form` (validação, mapeamento de `400`/`409`, regras do RF17.1), `schedule-preview`, `archive-agent-dialog`                                   |
| E2E               | Playwright (Chromium) + `page.route` | CA2–CA15, CA18, CA19 nos fluxos reais de navegação                                                                                                                            |
| Acessibilidade    | `@axe-core/playwright`               | CA17 nas 4 telas, nos dois temas                                                                                                                                              |

O Playwright usa o `webServer` apontando para `vite preview` (build de produção). O navegador é instalado com `bunx playwright install chromium` (documentar no `DEVELOPMENT.md`; sem ele o gate `test:e2e` falha).

## Impacto técnico

| Área                  | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API (`apps/api`)      | Nenhuma.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Web (`apps/web`)      | Nova app: `index.html`, `vite.config.ts` (React, Tailwind, alias `@/`, proxy `/api`), `components.json` (shadcn), `src/main.tsx`, `src/app/` (router, providers: QueryClient, tema, toaster; layout com sidebar), `src/features/agents/` (páginas, componentes `agents-table`, `agent-form`, `schedule-preview`, `archive-agent-dialog`, `api.ts`, `hooks.ts`, `schemas.ts`, `models.ts`), `src/components/ui/` (shadcn), `src/lib/` (`api-client.ts`, `format.ts`, `cron.ts`), `src/styles/globals.css` (tokens). Testes `*.spec.tsx` ao lado do código e `e2e/*.spec.ts` (Playwright). Scripts: `dev`, `build`, `preview`, `lint` (oxlint), `check-types`, `test`, `test:e2e`, `format`. |
| Monorepo              | Script `dev:web` no `package.json` raiz. `turbo.json`: o `outputs: ["dist/**"]` do `build` já cobre a web; incluir `VITE_API_URL` nas `env`/`inputs` do `build` para o cache considerar a variável. Seguir a doc do Turborepo instalado antes de alterar o `turbo.json` (ver `AGENTS.md` raiz).                                                                                                                                                                                                                                                                                                                                                                                            |
| Banco                 | Nenhuma.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Integrações           | API interna da spec 001 via proxy do Vite.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Variáveis de ambiente | `VITE_API_URL` (web, padrão `/api`) em `.env.example`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Docs                  | `DESIGN_SYSTEM.md`: tokens de cor, fontes, escala, raio, mapeamento cobalto/âmbar, componentes instalados com caminho. `ARCHITECTURE.md`: web passa a "existe", proxy com remoção de `/api`, bibliotecas escolhidas. `DEVELOPMENT.md`: comandos `dev:web` e Playwright.                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Componentes shadcn/ui

`Sidebar`, `Breadcrumb`, `Button`, `DropdownMenu`, `Table`, `Badge`, `Pagination`, `Tabs` (filtro de status), `Form`, `Input`, `Textarea`, `Select`, `Switch`, `Label`, `Command` + `Popover` (combobox de fuso), `Tooltip`, `AlertDialog`, `Alert`, `Skeleton`, `Sonner`, `Separator`, `Sheet` (sidebar no mobile).

## Critérios de aceite

- [ ] **CA1** — `bun run dev` sobe API e web; em `http://localhost:5173/agents` a lista carrega pelo proxy `/api` sem erro de CORS.
- [ ] **CA2** — Dados 25 agentes ativos e 3 arquivados, a lista mostra 20 ativos na página 1 e 5 na página 2; "Arquivados" mostra 3; "Todos" mostra 28 no total; a URL reflete filtro e página e recarregar mantém o estado.
- [ ] **CA3** — Sem agentes, a lista mostra o estado vazio com "Criar agente"; com a API fora do ar, mostra o erro com "Tentar de novo", que refaz a requisição.
- [ ] **CA4** — Clicar numa linha abre o detalhe; Ctrl/Cmd+clique abre em nova aba.
- [ ] **CA5** — No detalhe de um agente com cron `0 9 * * 1-5` em `America/Sao_Paulo`, aparecem a frase em português, o fuso e as 3 próximas execuções corretas para esse fuso; com cron desligado, "Sem agenda".
- [ ] **CA6** — Instruções com 20.000 caracteres e linhas longas sem espaço não causam rolagem horizontal; o documento respeita ~68 caracteres por linha.
- [ ] **CA7** — Criar um agente válido navega para o detalhe e mostra o toast "Agente criado"; o agente aparece na lista.
- [ ] **CA8** — Enviar o formulário com nome vazio, instruções vazias e agenda ligada sem expressão mostra os três erros inline e foca o campo nome.
- [ ] **CA9** — Digitar `61 * * * *` mostra erro inline imediatamente; escolher o atalho "Dias úteis às 9h" preenche `0 9 * * 1-5` e atualiza a pré-visualização.
- [ ] **CA10** — Criar com nome já usado por agente ativo mostra o erro inline no campo nome (a partir do `409`), mantendo o restante do formulário.
- [ ] **CA11** — Editar só as instruções envia um `PATCH` contendo apenas `instructions` e mostra "Alterações salvas".
- [ ] **CA12** — Com alterações não salvas, clicar em "Agentes" na sidebar pede confirmação; cancelar mantém o formulário.
- [ ] **CA13** — Arquivar pede confirmação no `AlertDialog`; confirmar mostra "Agente arquivado", o badge muda para arquivado, "Editar" some e o agente sai da aba "Ativos".
- [ ] **CA14** — `/agents/<uuid-inexistente>` mostra "Agente não encontrado"; `/agents/<id-arquivado>/edit` mostra o aviso sem formulário; rota desconhecida mostra a página não encontrada.
- [ ] **CA15** — Tema: segue o sistema na primeira visita; trocar para escuro persiste após recarregar; não há flash do tema errado.
- [ ] **CA16** — Revisão com `web-design-guidelines` de todos os arquivos de `src/` sem achados pendentes (relatório anexado ao PR), e screenshots das telas (lista, detalhe, formulário, diálogo) nos dois temas e em 375px / 1280px anexados ao PR.
- [ ] **CA17** — Toda a aplicação é operável só com teclado (Tab/Shift+Tab/Enter/Espaço/Esc), com foco sempre visível; verificação automática com `@axe-core/playwright` sem violações sérias ou críticas nas 4 telas.
- [ ] **CA18** — Com `prefers-reduced-motion: reduce`, nenhuma transição de movimento é executada.
- [ ] **CA19** — Em 375px a lista vira lista empilhada, o detalhe empilha trilho e instruções e não há rolagem horizontal.
- [ ] **CA20** — `bun run build` gera bundle inicial ≤ 250 KB gzip.
- [ ] **CA21** — Editar um agente cujo `model` não está na lista mostra o `Select` vazio com "Escolha um modelo disponível" e não envia o `PATCH` até a troca; o detalhe desse agente mostra o id cru com o aviso.
- [ ] **CA22** — Dado um `400` da API com `issues: [{ path: "triggers.cron.expression" }]`, o erro aparece no campo da expressão; com `path: ""`, aparece no `Alert` do topo.
- [ ] **CA23** — Num `PATCH` que recebe `409` e o `GET` seguinte mostra o agente arquivado, a web vai para o detalhe com o aviso de arquivado; se o agente continua ativo, mostra o erro de nome duplicado.
- [ ] **CA24** — Desligar a agenda de um agente com cron e salvar envia `triggers.cron` só com `{ enabled: false }`; religar na edição mostra a expressão e o fuso salvos.
- [ ] **CA25** — URL `/agents?status=foo&page=abc` é corrigida para `/agents` sem nova entrada no histórico (Voltar não retorna à URL inválida).
- [ ] **CA26** — Cada tela define o título da aba conforme o RF1.1; um erro de render forçado em teste mostra o `errorElement` com "Voltar para agentes".
- [ ] **CA27** — `bun run lint` na web falha se um `<img>` sem `alt` ou um `<div onClick>` for introduzido (plugin `jsx-a11y` ativo).
- [ ] **CA28** — O chunk inicial não contém `luxon` nem `cronstrue` (verificado no relatório do build); eles carregam ao abrir o detalhe ou o formulário.
- [ ] Gates de `.docs/QA.md` passam em todos os workspaces

## Riscos e trade-offs

- **API da 001 ainda não implementada**: a web depende dos endpoints da 001. _Mitigação_: desenvolver contra MSW com fixtures do contrato da 001 e validar contra a API real antes do PR (CA1). Implementar a 001 primeiro é o caminho recomendado.
- **Contrato duplicado** (schemas Zod na web espelhando os DTOs da API) pode divergir. _Mitigação_: fixtures de teste seguem o contrato da 001; quando o drift incomodar, criar `packages/contracts` ou gerar tipos a partir do OpenAPI interno (`/internal/docs`) — decisão para uma spec futura.
- **Próximas execuções calculadas no navegador** podem divergir do agendador real (spec 002). _Mitigação_: usar o pacote `cron` (o mesmo da API e do `@nestjs/schedule`) para calcular; texto deixa claro que são previsões.
- **Proxy remove `/api`**: em produção a web precisará de um reverse proxy equivalente ou de `VITE_API_URL` absoluto + CORS na API. Fora do escopo; registrar no `ARCHITECTURE.md`.
- **E2E com rotas interceptadas** não pegam quebras reais de integração. Aceito para que o gate rode sem banco; CA1 cobre a integração manualmente. Um E2E integrado (API + Postgres) pode vir depois.
- **Fontes próprias** aumentam o bundle. _Mitigação_: fontes variáveis em subset latino, preload só de Instrument Sans; Source Serif 4 e JetBrains Mono carregam sob demanda.
- **"Executar" desabilitado** pode frustrar. Aceito: deixa claro onde a ação vai morar quando a spec 002 chegar.
- **Sem autenticação**: qualquer pessoa com acesso à rede interna opera os agentes. Bloqueante antes de expor fora da rede interna.
- **Dois `409` sem código**: distinguir conflito de nome de agente arquivado exige um `GET` extra no `PATCH` (RF17). Aceito pela simplicidade; se a API passar a devolver um `code`, a web troca a heurística.
- **`useBlocker` exige data router**: escolher `createBrowserRouter` desde o início evita migrar depois. `beforeunload` só mostra o diálogo genérico do navegador (texto não customizável).
- **Cálculo de fuso no navegador** depende dos dados de fuso do navegador/luxon; navegadores antigos podem não ter `timeZoneName: 'longGeneric'`. _Mitigação_: cair para o id IANA (RF26).
- **Playwright exige navegador instalado**: o gate `test:e2e` falha numa máquina sem `playwright install`. _Mitigação_: documentar e, se houver CI, cachear os navegadores.

## Dependências

- Specs: **001** (CRUD de agentes, API) — endpoints consumidos. A futura spec 002 (execução) estende a web com executar/histórico.
- Bibliotecas (versões conferidas em 2026-12-05; instalar a mais recente compatível): `vite@8.4.1`, `react@19.3.1`, `react-router@8.5.3`, `@tanstack/react-query@5.108.5`, `tailwindcss@4.3.5`, `shadcn@4.24.1` (CLI), `react-hook-form@7.92.0`, `@hookform/resolvers@7.0.12`, `zod` (mesma major da API), `cron` (mesma versão da API, cálculo das próximas execuções), `cronstrue@3.64.0` (frase da agenda, locale `pt_BR`), `lucide-react`, `sonner`, `@fontsource-variable/instrument-sans@5.3.0`, `@fontsource-variable/source-serif-4@5.3.1`, `@fontsource-variable/jetbrains-mono@5.3.0`. Teste: `vitest`, `@testing-library/react@16.3.3`, `msw@3.0.9`, `@playwright/test@1.65.2`, `@axe-core/playwright`. Rodar `check-security-dependencys` ao adicioná-las.
- Skills (uso obrigatório, não só carregamento): `frontend-design`, `web-design-guidelines`, `shadcn`, `vercel-react-best-practices`, `playwright`.
- Ajuste exigido na spec 001: `issues` nos erros `400` (feito neste refinamento, CA21 da 001). A 001 precisa estar implementada para o CA1.

## Histórico de revisões

| Data       | Mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-05 | Criação (`create-spec`) com direção visual (`frontend-design`) e requisitos das diretrizes (`web-design-guidelines`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-12-05 | Refinamento (`refine-spec`): data router + títulos de aba + `errorElement` (RF1.1); normalização da URL (RF5); modelo fora da lista (RF12.1, RF17.1); distinção dos `409` e mapeamento de `issues` (RF17); regras de envio da agenda; padrões do TanStack Query (RF24); nomes amigáveis (RF25); utilitários de agenda sob demanda (RF26); datas `pt-BR` (RF27); lint `jsx-a11y` (RNF10); fixtures compartilhadas (RNF11); estratégia de testes; CA21–CA28; novos riscos. Spec 001 ajustada com `issues` no `400`.                                                                                                         |
| 2026-12-05 | Implementação (`implement-me`). Desvios: formulário com `Field` em vez de `Form` (o shadcn instalado não traz mais `Form`); filtro de status com links (`aria-current`) em vez de `Tabs`, para o filtro ser URL navegável; contrato da API em `types.ts` separado de `schemas.ts` para manter o Zod fora do bundle inicial (191 KB gzip); modelo padrão ao criar `anthropic/claude-sonnet-5-5`; "Executar" com `aria-disabled` + tooltip + descrição para leitor de tela em vez de `disabled`; o `build` da web falha se o bundle inicial passar de 250 KB gzip ou contiver luxon/cronstrue (`scripts/check-bundle.mjs`). |
