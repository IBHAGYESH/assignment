import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });
dotenv.config({ quiet: true });

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://app_owner:app_owner_dev@localhost:5432/app';

const seedSql = `
  INSERT INTO organizations (id, name, slug) VALUES
    ('00000000-0000-4000-8000-000000000001', 'Acme', 'acme'),
    ('00000000-0000-4000-8000-000000000002', 'Globex', 'globex')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO users (id, email, display_name) VALUES
    ('00000000-0000-4000-8000-000000000101', 'owner@example.com', 'Acme Owner'),
    ('00000000-0000-4000-8000-000000000102', 'admin@example.com', 'Acme Admin'),
    ('00000000-0000-4000-8000-000000000103', 'member@example.com', 'Acme Member'),
    ('00000000-0000-4000-8000-000000000104', 'viewer@example.com', 'Acme Viewer'),
    ('00000000-0000-4000-8000-000000000105', 'globex-owner@example.com', 'Globex Owner'),
    ('00000000-0000-4000-8000-000000000106', 'former@example.com', 'Former Member')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO memberships (id, organization_id, user_id, role)
  SELECT v.id::uuid, v.organization_id::uuid, v.user_id::uuid, v.role::text
  FROM (VALUES
    ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'owner'),
    ('00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000105', 'owner')
  ) AS v(id, organization_id, user_id, role)
  WHERE NOT EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.organization_id = v.organization_id::uuid
      AND m.user_id = v.user_id::uuid
  );

  INSERT INTO memberships (id, organization_id, user_id, role)
  SELECT v.id::uuid, v.organization_id::uuid, v.user_id::uuid, v.role::text
  FROM (VALUES
    ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'admin'),
    ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000103', 'member'),
    ('00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000104', 'viewer'),
    ('00000000-0000-4000-8000-000000000206', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000106', 'member')
  ) AS v(id, organization_id, user_id, role)
  WHERE NOT EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.organization_id = v.organization_id::uuid
      AND m.user_id = v.user_id::uuid
  );

  INSERT INTO projects (id, organization_id, name, description) VALUES
    ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000001', 'Website Launch', 'Acme website launch'),
    ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000001', 'Mobile App', 'Acme mobile app'),
    ('00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000002', 'Globex Rollout', 'Globex rollout')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO task_statuses (id, organization_id, project_id, name, category, position, is_default) VALUES
    ('00000000-0000-4000-8000-000000000401', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', 'Todo', 'backlog', 0, true),
    ('00000000-0000-4000-8000-000000000402', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', 'In Progress', 'active', 1, false),
    ('00000000-0000-4000-8000-000000000403', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', 'Done', 'completed', 2, false),
    ('00000000-0000-4000-8000-000000000404', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', 'Cancelled', 'cancelled', 3, false),
    ('00000000-0000-4000-8000-000000000411', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000302', 'Backlog', 'backlog', 0, true),
    ('00000000-0000-4000-8000-000000000412', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000302', 'Doing', 'active', 1, false),
    ('00000000-0000-4000-8000-000000000413', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000302', 'Done', 'completed', 2, false),
    ('00000000-0000-4000-8000-000000000421', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000303', 'Backlog', 'backlog', 0, true),
    ('00000000-0000-4000-8000-000000000422', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000303', 'Active', 'active', 1, false),
    ('00000000-0000-4000-8000-000000000423', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000303', 'Done', 'completed', 2, false)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO labels (id, organization_id, name, color) VALUES
    ('00000000-0000-4000-8000-000000000501', '00000000-0000-4000-8000-000000000001', 'backend', '#2563EB'),
    ('00000000-0000-4000-8000-000000000502', '00000000-0000-4000-8000-000000000001', 'frontend', '#16A34A')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO tasks
    (id, organization_id, project_id, status_id, title, description, priority, assignee_membership_id, created_by_membership_id, due_date, position, created_at)
  SELECT
    v.id::uuid,
    v.organization_id::uuid,
    v.project_id::uuid,
    v.status_id::uuid,
    v.title::text,
    v.description::text,
    v.priority::text,
    v.assignee_membership_id::uuid,
    v.created_by_membership_id::uuid,
    v.due_date::date,
    v.position::integer,
    v.created_at::timestamptz
  FROM (VALUES
    ('00000000-0000-4000-8000-000000000601', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000402', 'Ship onboarding flow', 'Finish onboarding before launch.', 'high', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000201', CURRENT_DATE - 2, 0, now() - interval '10 days'),
    ('00000000-0000-4000-8000-000000000602', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000401', 'Fix login regression', 'Users cannot reset passwords.', 'urgent', '00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000202', CURRENT_DATE + 1, 1, now() - interval '9 days'),
    ('00000000-0000-4000-8000-000000000603', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000403', 'Write launch notes', 'Completed by a former member.', 'medium', '00000000-0000-4000-8000-000000000206', '00000000-0000-4000-8000-000000000201', CURRENT_DATE - 5, 0, now() - interval '8 days'),
    ('00000000-0000-4000-8000-000000000604', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000401', 'Plan Q3 roadmap', NULL, 'low', NULL, '00000000-0000-4000-8000-000000000201', CURRENT_DATE + 10, 0, now() - interval '7 days'),
    ('00000000-0000-4000-8000-000000000605', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000412', 'Prototype mobile navigation', 'Navigation spike.', 'medium', '00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000201', CURRENT_DATE - 3, 0, now() - interval '6 days'),
    ('00000000-0000-4000-8000-000000000606', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000411', 'Triage mobile bugs', NULL, 'urgent', '00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000201', CURRENT_DATE, 0, now() - interval '5 days'),
    ('00000000-0000-4000-8000-000000000611', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000422', 'Globex rollout', 'Second organization task.', 'high', '00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000205', CURRENT_DATE + 3, 0, now() - interval '4 days')
  ) AS v(id, organization_id, project_id, status_id, title, description, priority, assignee_membership_id, created_by_membership_id, due_date, position, created_at)
  WHERE NOT EXISTS (
    SELECT 1 FROM tasks t WHERE t.id = v.id::uuid
  );

  INSERT INTO task_labels (task_id, label_id, organization_id) VALUES
    ('00000000-0000-4000-8000-000000000601', '00000000-0000-4000-8000-000000000502', '00000000-0000-4000-8000-000000000001'),
    ('00000000-0000-4000-8000-000000000602', '00000000-0000-4000-8000-000000000501', '00000000-0000-4000-8000-000000000001')
  ON CONFLICT (task_id, label_id) DO NOTHING;

  UPDATE memberships
  SET removed_at = COALESCE(removed_at, now())
  WHERE id = '00000000-0000-4000-8000-000000000206';
`;

export async function seedDevData(url = databaseUrl): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(seedSql);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  await seedDevData();
  console.log('Seeded Acme: 00000000-0000-4000-8000-000000000001');
  console.log('Seeded Globex: 00000000-0000-4000-8000-000000000002');
  console.log('Seed users: owner@example.com, admin@example.com, member@example.com, viewer@example.com');
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
