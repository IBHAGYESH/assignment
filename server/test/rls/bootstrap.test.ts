import {
  addMember,
  APP_DATABASE_URL,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  setLocalContext,
  withAdmin,
  withAppContext,
  withClient
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('RLS bootstrap and transaction-local context', () => {
  test('returns no tenant rows when no user context is set', async () => {
    await seedOrganization('org');

    const result = await withClient(APP_DATABASE_URL, async (client) =>
      client.query<{ organizations: string; memberships: string; tasks: string }>(`
        SELECT
          (SELECT count(*)::text FROM organizations) AS organizations,
          (SELECT count(*)::text FROM memberships) AS memberships,
          (SELECT count(*)::text FROM tasks) AS tasks
      `)
    );

    expect(result.rows[0]).toEqual({
      organizations: '0',
      memberships: '0',
      tasks: '0'
    });
  });

  test('finds the caller memberships before an organization is selected', async () => {
    const first = await seedOrganization('org-a');
    const second = await seedOrganization('org-b');
    const member = await addMember(first.organizationId, 'member');

    const memberships = await withAppContext(member.userId, null, async (client) =>
      client.query<{ organization_id: string; role: string }>(
        `SELECT organization_id, role
         FROM memberships
         WHERE removed_at IS NULL
         ORDER BY organization_id`
      )
    );

    expect(memberships.rows).toEqual([
      { organization_id: first.organizationId, role: 'member' }
    ]);
    expect(memberships.rows.some((row) => row.organization_id === second.organizationId)).toBe(
      false
    );

    const organizations = await withAppContext(
      member.userId,
      first.organizationId,
      async (client) => client.query<{ id: string }>('SELECT id FROM organizations')
    );

    expect(organizations.rows).toEqual([{ id: first.organizationId }]);
  });

  test('removed members cannot see their organization or membership', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');

    await withAdmin(async (client) => {
      await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        member.membershipId
      ]);
    });

    const result = await withAppContext(member.userId, null, async (client) =>
      client.query<{ organizations: string; memberships: string }>(`
        SELECT
          (SELECT count(*)::text FROM organizations) AS organizations,
          (SELECT count(*)::text FROM memberships) AS memberships
      `)
    );

    expect(result.rows[0]).toEqual({ organizations: '0', memberships: '0' });
  });

  test('clears SET LOCAL context after commit', async () => {
    const org = await seedOrganization('org');

    await withClient(APP_DATABASE_URL, async (client) => {
      await client.query('BEGIN');
      await setLocalContext(client, org.ownerUserId, org.organizationId);
      const before = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM organizations'
      );
      await client.query('COMMIT');

      await client.query('BEGIN');
      const after = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM organizations'
      );
      await client.query('ROLLBACK');

      expect(Number(before.rows[0].count)).toBe(1);
      expect(Number(after.rows[0].count)).toBe(0);
    });
  });

  test('does not expose another organization when the context is switched', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const member = await addMember(orgA.organizationId, 'member');

    const result = await withAppContext(member.userId, orgB.organizationId, async (client) =>
      client.query<{ count: string }>('SELECT count(*)::text AS count FROM organizations')
    );

    expect(Number(result.rows[0].count)).toBe(0);
  });
});
