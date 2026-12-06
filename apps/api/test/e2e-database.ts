// Banco exclusivo dos e2e. Os testes fazem TRUNCATE a cada caso, então nunca
// podem apontar para o banco de desenvolvimento (DATABASE_URL).

const DEFAULT_DEV_URL =
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

type Env = Record<string, string | undefined>;

/**
 * URL do banco dos e2e: `DATABASE_URL_TEST` ou, sem ela, o mesmo servidor do
 * `DATABASE_URL` com o banco `<nome>_test`. Recusa qualquer banco cujo nome
 * não termine em `_test` ou que seja o próprio banco de desenvolvimento.
 */
export function resolveTestDatabaseUrl(env: Env = process.env): string {
  const devUrl = env.DATABASE_URL ?? DEFAULT_DEV_URL;
  let url: URL;
  if (env.DATABASE_URL_TEST) {
    url = new URL(env.DATABASE_URL_TEST);
  } else {
    url = new URL(devUrl);
    url.pathname = `/${databaseName(url)}_test`;
  }

  const name = databaseName(url);
  if (!name.endsWith('_test')) {
    throw new Error(
      `Os e2e apagam dados: o banco deles precisa terminar em "_test" (recebido "${name}").`,
    );
  }
  if (sameDatabase(url, new URL(devUrl))) {
    throw new Error(
      'DATABASE_URL_TEST aponta para o mesmo banco do DATABASE_URL: os e2e apagariam os dados de desenvolvimento.',
    );
  }
  return url.toString();
}

/** Mesma URL apontando para o banco de manutenção `postgres` (para CREATE DATABASE). */
export function maintenanceUrl(testUrl: string): string {
  const url = new URL(testUrl);
  url.pathname = '/postgres';
  return url.toString();
}

export function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres';
}

function sameDatabase(a: URL, b: URL): boolean {
  return (
    a.hostname === b.hostname &&
    (a.port || '5432') === (b.port || '5432') &&
    databaseName(a) === databaseName(b)
  );
}
