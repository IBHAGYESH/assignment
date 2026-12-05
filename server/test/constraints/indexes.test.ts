import { ensureMigrations, resetDatabase, withAdmin } from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('Task 2.1 indexes', () => {
  test('creates organization and project keyset ordering indexes', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{ indexname: string }>(`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'tasks'
          AND indexname IN ('tasks_org_created_idx', 'tasks_org_project_created_idx')
        ORDER BY indexname
      `)
    );

    expect(result.rows.map((row) => row.indexname)).toEqual([
      'tasks_org_created_idx',
      'tasks_org_project_created_idx'
    ]);
  });
});
