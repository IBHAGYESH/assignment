import { seedDevData } from '../../scripts/seed';
import {
  ensureMigrations,
  OWNER_DATABASE_URL,
  resetDatabase,
  withAdmin
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('development seed', () => {
  test('is idempotent and seeds the expected users and tasks', async () => {
    await seedDevData(OWNER_DATABASE_URL);
    await seedDevData(OWNER_DATABASE_URL);

    const counts = await withAdmin(async (client) =>
      client.query<{
        organizations: string;
        users: string;
        memberships: string;
        projects: string;
        tasks: string;
        removed_memberships: string;
      }>(`
        SELECT
          (SELECT count(*)::text FROM organizations) AS organizations,
          (SELECT count(*)::text FROM users) AS users,
          (SELECT count(*)::text FROM memberships) AS memberships,
          (SELECT count(*)::text FROM projects) AS projects,
          (SELECT count(*)::text FROM tasks) AS tasks,
          (SELECT count(*)::text FROM memberships WHERE removed_at IS NOT NULL) AS removed_memberships
      `)
    );

    expect(counts.rows[0]).toEqual({
      organizations: '2',
      users: '6',
      memberships: '6',
      projects: '3',
      tasks: '7',
      removed_memberships: '1'
    });
  });
});
