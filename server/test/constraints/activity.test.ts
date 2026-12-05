import {
  captureDatabaseError,
  createActivity,
  createProject,
  createStatus,
  createTask,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

async function activityFixture() {
  const org = await seedOrganization('org');
  const project = await createProject(org.organizationId, 'Project');
  const status = await createStatus(org.organizationId, project.projectId);
  const task = await createTask(org.organizationId, project.projectId, status.statusId);
  const activityId = await createActivity(
    org.organizationId,
    task.taskId,
    org.ownerMembershipId,
    'task_updated',
    { old: { title: 'Task' }, new: { title: 'Renamed' } }
  );

  return { org, project, status, task, activityId };
}

describe('append-only activity history', () => {
  test('rejects direct updates and deletes even for the table owner', async () => {
    const fixture = await activityFixture();

    const updateError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query('UPDATE activity_events SET event_type = $1 WHERE id = $2', [
          'task_created',
          fixture.activityId
        ]);
      })
    );
    expect(updateError.code).toBe('42501');
    expect(updateError.message).toContain('append-only');

    const deleteError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query('DELETE FROM activity_events WHERE id = $1', [
          fixture.activityId
        ]);
      })
    );
    expect(deleteError.code).toBe('42501');
    expect(deleteError.message).toContain('append-only');
  });

  test('allows activity to be removed only through task or organization cascades', async () => {
    const first = await activityFixture();
    await withAdmin(async (client) => {
      await client.query('DELETE FROM tasks WHERE id = $1', [first.task.taskId]);
    });

    const afterTaskDelete = await withAdmin(async (client) =>
      client.query<{ count: string }>('SELECT count(*)::text AS count FROM activity_events')
    );
    expect(Number(afterTaskDelete.rows[0].count)).toBe(0);

    const second = await activityFixture();
    await withAdmin(async (client) => {
      await client.query('DELETE FROM organizations WHERE id = $1', [
        second.org.organizationId
      ]);
    });

    const afterOrgDelete = await withAdmin(async (client) =>
      client.query<{ count: string }>('SELECT count(*)::text AS count FROM activity_events')
    );
    expect(Number(afterOrgDelete.rows[0].count)).toBe(0);
  });

  test('does not grant the application role update or delete on activity', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{
        can_select: boolean;
        can_insert: boolean;
        can_update: boolean;
        can_delete: boolean;
      }>(`
        SELECT
          has_table_privilege('app_user', 'activity_events', 'SELECT') AS can_select,
          has_table_privilege('app_user', 'activity_events', 'INSERT') AS can_insert,
          has_table_privilege('app_user', 'activity_events', 'UPDATE') AS can_update,
          has_table_privilege('app_user', 'activity_events', 'DELETE') AS can_delete
      `)
    );

    expect(result.rows[0]).toEqual({
      can_select: true,
      can_insert: true,
      can_update: false,
      can_delete: false
    });
  });
});
