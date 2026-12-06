import { resolveTestDatabaseUrl } from './e2e-database.js';

describe('banco dos e2e', () => {
  it('sem DATABASE_URL_TEST, usa o banco do dev com o sufixo _test', () => {
    expect(
      resolveTestDatabaseUrl({
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:54322/postgres',
      }),
    ).toBe('postgresql://u:p@127.0.0.1:54322/postgres_test');
  });

  it('recusa banco sem _test ou igual ao do dev', () => {
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL_TEST: 'postgresql://u:p@127.0.0.1:54322/postgres',
      }),
    ).toThrow('precisa terminar em "_test"');
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/app_test',
        DATABASE_URL_TEST: 'postgresql://x:y@localhost/app_test',
      }),
    ).toThrow('mesmo banco');
  });

  it('a suíte está rodando no banco _test', () => {
    expect(new URL(process.env.DATABASE_URL!).pathname).toMatch(/_test$/);
  });
});
