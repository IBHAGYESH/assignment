import {
  addMember,
  captureDatabaseError,
  createLabel,
  createProject,
  createStatus,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('composite tenant foreign keys', () => {
  test('rejects a task whose project belongs to another organization', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const projectB = await createProject(orgB.organizationId, 'Project B');
    const statusB = await createStatus(orgB.organizationId, projectB.projectId);

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title)
           VALUES ($1, $2, $3, 'Cross-org task')`,
          [orgA.organizationId, projectB.projectId, statusB.statusId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('tasks_project_fk');
  });

  test('rejects a task whose status belongs to another project', async () => {
    const orgA = await seedOrganization('org-a');
    const projectA = await createProject(orgA.organizationId, 'Project A');
    const otherProject = await createProject(orgA.organizationId, 'Other project');
    const otherStatus = await createStatus(orgA.organizationId, otherProject.projectId);

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title)
           VALUES ($1, $2, $3, 'Wrong status')`,
          [orgA.organizationId, projectA.projectId, otherStatus.statusId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('tasks_status_fk');
  });

  test('rejects a task whose creator belongs to another organization', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const projectA = await createProject(orgA.organizationId, 'Project A');
    const statusA = await createStatus(orgA.organizationId, projectA.projectId);

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title, created_by_membership_id)
           VALUES ($1, $2, $3, 'Wrong creator', $4)`,
          [orgA.organizationId, projectA.projectId, statusA.statusId, orgB.ownerMembershipId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('tasks_created_by_fk');
  });

  test('rejects a status whose project belongs to another organization', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const projectB = await createProject(orgB.organizationId, 'Project B');

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO task_statuses (organization_id, project_id, name, category)
           VALUES ($1, $2, 'Cross-org status', 'backlog')`,
          [orgA.organizationId, projectB.projectId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('task_statuses_project_fk');
  });

  test('rejects a task-label link across organizations', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const projectA = await createProject(orgA.organizationId, 'Project A');
    const statusA = await createStatus(orgA.organizationId, projectA.projectId);
    const labelB = await createLabel(orgB.organizationId, 'Label B');
    const taskA = await withAdmin(async (client) =>
      client.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, project_id, status_id, title)
         VALUES ($1, $2, $3, 'Task A')
         RETURNING id`,
        [orgA.organizationId, projectA.projectId, statusA.statusId]
      )
    );

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO task_labels (organization_id, task_id, label_id)
           VALUES ($1, $2, $3)`,
          [orgA.organizationId, taskA.rows[0].id, labelB.labelId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('task_labels_label_fk');
  });

  test('rejects a comment whose task belongs to another organization', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const projectB = await createProject(orgB.organizationId, 'Project B');
    const statusB = await createStatus(orgB.organizationId, projectB.projectId);
    const taskB = await withAdmin(async (client) =>
      client.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, project_id, status_id, title)
         VALUES ($1, $2, $3, 'Task B')
         RETURNING id`,
        [orgB.organizationId, projectB.projectId, statusB.statusId]
      )
    );

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO comments (organization_id, task_id, author_membership_id, body)
           VALUES ($1, $2, $3, 'Cross-org comment')`,
          [orgA.organizationId, taskB.rows[0].id, orgA.ownerMembershipId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('comments_task_fk');
  });

  test('rejects an activity event whose task belongs to another organization', async () => {
    const orgA = await seedOrganization('org-a');
    const orgB = await seedOrganization('org-b');
    const projectB = await createProject(orgB.organizationId, 'Project B');
    const statusB = await createStatus(orgB.organizationId, projectB.projectId);
    const taskB = await withAdmin(async (client) =>
      client.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, project_id, status_id, title)
         VALUES ($1, $2, $3, 'Task B')
         RETURNING id`,
        [orgB.organizationId, projectB.projectId, statusB.statusId]
      )
    );

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type)
           VALUES ($1, $2, $3, 'task_updated')`,
          [orgA.organizationId, taskB.rows[0].id, orgA.ownerMembershipId]
        );
      })
    );

    expect(error.code).toBe('23503');
    expect(error.constraint).toBe('activity_events_task_fk');
  });

  test('rejects a removed member as a new assignee while preserving an existing assignment', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);

    await withAdmin(async (client) => {
      await client.query(
        `INSERT INTO tasks (organization_id, project_id, status_id, title, assignee_membership_id)
         VALUES ($1, $2, $3, 'Assigned while active', $4)`,
        [org.organizationId, project.projectId, status.statusId, member.membershipId]
      );
      await client.query(
        'UPDATE memberships SET removed_at = now() WHERE id = $1',
        [member.membershipId]
      );
    });

    const preserved = await withAdmin(async (client) =>
      client.query<{ assignee_membership_id: string | null }>(
        `SELECT assignee_membership_id
         FROM tasks
         WHERE organization_id = $1 AND title = 'Assigned while active'`,
        [org.organizationId]
      )
    );

    expect(preserved.rows[0].assignee_membership_id).toBe(member.membershipId);

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title, assignee_membership_id)
           VALUES ($1, $2, $3, 'Assigned after removal', $4)`,
          [org.organizationId, project.projectId, status.statusId, member.membershipId]
        );
      })
    );

    expect(error.code).toBe('23514');
    expect(error.message).toContain('assignee must be an active member');
  });
});
