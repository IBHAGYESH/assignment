import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });
dotenv.config({ quiet: true });

const migrationsDir = path.resolve(__dirname, '../../db/migrations');

const defaultDatabaseUrl = 'postgres://app_owner:app_owner_dev@localhost:5432/app';
const defaultTestDatabaseUrl = 'postgres://app_owner:app_owner_dev@localhost:5432/app_test';

export async function runMigrations(databaseUrl: string): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz(3) NOT NULL DEFAULT now()
      )
    `);

    await client.query('SELECT pg_advisory_lock(hashtext($1))', ['task_board_migrations']);

    try {
      const filenames = (await readdir(migrationsDir))
        .filter((filename) => filename.endsWith('.sql'))
        .sort();

      for (const filename of filenames) {
        const sql = await readFile(path.join(migrationsDir, filename), 'utf8');
        const checksum = createHash('sha256').update(sql).digest('hex');
        const existing = await client.query<{ checksum: string }>(
          'SELECT checksum FROM schema_migrations WHERE filename = $1',
          [filename]
        );

        if (existing.rowCount) {
          if (existing.rows[0].checksum !== checksum) {
            throw new Error(`Migration checksum mismatch for ${filename}`);
          }
          continue;
        }

        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
            [filename, checksum]
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', ['task_board_migrations']);
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const useTestDatabase = process.argv.includes('--test');
  const databaseUrl = useTestDatabase
    ? process.env.TEST_DATABASE_URL ?? defaultTestDatabaseUrl
    : process.env.DATABASE_URL ?? defaultDatabaseUrl;

  runMigrations(databaseUrl)
    .then(() => {
      console.log(`Migrations applied to ${useTestDatabase ? 'test database' : 'database'}`);
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
