import {
  addMember,
  captureDatabaseError,
  createActivity,
  createComment,
  createLabel,
  createProject,
  createStatus,
  createTask,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin,
  withAppContext
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

async function policyFixture() {
  const orgA = await seedOrganization('org-a');
  const admin = await addMember(orgA.organizationId, 'admin');
  const member = await addMember(orgA.organizationId, 'member');
  const viewer = await addMember(orgA.organizationId, 'viewer');
  const removed = await addMember(orgA.organizationId, 'member');
  const projectA = await createProject(orgA.organizationId, 'Project A');
  const statusA = await createStatus(orgA.organizationId, projectA.projectId);
  const taskA = await createTask(
    orgA.organizationId,
    projectA.projectId,
    statusA.statusId
  );
  const labelA = await createLabel(orgA.organizationId, 'Label A');
  await createComment(
    orgA.organizationId,
    taskA.taskId,
    member.membershipId,
    'Member comment'
  );
  await createActivity(
    orgA.organizationId,
    taskA.taskId,
    member.membershipId,
    'task_created',
    { old: null, new: { title: 'Task' } }
  );

  await withAdmin(async (client) => {
    await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
      removed.membershipId
    ]);
  });

  const orgB = await seedOrganization('org-b');
  const projectB = await createProject(orgB.organizationId, 'Project B');
  const statusB = await createStatus(orgB.organizationId, projectB.projectId);
  const taskB = await createTask(
    orgB.organizationId,
    projectB.projectId,
    statusB.statusId
  );

  return {
    orgA,
    orgB,
    admin,
    member,
    viewer,
    removed,
    projectA,
    statusA,
    taskA,
    labelA,
    projectB,
    statusB,
    taskB
  };
}

async function visibleCounts(userId: string, organizationId: string) {
  return withAppContext(userId, organizationId, async (client) => {
    const result = await client.query<{
      organizations: string;
      projects: string;
      tasks: string;
      labels: string;
      comments: string;
      activity: string;
    }>(`
      SELECT
        (SELECT count(*)::text FROM organizations) AS organizations,
        (SELECT count(*)::text FROM projects) AS projects,
        (SELECT count(*)::text FROM tasks) AS tasks,
        (SELECT count(*)::text FROM labels) AS labels,
        (SELECT count(*)::text FROM comments) AS comments,
        (SELECT count(*)::text FROM activity_events) AS activity
    `);
    return result.rows[0];
  });
}

describe('RLS access policies', () => {
  test('members see only the selected organization data', async () => {
    const fixture = await policyFixture();

    expect(await visibleCounts(fixture.member.userId, fixture.orgA.organizationId)).toEqual({
      organizations: '1',
      projects: '1',
      tasks: '1',
      labels: '1',
      comments: '1',
      activity: '1'
    });

    expect(await visibleCounts(fixture.member.userId, fixture.orgB.organizationId)).toEqual({
      organizations: '0',
      projects: '0',
      tasks: '0',
      labels: '0',
      comments: '0',
      activity: '0'
    });
  });

  test('removed members and members of other organizations see no tenant data', async () => {
    const fixture = await policyFixture();

    expect(await visibleCounts(fixture.removed.userId, fixture.orgA.organizationId)).toEqual({
      organizations: '0',
      projects: '0',
      tasks: '0',
      labels: '0',
      comments: '0',
      activity: '0'
    });

    expect(
      await visibleCounts(fixture.orgB.ownerUserId, fixture.orgA.organizationId)
    ).toEqual({
      organizations: '0',
      projects: '0',
      tasks: '0',
      labels: '0',
      comments: '0',
      activity: '0'
    });
  });

  test('viewers are read-only', async () => {
    const fixture = await policyFixture();

    const visible = await withAppContext(
      fixture.viewer.userId,
      fixture.orgA.organizationId,
      async (client) => client.query('SELECT * FROM tasks')
    );
    expect(visible.rowCount).toBe(1);

    const error = await captureDatabaseError(() =>
      withAppContext(fixture.viewer.userId, fixture.orgA.organizationId, async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title)
           VALUES ($1, $2, $3, 'Viewer task')`,
          [fixture.orgA.organizationId, fixture.projectA.projectId, fixture.statusA.statusId]
        );
      })
    );

    expect(error.code).toBe('42501');
  });

  test('members can create, update, and delete tasks', async () => {
    const fixture = await policyFixture();

    await withAppContext(fixture.member.userId, fixture.orgA.organizationId, async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, project_id, status_id, title)
         VALUES ($1, $2, $3, 'Member task')
         RETURNING id`,
        [fixture.orgA.organizationId, fixture.projectA.projectId, fixture.statusA.statusId]
      );
      expect(inserted.rowCount).toBe(1);

      const updated = await client.query(
        'UPDATE tasks SET title = $1 WHERE id = $2',
        ['Updated member task', inserted.rows[0].id]
      );
      expect(updated.rowCount).toBe(1);

      const deleted = await client.query('DELETE FROM tasks WHERE id = $1', [
        inserted.rows[0].id
      ]);
      expect(deleted.rowCount).toBe(1);
    });
  });

  test('members cannot manage projects, statuses, or labels', async () => {
    const fixture = await policyFixture();

    const error = await captureDatabaseError(() =>
      withAppContext(fixture.member.userId, fixture.orgA.organizationId, async (client) => {
        await client.query(
          'INSERT INTO projects (organization_id, name) VALUES ($1, $2)',
          [fixture.orgA.organizationId, 'Member project']
        );
      })
    );

    expect(error.code).toBe('42501');
  });

  test('admins can manage projects, statuses, and labels', async () => {
    const fixture = await policyFixture();

    await withAppContext(fixture.admin.userId, fixture.orgA.organizationId, async (client) => {
      const project = await client.query<{ id: string }>(
        'INSERT INTO projects (organization_id, name) VALUES ($1, $2) RETURNING id',
        [fixture.orgA.organizationId, 'Admin project']
      );
      expect(project.rowCount).toBe(1);

      const status = await client.query(
        `INSERT INTO task_statuses (organization_id, project_id, name, category)
         VALUES ($1, $2, 'Admin status', 'active')`,
        [fixture.orgA.organizationId, project.rows[0].id]
      );
      expect(status.rowCount).toBe(1);

      const label = await client.query(
        'INSERT INTO labels (organization_id, name) VALUES ($1, $2)',
        [fixture.orgA.organizationId, 'Admin label']
      );
      expect(label.rowCount).toBe(1);
    });
  });

  test('rejects cross-organization writes', async () => {
    const fixture = await policyFixture();

    const error = await captureDatabaseError(() =>
      withAppContext(fixture.member.userId, fixture.orgA.organizationId, async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title)
           VALUES ($1, $2, $3, 'Cross-org write')`,
          [fixture.orgB.organizationId, fixture.projectB.projectId, fixture.statusB.statusId]
        );
      })
    );

    expect(error.code).toBe('42501');
  });

  test('binds new comments and activity to the acting membership', async () => {
    const fixture = await policyFixture();

    await withAppContext(fixture.member.userId, fixture.orgA.organizationId, async (client) => {
      const ownComment = await client.query(
        `INSERT INTO comments (organization_id, task_id, author_membership_id, body)
         VALUES ($1, $2, $3, 'Own comment')`,
        [fixture.orgA.organizationId, fixture.taskA.taskId, fixture.member.membershipId]
      );
      expect(ownComment.rowCount).toBe(1);

      const ownActivity = await client.query(
        `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type, payload)
         VALUES ($1, $2, $3, 'task_updated', '{"old": {}, "new": {}}'::jsonb)`,
        [fixture.orgA.organizationId, fixture.taskA.taskId, fixture.member.membershipId]
      );
      expect(ownActivity.rowCount).toBe(1);
    });

    const commentError = await captureDatabaseError(() =>
      withAppContext(fixture.member.userId, fixture.orgA.organizationId, async (client) => {
        await client.query(
          `INSERT INTO comments (organization_id, task_id, author_membership_id, body)
           VALUES ($1, $2, $3, 'Spoofed comment')`,
          [fixture.orgA.organizationId, fixture.taskA.taskId, fixture.admin.membershipId]
        );
      })
    );
    expect(commentError.code).toBe('42501');

    const activityError = await captureDatabaseError(() =>
      withAppContext(fixture.member.userId, fixture.orgA.organizationId, async (client) => {
        await client.query(
          `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type, payload)
           VALUES ($1, $2, $3, 'task_updated', '{"old": {}, "new": {}}'::jsonb)`,
          [fixture.orgA.organizationId, fixture.taskA.taskId, fixture.admin.membershipId]
        );
      })
    );
    expect(activityError.code).toBe('42501');
  });

  test('limits visible users to self and organization co-members', async () => {
    const fixture = await policyFixture();

    const result = await withAppContext(
      fixture.member.userId,
      fixture.orgA.organizationId,
      async (client) =>
        client.query<{ self: string; co_member: string; other_org: string }>(
          `SELECT
             (SELECT count(*)::text FROM users WHERE id = $1) AS self,
             (SELECT count(*)::text FROM users WHERE id = $2) AS co_member,
             (SELECT count(*)::text FROM users WHERE id = $3) AS other_org`,
          [fixture.member.userId, fixture.admin.userId, fixture.orgB.ownerUserId]
        )
    );

    expect(result.rows[0]).toEqual({ self: '1', co_member: '1', other_org: '0' });
  });

  test('lets admins update workspace settings but not members', async () => {
    const fixture = await policyFixture();

    const adminUpdate = await withAppContext(
      fixture.admin.userId,
      fixture.orgA.organizationId,
      async (client) =>
        client.query(
          'UPDATE workspace_settings SET timezone = $1 WHERE organization_id = $2',
          ['America/New_York', fixture.orgA.organizationId]
        )
    );
    expect(adminUpdate.rowCount).toBe(1);

    const memberUpdate = await withAppContext(
      fixture.member.userId,
      fixture.orgA.organizationId,
      async (client) =>
        client.query(
          'UPDATE workspace_settings SET timezone = $1 WHERE organization_id = $2',
          ['Europe/London', fixture.orgA.organizationId]
        )
    );
    expect(memberUpdate.rowCount).toBe(0);
  });
});
