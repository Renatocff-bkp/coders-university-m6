# Agentes de código

Como agentes de código (Claude Code e similares) devem trabalhar neste repositório.

> Não confundir com os **agentes de IA gerenciados pelo produto** (entidade `Agent`, ver [BUSINESS.md](BUSINESS.md)). Este documento trata das ferramentas que usamos para desenvolver.

## Projeto em uma linha

Monorepo Turborepo + Bun com uma API NestJS (`apps/api`) e uma interface React + Vite (`apps/web`) para criar, executar, atualizar e verificar nossos agentes de IA privados.

## Documentos de contexto

| Documento                            | Quando ler                                 |
| ------------------------------------ | ------------------------------------------ |
| [BUSINESS.md](BUSINESS.md)           | Domínio, glossário, regras de negócio      |
| [ARCHITECTURE.md](ARCHITECTURE.md)   | Estrutura, stack, fronteiras entre apps    |
| [DEVELOPMENT.md](DEVELOPMENT.md)     | Convenções de código, banco, testes, git   |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Qualquer trabalho de UI na `apps/web`      |
| [QA.md](QA.md)                       | Gates obrigatórios e critérios de aceite   |
| [SECURITY.md](SECURITY.md)           | Overrides e riscos aceitos de dependências |
| [RULES.md](RULES.md)                 | Regras de trabalho e formato de entrega    |
| `apps/api/AGENTS.md`                 | Particularidades do NestJS 12 e do Observe |
| `AGENTS.md` (raiz)                   | Particularidades do Turborepo instalado    |

## Skills obrigatórias por contexto

As skills ficam em `.agents/skills/` (espelhadas em `.claude/skills/`).

| Contexto                              | Skill                                                |
| ------------------------------------- | ---------------------------------------------------- |
| Criar/refinar spec                    | `create-spec`, `refine-spec`, `feature-concept`      |
| Implementar spec                      | `implement-me`                                       |
| Schema, migration, queries Postgres   | `supabase-postgres-best-practices`                   |
| UI / componentes (`apps/web`)         | `shadcn`, `frontend-design`, `web-design-guidelines` |
| React / performance (`apps/web`)      | `vercel-react-best-practices`                        |
| Testes E2E de UI                      | `playwright`                                         |
| Dependências / vulnerabilidades       | `check-security-dependencys`                         |
| Integração com LLM (Claude/Anthropic) | `claude-api`                                         |

`next-best-practices` **não se aplica**: a web é Vite, não Next.js.

## Comandos e subagentes (Claude Code)

| Comando            | Faz                                                                   |
| ------------------ | --------------------------------------------------------------------- |
| `/commit-and-push` | Commit em Conventional Commits + push                                 |
| `/open-pr`         | Auditoria de dependências, commits separados, gates de QA e abre o PR |
| `/pr-review`       | Revisão de PR pelo subagente `code-reviewer`                          |
| `/cto-audit`       | Auditoria estrutural dos apps pelo subagente `cto-auditor`            |

Subagentes em `.claude/agents/`: `code-reviewer`, `cto-auditor`, `security-deps-auditor`.

## Artefatos

| Caminho                 | Conteúdo                              | Git        |
| ----------------------- | ------------------------------------- | ---------- |
| `.specs/NNN-<nome>.md`  | Specs de features                     | versionado |
| `.plans/<spec>-plan.md` | Planos aprovados de implementação     | versionado |
| `.cto-audit/`           | Relatórios do `/cto-audit`            | ignorado   |
| `.security-deps/`       | Relatórios do `security-deps-auditor` | ignorado   |
| `.qa/<spec>/`           | Screenshots e relatório de revisão UI | ignorado   |

## Regras

Ver [RULES.md](RULES.md). Em resumo: contexto antes de código, plano aprovado antes de implementar, gates de QA verdes antes de entregar, e documentação de `.docs/` atualizada quando a mudança alterar o que ela descreve.
