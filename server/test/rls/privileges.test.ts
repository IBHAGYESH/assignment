import { ensureMigrations, resetDatabase, withAdmin } from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

describe('database role and privilege boundaries', () => {
  test('app_user is not a superuser, cannot bypass RLS, and owns no tenant tables', async () => {
    const role = await withAdmin(async (client) =>
      client.query<{ rolsuper: boolean; rolbypassrls: boolean; rolcreatedb: boolean; rolcreaterole: boolean }>(
        `SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
         FROM pg_roles
         WHERE rolname = 'app_user'`
      )
    );

    expect(role.rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false
    });

    const owners = await withAdmin(async (client) =>
      client.query<{ tablename: string; tableowner: string }>(`
        SELECT tablename, tableowner
        FROM pg_tables
        WHERE schemaname = 'public'
      `)
    );

    for (const table of owners.rows) {
      expect(table.tableowner).toBe('app_owner');
      expect(table.tableowner).not.toBe('app_user');
    }
  });

  test('withholds destructive privileges from app_user where required', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{
        users_insert: boolean;
        users_delete: boolean;
        memberships_delete: boolean;
        comments_delete: boolean;
        task_labels_update: boolean;
        comments_update: boolean;
      }>(`
        SELECT
          has_table_privilege('app_user', 'users', 'INSERT') AS users_insert,
          has_table_privilege('app_user', 'users', 'DELETE') AS users_delete,
          has_table_privilege('app_user', 'memberships', 'DELETE') AS memberships_delete,
          has_table_privilege('app_user', 'comments', 'DELETE') AS comments_delete,
          has_table_privilege('app_user', 'task_labels', 'UPDATE') AS task_labels_update,
          has_table_privilege('app_user', 'comments', 'UPDATE') AS comments_update
      `)
    );

    expect(result.rows[0]).toEqual({
      users_insert: false,
      users_delete: false,
      memberships_delete: false,
      comments_delete: false,
      task_labels_update: false,
      comments_update: true
    });
  });

  test('defines RLS helpers as SECURITY DEFINER with a fixed search_path', async () => {
    const result = await withAdmin(async (client) =>
      client.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(`
        SELECT p.proname, p.prosecdef, p.proconfig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'app'
          AND p.proname IN (
            'is_org_member',
            'is_org_admin',
            'is_org_owner',
            'current_membership_id',
            'shares_org_with_user'
          )
        ORDER BY p.proname
      `)
    );

    expect(result.rows).toHaveLength(5);

    for (const helper of result.rows) {
      expect(helper.prosecdef).toBe(true);
      expect(helper.proconfig?.some((entry) => entry.startsWith('search_path='))).toBe(true);
    }
  });
});
