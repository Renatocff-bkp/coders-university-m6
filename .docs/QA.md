# QA

## Verificações obrigatórias

Nenhuma tarefa é considerada concluída sem que todos os comandos abaixo passem, nesta ordem. Eles rodam via Turborepo em todos os workspaces (`apps/api` e, quando existir, `apps/web`):

| Verificação | Comando                | Valida                                      |
| ----------- | ---------------------- | ------------------------------------------- |
| Formatação  | `bun run format:check` | Prettier sem divergências                   |
| Lint        | `bun run lint`         | oxlint (`--type-aware`) em todos os pacotes |
| Tipagem     | `bun run check-types`  | TypeScript sem erros                        |
| Testes      | `bun run test`         | Testes unitários (Vitest, `*.spec.ts`)      |
| E2E         | `bun run test:e2e`     | Testes end-to-end (`test/*.e2e-spec.ts`)    |
| Build       | `bun run build`        | Build de produção sem erros                 |

### Banco dos e2e

Os e2e fazem `TRUNCATE` a cada caso, então rodam num banco próprio: `DATABASE_URL_TEST` ou, sem ela, o banco do `DATABASE_URL` com o sufixo `_test` (ex.: `postgres_test`). O `bun run test:e2e` cria esse banco se não existir e aplica as migrações nele; o banco de desenvolvimento não é tocado. Um nome sem `_test`, ou igual ao do desenvolvimento, faz a suíte recusar rodar.

`bun run db:migrate` só aplica as migrações pendentes no banco do `DATABASE_URL`, sem apagar dados. Só o `bun run db:reset` recria o banco do zero.

## Formatação

O lint não corrige formatação. Use o script dedicado:

```bash
bun run format        # corrige todos os arquivos
bun run format:check  # apenas verifica
```

## Commits

A mensagem é validada por `commitlint` no hook `commit-msg` (husky) e precisa seguir Conventional Commits. Para validar manualmente a última mensagem:

```bash
bun run lint:commit
```

O hook é instalado pelo `bun install` (script `prepare`). Sem `bun install` após um clone, a validação local não existe.

Os comandos `/commit-and-push` e `/open-pr` do Claude Code seguem essas regras.

## Execução por workspace

```bash
bunx turbo run lint --filter=api
bunx turbo run test --filter=api
bunx turbo run build --filter=web   # quando apps/web existir
bunx turbo run build --force   # sem cache, para validar de verdade
```

## Banco de dados (Drizzle + Postgres)

```bash
bun run infra:up      # sobe o Postgres 17 via Docker Compose (porta 54322)
bun run infra:down    # derruba a infraestrutura local
bun run db:generate   # gera migration a partir de apps/api/src/shared/database/schema.ts
bun run db:migrate    # aplica as migrations de /migrations
bun run db:studio     # abre o Drizzle Studio
bun run db:reset      # recria o banco local e reaplica as migrations
```

## Critérios de aceite de uma mudança

- [ ] `bun run format:check` passa
- [ ] `bun run lint` passa
- [ ] `bun run check-types` passa sem erros
- [ ] `bun run test` passa e cobre o comportamento novo
- [ ] `bun run test:e2e` passa quando a mudança afeta um fluxo HTTP
- [ ] `bun run build` passa
- [ ] Mudança de schema vem com a migration gerada (`bun run db:generate`)
- [ ] Mudança de UI trata carregamento, vazio e erro e segue o [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)
- [ ] Nenhum segredo (chave de LLM, token) aparece em resposta da API, log ou variável `VITE_*`
- [ ] Testes não chamam provedores de LLM reais
- [ ] Documentos de `.docs/` atualizados se a mudança altera o que eles descrevem

## Diagnóstico

- **Cache mascara erro**: rode com `--force` ou `bunx turbo daemon clean`.
- **API não conecta no banco**: confira `bun run infra:status` e o `DATABASE_URL` (padrão `postgresql://postgres:postgres@127.0.0.1:54322/postgres`).
- **Web não alcança a API**: confira se a API está em `http://localhost:8080` e o proxy `/api` do Vite / `VITE_API_URL`.
