import { resolveTestDatabaseUrl } from './e2e-database.js';

// Roda antes de cada arquivo de teste: a API sobe apontando para o banco
// `_test`, nunca para o de desenvolvimento. Resolve uma vez só, porque depois
// disso DATABASE_URL já é a do banco de teste.
process.env.DATABASE_URL_TEST ??= resolveTestDatabaseUrl();
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
