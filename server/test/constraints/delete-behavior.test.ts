import {
  addMember,
  captureDatabaseError,
  createActivity,
  createComment,
  createLabel,
  createProject,
  createStatus,
  createTask,
  createTaskLabel,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin,
  withAppContextCommitted
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

async function fullFixture() {
  const org = await seedOrganization('org');
  const member = await addMember(org.organizationId, 'member');
  const project = await createProject(org.organizationId, 'Project');
  const status = await createStatus(org.organizationId, project.projectId);
  const label = await createLabel(org.organizationId, 'Backend');
  const task = await createTask(org.organizationId, project.projectId, status.statusId, {
    assigneeMembershipId: member.membershipId,
    createdByMembershipId: org.ownerMembershipId
  });
  const commentId = await createComment(
    org.organizationId,
    task.taskId,
    member.membershipId,
    'Comment'
  );
  const activityId = await createActivity(
    org.organizationId,
    task.taskId,
    member.membershipId,
    'task_created',
    { old: null, new: { title: 'Task' } }
  );
  await createTaskLabel(org.organizationId, task.taskId, label.labelId);

  return {
    org,
    member,
    project,
    status,
    label,
    task,
    commentId,
    activityId
  };
}

async function count(table: string, where = '', params: unknown[] = []): Promise<number> {
  return withAdmin(async (client) => {
    const result = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM ${table} ${where}`,
      params
    );
    return Number(result.rows[0].count);
  });
}

describe('delete behavior', () => {
  test('deleting a project cascades its statuses, tasks, comments, activity, and links', async () => {
    const fixture = await fullFixture();

    await withAdmin(async (client) => {
      await client.query('DELETE FROM projects WHERE id = $1', [fixture.project.projectId]);
    });

    expect(await count('projects')).toBe(0);
    expect(await count('task_statuses')).toBe(0);
    expect(await count('tasks')).toBe(0);
    expect(await count('comments')).toBe(0);
    expect(await count('activity_events')).toBe(0);
    expect(await count('task_labels')).toBe(0);
    expect(await count('labels')).toBe(1);
  });

  test('deleting a status with tasks is restricted', async () => {
    const fixture = await fullFixture();

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query('DELETE FROM task_statuses WHERE id = $1', [
          fixture.status.statusId
        ]);
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('tasks_status_fk');
    expect(await count('task_statuses')).toBe(1);
    expect(await count('tasks')).toBe(1);

    await withAdmin(async (client) => {
      await client.query('DELETE FROM tasks WHERE id = $1', [fixture.task.taskId]);
      await client.query('DELETE FROM task_statuses WHERE id = $1', [
        fixture.status.statusId
      ]);
    });

    expect(await count('task_statuses')).toBe(0);
  });

  test('deleting a label removes links but keeps tasks', async () => {
    const fixture = await fullFixture();

    await withAdmin(async (client) => {
      await client.query('DELETE FROM labels WHERE id = $1', [fixture.label.labelId]);
    });

    expect(await count('task_labels')).toBe(0);
    expect(await count('tasks')).toBe(1);
  });

  test('deleting a task cascades links, comments, and activity', async () => {
    const fixture = await fullFixture();

    await withAdmin(async (client) => {
      await client.query('DELETE FROM tasks WHERE id = $1', [fixture.task.taskId]);
    });

    expect(await count('task_labels')).toBe(0);
    expect(await count('comments')).toBe(0);
    expect(await count('activity_events')).toBe(0);
  });

  test('soft-deleting a membership preserves assignments, comments, and activity', async () => {
    const fixture = await fullFixture();

    await withAdmin(async (client) => {
      await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
        fixture.member.membershipId
      ]);
    });

    const task = await withAdmin(async (client) =>
      client.query<{ assignee_membership_id: string }>(
        'SELECT assignee_membership_id FROM tasks WHERE id = $1',
        [fixture.task.taskId]
      )
    );

    expect(task.rows[0].assignee_membership_id).toBe(fixture.member.membershipId);
    expect(await count('comments')).toBe(1);
    expect(await count('activity_events')).toBe(1);

    await withAppContextCommitted(
      fixture.org.ownerUserId,
      fixture.org.organizationId,
      async (client) => {
        await client.query('UPDATE comments SET deleted_at = now() WHERE id = $1', [
          fixture.commentId
        ]);
      }
    );
    expect(await count('comments')).toBe(1);
  });

  test('deleting an organization cascades tenant rows but keeps users', async () => {
    const fixture = await fullFixture();

    await withAdmin(async (client) => {
      await client.query('DELETE FROM organizations WHERE id = $1', [
        fixture.org.organizationId
      ]);
    });

    expect(await count('organizations')).toBe(0);
    expect(await count('memberships')).toBe(0);
    expect(await count('workspace_settings')).toBe(0);
    expect(await count('projects')).toBe(0);
    expect(await count('tasks')).toBe(0);
    expect(await count('comments')).toBe(0);
    expect(await count('activity_events')).toBe(0);
    expect(await count('users')).toBe(2);
  });
});
