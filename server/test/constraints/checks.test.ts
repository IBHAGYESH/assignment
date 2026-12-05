import {
  addMember,
  captureDatabaseError,
  createProject,
  createStatus,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('check constraints and validation triggers', () => {
  test('rejects invalid roles, priorities, and status categories', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);

    const roleError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO memberships (organization_id, user_id, role)
           VALUES ($1, $2, 'superuser')`,
          [org.organizationId, org.ownerUserId]
        );
      })
    );
    expect(roleError.code).toBe('23514');
    expect(roleError.constraint).toBe('memberships_role_check');

    const priorityError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title, priority)
           VALUES ($1, $2, $3, 'Task', 'critical')`,
          [org.organizationId, project.projectId, status.statusId]
        );
      })
    );
    expect(priorityError.code).toBe('23514');
    expect(priorityError.constraint).toBe('tasks_priority_check');

    const categoryError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO task_statuses (organization_id, project_id, name, category)
           VALUES ($1, $2, 'Paused', 'paused')`,
          [org.organizationId, project.projectId]
        );
      })
    );
    expect(categoryError.code).toBe('23514');
    expect(categoryError.constraint).toBe('task_statuses_category_check');
  });

  test('rejects blank names, titles, and comment bodies', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);

    const titleError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO tasks (organization_id, project_id, status_id, title)
           VALUES ($1, $2, $3, '   ')`,
          [org.organizationId, project.projectId, status.statusId]
        );
      })
    );
    expect(titleError.code).toBe('23514');
    expect(titleError.constraint).toBe('tasks_title_not_blank');

    const bodyError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        const task = await client.query<{ id: string }>(
          `INSERT INTO tasks (organization_id, project_id, status_id, title)
           VALUES ($1, $2, $3, 'Task')
           RETURNING id`,
          [org.organizationId, project.projectId, status.statusId]
        );
        await client.query(
          `INSERT INTO comments (organization_id, task_id, author_membership_id, body)
           VALUES ($1, $2, $3, '   ')`,
          [org.organizationId, task.rows[0].id, org.ownerMembershipId]
        );
      })
    );
    expect(bodyError.code).toBe('23514');
    expect(bodyError.constraint).toBe('comments_body_not_blank');
  });

  test('rejects malformed organization slugs, emails, and label colors', async () => {
    const org = await seedOrganization('org');

    const slugError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          'INSERT INTO organizations (name, slug) VALUES ($1, $2)',
          ['Bad', 'Bad Slug']
        );
      })
    );
    expect(slugError.code).toBe('23514');
    expect(slugError.constraint).toBe('organizations_slug_format');

    const emailError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          "INSERT INTO users (email, display_name) VALUES ('not-an-email', 'Bad')"
        );
      })
    );
    expect(emailError.code).toBe('23514');
    expect(emailError.constraint).toBe('users_email_format');

    const colorError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          "INSERT INTO labels (organization_id, name, color) VALUES ($1, 'Bad', 'red')",
          [org.organizationId]
        );
      })
    );
    expect(colorError.code).toBe('23514');
    expect(colorError.constraint).toBe('labels_color_format');
  });

  test('validates workspace timezones against pg_timezone_names', async () => {
    const org = await seedOrganization('org');

    await expect(
      withAdmin(async (client) => {
        await client.query(
          'UPDATE workspace_settings SET timezone = $1 WHERE organization_id = $2',
          ['America/New_York', org.organizationId]
        );
      })
    ).resolves.toBeUndefined();

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          'UPDATE workspace_settings SET timezone = $1 WHERE organization_id = $2',
          ['Mars/Olympus', org.organizationId]
        );
      })
    );

    expect(error.code).toBe('23514');
    expect(error.message).toContain('invalid timezone');
  });

  test('rejects invalid activity event types and non-object payloads', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);
    const task = await withAdmin(async (client) =>
      client.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, project_id, status_id, title)
         VALUES ($1, $2, $3, 'Task')
         RETURNING id`,
        [org.organizationId, project.projectId, status.statusId]
      )
    );

    const typeError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type)
           VALUES ($1, $2, $3, 'not_an_event')`,
          [org.organizationId, task.rows[0].id, org.ownerMembershipId]
        );
      })
    );
    expect(typeError.code).toBe('23514');
    expect(typeError.constraint).toBe('activity_events_type_check');

    const payloadError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type, payload)
           VALUES ($1, $2, $3, 'task_updated', '[]'::jsonb)`,
          [org.organizationId, task.rows[0].id, org.ownerMembershipId]
        );
      })
    );
    expect(payloadError.code).toBe('23514');
    expect(payloadError.constraint).toBe('activity_events_payload_shape');

    const missingKeysError = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type, payload)
           VALUES ($1, $2, $3, 'task_updated', '{"title": "Task"}'::jsonb)`,
          [org.organizationId, task.rows[0].id, org.ownerMembershipId]
        );
      })
    );
    expect(missingKeysError.code).toBe('23514');
    expect(missingKeysError.constraint).toBe('activity_events_payload_shape');
  });

  test('allows only the four confirmed priorities', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);

    for (const priority of ['low', 'medium', 'high', 'urgent']) {
      await expect(
        withAdmin(async (client) => {
          await client.query(
            `INSERT INTO tasks (organization_id, project_id, status_id, title, priority)
             VALUES ($1, $2, $3, $4, $5)`,
            [org.organizationId, project.projectId, status.statusId, `${priority} task`, priority]
          );
        })
      ).resolves.toBeUndefined();
    }
  });
});
