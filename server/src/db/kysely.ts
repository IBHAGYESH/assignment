import { Kysely, PostgresDialect, type LogConfig } from 'kysely';
import { Pool } from 'pg';
import type { Database } from './types';

export function createPool(connectionString: string): Pool {
  return new Pool({ connectionString });
}

export function createDb(pool: Pool, log?: LogConfig): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    ...(log ? { log } : {})
  });
}
