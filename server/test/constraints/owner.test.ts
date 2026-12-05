import { Client } from 'pg';
import {
  addMember,
  APP_DATABASE_URL,
  captureDatabaseError,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  setLocalContext,
  withAdmin,
  withAppContext,
  withAppContextCommitted
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

async function activeOwnerCount(organizationId: string): Promise<number> {
  return withAdmin(async (client) => {
    const result = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM memberships
       WHERE organization_id = $1 AND role = 'owner' AND removed_at IS NULL`,
      [organizationId]
    );
    return Number(result.rows[0].count);
  });
}

describe('active-owner invariant', () => {
  test('rejects removing the last active owner', async () => {
    const org = await seedOrganization('org');

    const error = await captureDatabaseError(() =>
      withAppContextCommitted(org.ownerUserId, org.organizationId, async (client) => {
        await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
          org.ownerMembershipId
        ]);
      })
    );

    expect(error.code).toBe('23514');
    expect(error.message).toContain('must have at least one active owner');
    expect(await activeOwnerCount(org.organizationId)).toBe(1);
  });

  test('allows removing an owner when another owner remains', async () => {
    const org = await seedOrganization('org');
    const secondOwner = await addMember(
      org.organizationId,
      'owner',
      org.ownerUserId
    );

    await withAppContextCommitted(org.ownerUserId, org.organizationId, async (client) => {
      await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        org.ownerMembershipId
      ]);
    });

    expect(await activeOwnerCount(org.organizationId)).toBe(1);

    const remaining = await withAdmin(async (client) =>
      client.query<{ id: string }>(
        `SELECT id FROM memberships
         WHERE organization_id = $1 AND role = 'owner' AND removed_at IS NULL`,
        [org.organizationId]
      )
    );

    expect(remaining.rows[0].id).toBe(secondOwner.membershipId);
  });

  test('serializes concurrent owner removals so one owner always remains', async () => {
    const org = await seedOrganization('org');
    const secondOwner = await addMember(
      org.organizationId,
      'owner',
      org.ownerUserId
    );

    const first = new Client({ connectionString: APP_DATABASE_URL });
    const second = new Client({ connectionString: APP_DATABASE_URL });
    await Promise.all([first.connect(), second.connect()]);

    try {
      await first.query('BEGIN');
      await setLocalContext(first, org.ownerUserId, org.organizationId);
      await second.query('BEGIN');
      await setLocalContext(second, secondOwner.userId, org.organizationId);

      await first.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        org.ownerMembershipId
      ]);
      await second.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        secondOwner.membershipId
      ]);

      const results = await Promise.allSettled([
        first.query('COMMIT'),
        second.query('COMMIT')
      ]);

      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        code: '23514'
      });
    } finally {
      await first.end().catch(() => undefined);
      await second.end().catch(() => undefined);
    }

    expect(await activeOwnerCount(org.organizationId)).toBe(1);
  });

  test('prevents admins from managing owner roles', async () => {
    const org = await seedOrganization('org');
    const admin = await addMember(org.organizationId, 'admin');
    const member = await addMember(org.organizationId, 'member');

    const demoteError = await captureDatabaseError(() =>
      withAppContext(admin.userId, org.organizationId, async (client) => {
        await client.query("UPDATE memberships SET role = 'admin' WHERE id = $1", [
          org.ownerMembershipId
        ]);
      })
    );
    expect(demoteError.code).toBe('42501');
    expect(demoteError.message).toContain('only an active owner');

    const promoteError = await captureDatabaseError(() =>
      withAppContext(admin.userId, org.organizationId, async (client) => {
        await client.query("UPDATE memberships SET role = 'owner' WHERE id = $1", [
          member.membershipId
        ]);
      })
    );
    expect(promoteError.code).toBe('42501');
    expect(promoteError.message).toContain('only an active owner');
  });

  test('lets owners promote members to owner', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');

    await withAppContextCommitted(org.ownerUserId, org.organizationId, async (client) => {
      await client.query("UPDATE memberships SET role = 'owner' WHERE id = $1", [
        member.membershipId
      ]);
    });

    expect(await activeOwnerCount(org.organizationId)).toBe(2);
  });

  test('reactivates the same membership row when a removed member rejoins', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');

    await withAdmin(async (client) => {
      await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        member.membershipId
      ]);
    });

    const removed = await withAdmin(async (client) =>
      client.query<{ removed_at: Date | null }>(
        'SELECT removed_at FROM memberships WHERE id = $1',
        [member.membershipId]
      )
    );
    expect(removed.rows[0].removed_at).not.toBeNull();

    await withAdmin(async (client) => {
      await client.query('UPDATE memberships SET removed_at = NULL WHERE id = $1', [
        member.membershipId
      ]);
    });

    const reactivated = await withAdmin(async (client) =>
      client.query<{ id: string; removed_at: Date | null }>(
        'SELECT id, removed_at FROM memberships WHERE organization_id = $1 AND user_id = $2',
        [org.organizationId, member.userId]
      )
    );

    expect(reactivated.rows).toHaveLength(1);
    expect(reactivated.rows[0].id).toBe(member.membershipId);
    expect(reactivated.rows[0].removed_at).toBeNull();
  });
});
