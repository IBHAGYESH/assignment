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

describe('uniqueness constraints', () => {
  test('rejects duplicate organization slugs', async () => {
    const org = await seedOrganization('org');

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          'INSERT INTO organizations (name, slug) VALUES ($1, $2)',
          ['Duplicate', org.slug]
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('organizations_slug_key');
  });

  test('rejects duplicate emails case-insensitively', async () => {
    const org = await seedOrganization('org');
    const email = await withAdmin(async (client) => {
      const result = await client.query<{ email: string }>(
        'SELECT email FROM users WHERE id = $1',
        [org.ownerUserId]
      );
      return result.rows[0].email;
    });

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          'INSERT INTO users (email, display_name) VALUES ($1, $2)',
          [email.toUpperCase(), 'Duplicate']
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('users_email_lower_key');
  });

  test('rejects duplicate membership rows for the same organization and user', async () => {
    const org = await seedOrganization('org');
    const member = await addMember(org.organizationId, 'member');

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO memberships (organization_id, user_id, role)
           VALUES ($1, $2, 'viewer')`,
          [org.organizationId, member.userId]
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('memberships_org_user_key');
  });

  test('rejects duplicate status names case-insensitively within a project', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    await createStatus(org.organizationId, project.projectId, 'Todo');

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO task_statuses (organization_id, project_id, name, category)
           VALUES ($1, $2, 'todo', 'active')`,
          [org.organizationId, project.projectId]
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('task_statuses_project_name_lower_key');
  });

  test('allows the same status name in different projects', async () => {
    const org = await seedOrganization('org');
    const first = await createProject(org.organizationId, 'First');
    const second = await createProject(org.organizationId, 'Second');

    await createStatus(org.organizationId, first.projectId, 'Todo');
    await expect(
      createStatus(org.organizationId, second.projectId, 'Todo')
    ).resolves.toBeDefined();
  });

  test('allows at most one default status per project', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    await createStatus(org.organizationId, project.projectId, 'Todo', 'backlog', {
      isDefault: true
    });

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO task_statuses (organization_id, project_id, name, category, is_default)
           VALUES ($1, $2, 'Doing', 'active', true)`,
          [org.organizationId, project.projectId]
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('task_statuses_project_default_key');
  });

  test('rejects duplicate label names case-insensitively within an organization', async () => {
    const org = await seedOrganization('org');
    await createLabel(org.organizationId, 'Backend');

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          'INSERT INTO labels (organization_id, name) VALUES ($1, $2)',
          [org.organizationId, 'backend']
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('labels_org_name_lower_key');
  });

  test('allows the same label name in different organizations', async () => {
    const first = await seedOrganization('org-a');
    const second = await seedOrganization('org-b');

    await createLabel(first.organizationId, 'Backend');
    await expect(createLabel(second.organizationId, 'Backend')).resolves.toBeDefined();
  });

  test('rejects duplicate task-label links', async () => {
    const org = await seedOrganization('org');
    const project = await createProject(org.organizationId, 'Project');
    const status = await createStatus(org.organizationId, project.projectId);
    const label = await createLabel(org.organizationId, 'Backend');
    const task = await withAdmin(async (client) =>
      client.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, project_id, status_id, title)
         VALUES ($1, $2, $3, 'Task')
         RETURNING id`,
        [org.organizationId, project.projectId, status.statusId]
      )
    );

    await withAdmin(async (client) => {
      await client.query(
        `INSERT INTO task_labels (organization_id, task_id, label_id)
         VALUES ($1, $2, $3)`,
        [org.organizationId, task.rows[0].id, label.labelId]
      );
    });

    const error = await captureDatabaseError(() =>
      withAdmin(async (client) => {
        await client.query(
          `INSERT INTO task_labels (organization_id, task_id, label_id)
           VALUES ($1, $2, $3)`,
          [org.organizationId, task.rows[0].id, label.labelId]
        );
      })
    );

    expect(error.code).toBe('23505');
    expect(error.constraint).toBe('task_labels_pkey');
  });
});
