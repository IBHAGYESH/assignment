import { ensureMigrations, resetDatabase, withAdmin } from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('Task 2.1 and drag-and-drop indexes', () => {
  test('creates task ordering and keyset indexes', async () => {
    const indexes = await withAdmin(async (client) =>
      client.query<{ indexname: string }>(`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'tasks'
          AND indexname IN (
            'tasks_org_created_idx',
            'tasks_org_project_created_idx',
            'tasks_project_status_position_idx'
          )
        ORDER BY indexname
      `)
    );

    expect(indexes.rows.map((row) => row.indexname)).toEqual([
      'tasks_org_created_idx',
      'tasks_org_project_created_idx',
      'tasks_project_status_position_idx'
    ]);
  });

  test('creates the position check and deferrable unique constraint', async () => {
    const constraints = await withAdmin(async (client) =>
      client.query<{
        conname: string;
        contype: string;
        condeferrable: boolean;
      }>(`
        SELECT conname, contype, condeferrable
        FROM pg_constraint
        WHERE conrelid = 'tasks'::regclass
          AND conname IN (
            'tasks_position_nonnegative',
            'tasks_org_project_status_position_key'
          )
        ORDER BY conname
      `)
    );

    expect(constraints.rows).toEqual([
      {
        conname: 'tasks_org_project_status_position_key',
        contype: 'u',
        condeferrable: true
      },
      {
        conname: 'tasks_position_nonnegative',
        contype: 'c',
        condeferrable: false
      }
    ]);
  });
});
