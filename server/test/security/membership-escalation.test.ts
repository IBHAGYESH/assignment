import {
  addMember,
  APP_DATABASE_URL,
  captureDatabaseError,
  createProject,
  createStatus,
  createTask,
  createUserWithoutMembership,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin,
  withAppContext,
  withAppContextCommitted,
  withClient
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('membership escalation', () => {
  test('a non-member cannot add itself to an existing organization', async () => {
    const org = await seedOrganization('victim');
    const attacker = await createUserWithoutMembership('attacker');

    const error = await captureDatabaseError(() =>
      withAppContextCommitted(attacker.userId, org.organizationId, async (client) => {
        await client.query(
          `INSERT INTO memberships (organization_id, user_id, role)
           VALUES ($1, $2, 'admin')`,
          [org.organizationId, attacker.userId]
        );
      })
    );

    expect(error.code).toBe('42501');
  });

  test('an admin can still add a member to the current organization', async () => {
    const org = await seedOrganization('org');
    const admin = await addMember(org.organizationId, 'admin');
    const invited = await createUserWithoutMembership('invited');

    await withAppContextCommitted(admin.userId, org.organizationId, async (client) => {
      await client.query(
        `INSERT INTO memberships (organization_id, user_id, role)
         VALUES ($1, $2, 'viewer')`,
        [org.organizationId, invited.userId]
      );
    });

    const membership = await withAdmin(async (client) =>
      client.query<{ role: string }>(
        `SELECT role FROM memberships
         WHERE organization_id = $1 AND user_id = $2`,
        [org.organizationId, invited.userId]
      )
    );

    expect(membership.rows).toEqual([{ role: 'viewer' }]);
  });

  test('bootstrap_organization creates an organization and owner membership', async () => {
    const user = await createUserWithoutMembership('bootstrap');
    const slug = `bootstrap-${Date.now()}`;

    const organizationId = await withAppContextCommitted(
      user.userId,
      null,
      async (client) => {
        const result = await client.query<{ id: string }>(
          'SELECT app.bootstrap_organization($1, $2) AS id',
          ['Bootstrap Org', slug]
        );
        return result.rows[0].id;
      }
    );

    const result = await withAdmin(async (client) =>
      client.query<{ role: string; timezone: string }>(
        `SELECT m.role, ws.timezone
         FROM memberships m
         JOIN workspace_settings ws ON ws.organization_id = m.organization_id
         WHERE m.organization_id = $1 AND m.user_id = $2`,
        [organizationId, user.userId]
      )
    );

    expect(result.rows).toEqual([{ role: 'owner', timezone: 'UTC' }]);
  });

  test('bootstrap_organization rejects unauthenticated calls', async () => {
    const error = await captureDatabaseError(() =>
      withClient(APP_DATABASE_URL, async (client) => {
        await client.query('SELECT app.bootstrap_organization($1, $2)', [
          'No Auth',
          `no-auth-${Date.now()}`
        ]);
      })
    );

    expect(error.code).toBe('42501');
  });

  test('active members can see other and removed memberships in the current organization', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');
    const former = await addMember(org.organizationId, 'member');

    await withAdmin(async (client) => {
      await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        former.membershipId
      ]);
    });

    const visible = await withAppContext(member.userId, org.organizationId, async (client) =>
      client.query<{ id: string }>(
        'SELECT id FROM memberships WHERE organization_id = $1',
        [org.organizationId]
      )
    );

    expect(visible.rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([
        org.ownerMembershipId,
        member.membershipId,
        former.membershipId
      ])
    );

    const removedUserVisibility = await withAppContext(
      former.userId,
      org.organizationId,
      async (client) =>
        client.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM memberships WHERE organization_id = $1',
          [org.organizationId]
        )
    );

    expect(removedUserVisibility.rows[0].count).toBe('0');
  });

  test('active members can see removed assignees but removed users cannot access the org', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');
    const former = await addMember(org.organizationId, 'member');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);
    await createTask(org.organizationId, project.projectId, status.statusId, {
      assigneeMembershipId: former.membershipId
    });

    await withAdmin(async (client) => {
      await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        former.membershipId
      ]);
    });

    const activeView = await withAppContext(member.userId, org.organizationId, async (client) =>
      client.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [former.userId])
    );
    expect(activeView.rows).toEqual([{ id: former.userId }]);

    const removedView = await withAppContext(
      former.userId,
      org.organizationId,
      async (client) =>
        client.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM users WHERE id = $1',
          [org.ownerUserId]
        )
    );
    expect(removedView.rows[0].count).toBe('0');
  });
});
