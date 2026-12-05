import { ensureMigrations, resetDatabase, withAdmin } from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('schema-level constraints', () => {
  test('uses timestamptz(3) for cursor-bearing timestamps', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{
        table_name: string;
        column_name: string;
        data_type: string;
        datetime_precision: number | null;
      }>(`
        SELECT table_name, column_name, data_type, datetime_precision
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'tasks' AND column_name = 'created_at')
            OR (table_name = 'comments' AND column_name = 'created_at')
            OR (table_name = 'activity_events' AND column_name = 'created_at')
            OR (table_name = 'organizations' AND column_name = 'created_at')
          )
      `)
    );

    expect(result.rows).toHaveLength(4);

    for (const row of result.rows) {
      expect(row.data_type).toBe('timestamp with time zone');
      expect(row.datetime_precision).toBe(3);
    }
  });

  test('stores due dates as dates and activity payloads as jsonb', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{ table_name: string; column_name: string; data_type: string }>(`
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'tasks' AND column_name = 'due_date')
            OR (table_name = 'activity_events' AND column_name = 'payload')
          )
      `)
    );

    expect(result.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ table_name: 'tasks', column_name: 'due_date', data_type: 'date' }),
        expect.objectContaining({
          table_name: 'activity_events',
          column_name: 'payload',
          data_type: 'jsonb'
        })
      ])
    );
  });

  test('enables RLS on every tenant table without forcing it', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{ table_name: string; rls_enabled: boolean; rls_forced: boolean }>(`
        SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
      `)
    );

    const rows = new Map(result.rows.map((row) => [row.table_name, row]));

    for (const tableName of [
      'organizations',
      'users',
      'memberships',
      'workspace_settings',
      'projects',
      'task_statuses',
      'labels',
      'tasks',
      'task_labels',
      'comments',
      'activity_events'
    ]) {
      expect(rows.get(tableName)?.rls_enabled).toBe(true);
      expect(rows.get(tableName)?.rls_forced).toBe(false);
    }
  });

  test('keeps the activity append-only trigger installed', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{ trigger_name: string }>(`
        SELECT trigger_name
        FROM information_schema.triggers
        WHERE trigger_schema = 'public'
          AND event_object_table = 'activity_events'
      `)
    );

    expect(result.rows.map((row) => row.trigger_name)).toContain('activity_events_append_only');
  });
});
