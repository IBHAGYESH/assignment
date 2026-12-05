import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { runMigrations } from '../../src/db/migrate';

const port = process.env.POSTGRES_PORT ?? '5432';

export const ADMIN_DATABASE_URL =
  process.env.TEST_ADMIN_DATABASE_URL ??
  `postgres://postgres:postgres@localhost:${port}/app_test`;

export const OWNER_DATABASE_URL =
  process.env.TEST_OWNER_DATABASE_URL ??
  `postgres://app_owner:app_owner_dev@localhost:${port}/app_test`;

export const APP_DATABASE_URL =
  process.env.TEST_APP_DATABASE_URL ??
  `postgres://app_user:app_user_dev@localhost:${port}/app_test`;

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type StatusCategory = 'backlog' | 'active' | 'completed' | 'cancelled';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';

export interface OrganizationFixture {
  organizationId: string;
  ownerUserId: string;
  ownerMembershipId: string;
  slug: string;
}

export interface MemberFixture {
  userId: string;
  membershipId: string;
  email: string;
  role: Role;
}

export interface ProjectFixture {
  projectId: string;
}

export interface StatusFixture {
  statusId: string;
}

export interface LabelFixture {
  labelId: string;
}

export interface TaskFixture {
  taskId: string;
}

let migrationsPromise: Promise<void> | undefined;

export function ensureMigrations(): Promise<void> {
  migrationsPromise ??= runMigrations(OWNER_DATABASE_URL);
  return migrationsPromise;
}

export async function withClient<T>(
  databaseUrl: string,
  callback: (client: Client) => Promise<T>
): Promise<T> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

export function withAdmin<T>(callback: (client: Client) => Promise<T>): Promise<T> {
  return withClient(ADMIN_DATABASE_URL, callback);
}

export function withOwner<T>(callback: (client: Client) => Promise<T>): Promise<T> {
  return withClient(OWNER_DATABASE_URL, callback);
}

export async function withAppContext<T>(
  userId: string,
  organizationId: string | null,
  callback: (client: Client) => Promise<T>
): Promise<T> {
  return withClient(APP_DATABASE_URL, async (client) => {
    await client.query('BEGIN');

    try {
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);

      if (organizationId) {
        await client.query(
          "SELECT set_config('app.current_organization_id', $1, true)",
          [organizationId]
        );
      }

      const result = await callback(client);
      await client.query('ROLLBACK');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

export async function withAppContextCommitted<T>(
  userId: string,
  organizationId: string | null,
  callback: (client: Client) => Promise<T>
): Promise<T> {
  return withClient(APP_DATABASE_URL, async (client) => {
    await client.query('BEGIN');

    try {
      await setLocalContext(client, userId, organizationId ?? undefined);
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

export async function setLocalContext(
  client: Client,
  userId: string,
  organizationId?: string
): Promise<void> {
  await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);

  if (organizationId) {
    await client.query(
      "SELECT set_config('app.current_organization_id', $1, true)",
      [organizationId]
    );
  }
}

export async function resetDatabase(): Promise<void> {
  await withAdmin(async (client) => {
    await client.query(`
      TRUNCATE TABLE
        activity_events,
        comments,
        task_labels,
        tasks,
        task_statuses,
        labels,
        projects,
        workspace_settings,
        memberships,
        users,
        organizations
      RESTART IDENTITY CASCADE
    `);
  });
}

export async function createUserWithoutMembership(
  prefix = 'user'
): Promise<{ userId: string; email: string }> {
  const suffix = randomUUID().slice(0, 8);
  const email = `${prefix}-${suffix}@example.com`;

  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
      [email, `${prefix} user`]
    );
    return { userId: result.rows[0].id, email };
  });
}

export async function seedOrganization(prefix = 'org'): Promise<OrganizationFixture> {
  const suffix = randomUUID().slice(0, 8);
  const slug = `${prefix.toLowerCase()}-${suffix}`;
  const email = `${slug}@example.com`;

  return withAdmin(async (client) => {
    await client.query('BEGIN');

    try {
      const organization = await client.query<{ id: string }>(
        'INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id',
        [prefix, slug]
      );
      const user = await client.query<{ id: string }>(
        'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
        [email, `${prefix} owner`]
      );
      const membership = await client.query<{ id: string }>(
        `INSERT INTO memberships (organization_id, user_id, role)
         VALUES ($1, $2, 'owner')
         RETURNING id`,
        [organization.rows[0].id, user.rows[0].id]
      );

      await client.query('COMMIT');

      return {
        organizationId: organization.rows[0].id,
        ownerUserId: user.rows[0].id,
        ownerMembershipId: membership.rows[0].id,
        slug
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

export async function addMember(
  organizationId: string,
  role: Role,
  actingOwnerUserId?: string
): Promise<MemberFixture> {
  const suffix = randomUUID().slice(0, 8);
  const email = `${role}-${suffix}@example.com`;

  return withAdmin(async (client) => {
    await client.query('BEGIN');

    try {
      if (actingOwnerUserId) {
        await setLocalContext(client, actingOwnerUserId);
      }

      const user = await client.query<{ id: string }>(
        'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
        [email, `${role} user`]
      );
      const membership = await client.query<{ id: string }>(
        `INSERT INTO memberships (organization_id, user_id, role)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [organizationId, user.rows[0].id, role]
      );

      await client.query('COMMIT');

      return {
        userId: user.rows[0].id,
        membershipId: membership.rows[0].id,
        email,
        role
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

export async function createProject(
  organizationId: string,
  name = 'Project'
): Promise<ProjectFixture> {
  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      'INSERT INTO projects (organization_id, name) VALUES ($1, $2) RETURNING id',
      [organizationId, name]
    );
    return { projectId: result.rows[0].id };
  });
}

export async function createStatus(
  organizationId: string,
  projectId: string,
  name = 'Todo',
  category: StatusCategory = 'backlog',
  options: { isDefault?: boolean; position?: number } = {}
): Promise<StatusFixture> {
  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO task_statuses
         (organization_id, project_id, name, category, is_default, position)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        organizationId,
        projectId,
        name,
        category,
        options.isDefault ?? false,
        options.position ?? 0
      ]
    );
    return { statusId: result.rows[0].id };
  });
}

export async function createLabel(
  organizationId: string,
  name = 'Label'
): Promise<LabelFixture> {
  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      'INSERT INTO labels (organization_id, name) VALUES ($1, $2) RETURNING id',
      [organizationId, name]
    );
    return { labelId: result.rows[0].id };
  });
}

export async function createTask(
  organizationId: string,
  projectId: string,
  statusId: string,
  options: {
    title?: string;
    priority?: Priority;
    assigneeMembershipId?: string | null;
    createdByMembershipId?: string | null;
    dueDate?: string | null;
    position?: number | null;
    createdAt?: string | Date | null;
  } = {}
): Promise<TaskFixture> {
  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO tasks
         (organization_id, project_id, status_id, title, priority, assignee_membership_id, created_by_membership_id, due_date, position, created_at)
       VALUES (
         $1,
         $2,
         $3,
         $4,
         $5,
         $6,
         $7,
         $8,
         COALESCE(
           $9,
           (
             SELECT COALESCE(MAX(position) + 1, 0)
             FROM tasks
             WHERE organization_id = $1
               AND project_id = $2
               AND status_id = $3
           )
         ),
         COALESCE($10::timestamptz, now())
       )
       RETURNING id`,
      [
        organizationId,
        projectId,
        statusId,
        options.title ?? 'Task',
        options.priority ?? 'medium',
        options.assigneeMembershipId ?? null,
        options.createdByMembershipId ?? null,
        options.dueDate ?? null,
        options.position ?? null,
        options.createdAt ?? null
      ]
    );
    return { taskId: result.rows[0].id };
  });
}

export async function createComment(
  organizationId: string,
  taskId: string,
  authorMembershipId: string | null,
  body = 'Comment'
): Promise<string> {
  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO comments (organization_id, task_id, author_membership_id, body)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [organizationId, taskId, authorMembershipId, body]
    );
    return result.rows[0].id;
  });
}

export async function createActivity(
  organizationId: string,
  taskId: string,
  actorMembershipId: string | null,
  eventType = 'task_created',
  payload: Record<string, unknown> = { old: null, new: null }
): Promise<string> {
  return withAdmin(async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO activity_events (organization_id, task_id, actor_membership_id, event_type, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id`,
      [organizationId, taskId, actorMembershipId, eventType, JSON.stringify(payload)]
    );
    return result.rows[0].id;
  });
}

export async function createTaskLabel(
  organizationId: string,
  taskId: string,
  labelId: string
): Promise<void> {
  await withAdmin(async (client) => {
    await client.query(
      `INSERT INTO task_labels (organization_id, task_id, label_id)
       VALUES ($1, $2, $3)`,
      [organizationId, taskId, labelId]
    );
  });
}

export interface DatabaseError {
  code?: string;
  constraint?: string;
  message: string;
}

export async function captureDatabaseError(
  operation: () => Promise<unknown>
): Promise<DatabaseError> {
  try {
    await operation();
  } catch (error) {
    const databaseError = error as DatabaseError;
    return {
      code: databaseError.code,
      constraint: databaseError.constraint,
      message: databaseError.message
    };
  }

  throw new Error('Expected database operation to fail');
}
