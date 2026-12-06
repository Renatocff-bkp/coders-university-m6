import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

import {
  databaseName,
  maintenanceUrl,
  resolveTestDatabaseUrl,
} from './e2e-database.js';

/**
 * Antes dos e2e: cria o banco `_test` se ainda não existe e aplica nele as
 * migrações pendentes. O banco de desenvolvimento não é tocado.
 */
export default async function setup(): Promise<void> {
  const testUrl = resolveTestDatabaseUrl();
  const name = databaseName(new URL(testUrl));

  const admin = new Client({ connectionString: maintenanceUrl(testUrl) });
  await admin.connect();
  try {
    const { rowCount } = await admin.query(
      'select 1 from pg_database where datname = $1',
      [name],
    );
    if (!rowCount) {
      await admin.query(`create database "${name.replaceAll('"', '""')}"`);
    }
  } finally {
    await admin.end();
  }

  const client = new Client({ connectionString: testUrl });
  await client.connect();
  try {
    await migrate(drizzle(client), {
      migrationsFolder: resolve(import.meta.dirname, '../../../migrations'),
    });
  } finally {
    await client.end();
  }
}
