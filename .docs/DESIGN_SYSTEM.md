# Design System

Padrão visual e de componentes da `apps/web` (criada na spec 003). Atualize este documento quando adicionar componentes ou tokens.

## Base

- **Tailwind CSS v4** para estilo, com tokens via variáveis CSS em `apps/web/src/styles/globals.css` (tema claro e escuro, classe `.dark` no `<html>`, preferência em `localStorage` `agents-theme`).
- **shadcn/ui** (base Radix, estilo new-york) para componentes, com o código copiado para `apps/web/src/components/ui/`. Carregue a skill `shadcn` antes de adicionar ou alterar componentes.
- **Ícones**: `lucide-react`, sempre decorativos (`aria-hidden`) ou acompanhados de texto ou `aria-label`.
- Tom visual: ferramenta interna densa e legível. Prioriza tabelas, status claros e leitura de logs, não marketing. Sem sombras decorativas e sem gradientes.

## Tokens

| Token          | Claro     | Escuro    | Uso                                        |
| -------------- | --------- | --------- | ------------------------------------------ |
| `canvas`       | `#f3f5f8` | `#121826` | Fundo da página                            |
| `surface`      | `#ffffff` | `#1a2131` | Cards, tabela, sidebar, popovers           |
| `ink`          | `#18202f` | `#e6eaf1` | Texto principal                            |
| `slate`        | `#596377` | `#9aa4b6` | Texto secundário (`muted-foreground`)      |
| `line`         | `#dce1e9` | `#2a3346` | Bordas de superfície                       |
| `control-line` | `#8a94a6` | `#6b7790` | Borda de campos (`input`, contraste ≥ 3:1) |
| `cobalt`       | `#2e49d6` | `#8296ff` | Ação primária, foco, **execução manual**   |
| `amber`        | `#9a5b08` | `#e3a94b` | **Agenda (cron)**                          |
| `success`      | `#1d7a4b` | `#5bc891` | Agente ativo, agenda ligada                |
| `danger`       | `#b42318` | `#f97066` | Erros e ações destrutivas (`destructive`)  |

`cobalt`, `amber` e `success` também têm uma versão `-soft` para fundos de badge. Os tokens do shadcn (`primary`, `muted`, `border`, `input`, `ring`, `destructive`, `sidebar-*`) apontam para estes. Todos os pares texto/fundo passam AA nos dois temas, conferido com axe nos E2E.

## Tipografia e forma

| Papel                   | Fonte                      | Classe       |
| ----------------------- | -------------------------- | ------------ |
| Interface               | Instrument Sans (variable) | `font-sans`  |
| Instruções do agente    | Source Serif 4 (variable)  | `font-serif` |
| IDs, cron, fuso, modelo | JetBrains Mono (variable)  | `font-mono`  |

- As fontes vêm do fontsource e são empacotadas pelo Vite. A Instrument Sans latin tem preload no `index.html`, injetado pelo plugin `preloadInterfaceFont` do `vite.config.ts`.
- Escala de texto: 12 / 14 / 16 / 20 / 28 px (`text-xs`, `text-sm` como corpo, `text-base`, `text-xl`, `text-3xl` como título da página).
- Raio: 6px em controles (`rounded-md`) e 10px em superfícies (`rounded-lg`).
- Números com `tabular-nums`; datas e números formatados com `Intl` em pt-BR (`src/lib/format.ts`).
- Movimento: só `transform`/`opacity` e propriedades explícitas, nunca `transition-all`. Tudo é desligado por `prefers-reduced-motion` (regra global).

## Componentes instalados

| Componente              | Caminho (`apps/web/src/components/ui/`) | Onde é usado                                             |
| ----------------------- | --------------------------------------- | -------------------------------------------------------- |
| `Button`                | `button.tsx`                            | Ações                                                    |
| `DropdownMenu`          | `dropdown-menu.tsx`                     | "Mais ações" no detalhe                                  |
| `Field`, `Label`        | `field.tsx`, `label.tsx`                | Formulário de agente (no lugar de `Form`)                |
| `Input`, `Textarea`     | `input.tsx`, `textarea.tsx`             | Formulário                                               |
| `Select`                | `select.tsx`                            | Modelo                                                   |
| `Switch`                | `switch.tsx`                            | Execução manual / agenda                                 |
| `Popover` + `Command`   | `popover.tsx`, `command.tsx`            | Combobox de fuso horário; seletor múltiplo de coleções   |
| `Table`                 | `table.tsx`                             | Lista de agentes (≥ 640px)                               |
| `Badge`                 | `badge.tsx`                             | Status e modos (variantes extras `success` e `info`)     |
| `Pagination`            | `pagination.tsx`                        | Estrutura da paginação (links do router)                 |
| `Tabs`                  | `tabs.tsx`                              | "Arquivos" / "Colar texto" na coleção (`/rag`)           |
| `Separator`             | `separator.tsx`                         | Divisões no detalhe e no formulário                      |
| `AlertDialog`           | `alert-dialog.tsx`                      | Confirmar arquivamento e descarte de alterações          |
| `Dialog`, `Sheet`       | `dialog.tsx`, `sheet.tsx`               | Diálogo "Executar", base do `Command`, sidebar no mobile |
| `Sonner`                | `sonner.tsx`                            | Toasts (segue o tema da app)                             |
| `Alert`                 | `alert.tsx`                             | Erros de carregamento e de formulário                    |
| `Skeleton`, `Spinner`   | `skeleton.tsx`, `spinner.tsx`           | Carregamento                                             |
| `Empty`                 | `empty.tsx`                             | Estados vazios                                           |
| `Tooltip`               | `tooltip.tsx`                           | Motivo de "Executar" indisponível, sidebar recolhida     |
| `Sidebar`, `Breadcrumb` | `sidebar.tsx`, `breadcrumb.tsx`         | Navegação                                                |

Os componentes foram ajustados na instalação: textos em português, sem `transition-all`/`shadow-xs`, destrutivo com `text-destructive-foreground` e `SidebarInset` como `<div>`. A lista completa está em `.qa/003-web-agents-app/review.md`.

Componentes de domínio ficam em `apps/web/src/features/agents/components/`:

| Componente             | Faz                                                                 |
| ---------------------- | ------------------------------------------------------------------- |
| `agents-table`         | Tabela com linha clicável (stretched link); lista empilhada < 640px |
| `status-filter`        | Filtro Ativos/Arquivados/Todos como links (estado na URL)           |
| `list-pagination`      | Paginação com `<Link>` do router                                    |
| `agent-form`           | Formulário de criar/editar (RHF + Zod, bloqueio de saída)           |
| `schedule-preview`     | Descrição do cron em português + próximas execuções no fuso         |
| `time-zone-combobox`   | Busca entre os fusos IANA                                           |
| `run-modes`            | Badges de modo (manual em cobalto, agenda em âmbar)                 |
| `agent-status-badge`   | Badge de status do agente                                           |
| `model-name`           | Nome amigável do modelo (`translate="no"`), com o id em mono        |
| `archive-agent-dialog` | Confirmação de arquivamento                                         |
| `agent-states`         | Skeletons, vazio e erro das telas de agente                         |
| `field-message`        | Erro e dica de campo com `aria-live`                                |
| `agent-tabs`           | Abas Configuração/Execuções/Versões como links (`aria-current`)     |
| `run-agent-button`     | "Executar": abre o diálogo ou explica o motivo (`aria-disabled`)    |

Componentes de execução ficam em `apps/web/src/features/runs/components/` (spec 002):

| Componente         | Faz                                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `run-status-badge` | Status da execução no mapeamento abaixo; `running` com ponto pulsante                                             |
| `run-origin`       | "Manual" ou "Agendado para {data no fuso do agente}" (ponto + texto)                                              |
| `runs-table`       | Tabela de execuções (≥ 640px) e lista empilhada; linha é link para a Run                                          |
| `run-dialog`       | Diálogo "Executar {nome}": entrada opcional, contador, Ctrl/Cmd+Enter                                             |
| `run-approval`     | "Revisar plano" (spec 007): aprovar, pedir ajustes (comentário), cancelar com confirmação; histórico das revisões |

Componentes da base de conhecimento ficam em `apps/web/src/features/knowledge/components/` (spec 005):

| Componente                 | Faz                                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `collection-dialog`        | Criar/editar coleção (nome único, descrição)                                                         |
| `delete-collection-dialog` | Confirmação que avisa quantas versões de agentes usam a coleção                                      |
| `index-status-banner`      | Alerta de Pinecone fora do ar, chave ausente ou índice divergente, com "Reindexar"                   |
| `file-dropzone`            | Arrastar e soltar + "Selecionar arquivos", validação local, progresso e recusados                    |
| `paste-text-form`          | Título + texto com contador de caracteres                                                            |
| `documents-table`          | Documentos com status, erro, filtro por status (links) e exclusão (`aria-disabled` em processamento) |
| `document-status-badge`    | Status do documento no mapeamento abaixo                                                             |
| `search-panel`             | "Testar busca": trechos com relevância                                                               |

No formulário do agente, `collection-picker` (seletor múltiplo com `Popover` + `Command`) aparece ao ligar a tool "Base de conhecimento".

Na página da execução, a **saída** usa a mesma fonte serifada de leitura das instruções; a **entrada** fica em mono sobre `muted`. Custo em USD com até 4 casas (`formatCostUsd`), duração e tokens com `tabular-nums`. A mudança de status é anunciada por uma região `aria-live="polite"`.

### Desvios do previsto

- **Formulário com `Field` em vez de `Form`**: o `Form` do shadcn foi substituído pelo `Field` na versão instalada. O formulário usa `react-hook-form` + `Controller` com `Field`/`FieldError`.
- **Filtro de status e abas do detalhe com links em vez de `Tabs`**: cada filtro e cada aba é uma URL navegável (voltar/avançar e compartilhar funcionam) e o `aria-current` marca o item ativo.

## Status

Use sempre o mesmo mapeamento de cor/variante de `Badge`:

| Status de execução | Variante                                          |
| ------------------ | ------------------------------------------------- |
| `queued`           | neutro (`secondary`)                              |
| `running`          | informativo (`info`, cobalto) + indicador animado |
| `succeeded`        | sucesso (`success`)                               |
| `failed`           | erro (`destructive`)                              |
| `cancelled`        | neutro (`outline`)                                |
| `waiting_input`    | neutro (`outline`) — "Aguardando resposta"        |
| `waiting_approval` | neutro (`outline`) — "Aguardando aprovação"       |

Documento: `pending` (Na fila) → `secondary`; `processing` (Processando) → `info` + indicador animado; `ready` (Pronto) → `success`; `failed` (Falhou) → `destructive`.

Agente `active` → `success`; `archived` → `outline`. Modos de execução (`run-modes`) não usam `Badge`: ponto + texto em cobalto (manual) e âmbar (agendado).

## Regras

- Todo dado assíncrono tem estado de carregamento (`Skeleton`), vazio (mensagem + ação) e erro (`Alert` com tentar novamente).
- Ações destrutivas pedem confirmação (`AlertDialog`).
- Segredos nunca são exibidos; campos de chave mostram apenas se estão configurados.
- Ação indisponível fica visível com `aria-disabled` e explicação (tooltip + texto para leitor de tela), não some nem usa `disabled` sem motivo.
- Acessibilidade: rótulos em todos os campos, foco visível, contraste AA, navegação por teclado, skip link para o conteúdo. Revise com a skill `web-design-guidelines` e com os E2E de axe (`apps/web/e2e/a11y.spec.ts`).
- Textos da interface em português, em caixa de frase, com `…` em vez de `...`.
