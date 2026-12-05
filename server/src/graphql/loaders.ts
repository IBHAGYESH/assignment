import DataLoader from 'dataloader';
import type { Kysely } from 'kysely';
import type {
  Database,
  MembershipRow,
  ProjectRow,
  TaskStatusRow,
  UserRow
} from '../db/types';

export interface TenantLoaderKey {
  organizationId: string;
  id: string;
}

export interface Loaders {
  project: DataLoader<TenantLoaderKey, ProjectRow | null, string>;
  status: DataLoader<TenantLoaderKey, TaskStatusRow | null, string>;
  membership: DataLoader<TenantLoaderKey, MembershipRow | null, string>;
  user: DataLoader<string, UserRow | null>;
}

function cacheKey(key: TenantLoaderKey): string {
  return `${key.organizationId}:${key.id}`;
}

function groupByOrganization(keys: readonly TenantLoaderKey[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();

  for (const key of keys) {
    const ids = groups.get(key.organizationId);

    if (ids) {
      ids.push(key.id);
    } else {
      groups.set(key.organizationId, [key.id]);
    }
  }

  return groups;
}

export function createLoaders(db: Kysely<Database>): Loaders {
  const project = new DataLoader<TenantLoaderKey, ProjectRow | null, string>(
    async (keys) => {
      if (keys.length === 0) {
        return [];
      }

      const organizations = [...new Set(keys.map((key) => key.organizationId))];
      const ids = [...new Set(keys.map((key) => key.id))];
      const rows = await db
        .selectFrom('projects')
        .selectAll()
        .where('organization_id', 'in', organizations)
        .where('id', 'in', ids)
        .execute();
      const rowMap = new Map(
        rows.map((row) => [
          cacheKey({ organizationId: row.organization_id, id: row.id }),
          row
        ])
      );

      return keys.map((key) => rowMap.get(cacheKey(key)) ?? null);
    },
    { cacheKeyFn: cacheKey }
  );

  const status = new DataLoader<TenantLoaderKey, TaskStatusRow | null, string>(
    async (keys) => {
      if (keys.length === 0) {
        return [];
      }

      const organizations = [...new Set(keys.map((key) => key.organizationId))];
      const ids = [...new Set(keys.map((key) => key.id))];
      const rows = await db
        .selectFrom('task_statuses')
        .selectAll()
        .where('organization_id', 'in', organizations)
        .where('id', 'in', ids)
        .execute();
      const rowMap = new Map(
        rows.map((row) => [
          cacheKey({ organizationId: row.organization_id, id: row.id }),
          row
        ])
      );

      return keys.map((key) => rowMap.get(cacheKey(key)) ?? null);
    },
    { cacheKeyFn: cacheKey }
  );

  const membership = new DataLoader<TenantLoaderKey, MembershipRow | null, string>(
    async (keys) => {
      if (keys.length === 0) {
        return [];
      }

      const organizations = [...new Set(keys.map((key) => key.organizationId))];
      const ids = [...new Set(keys.map((key) => key.id))];
      const rows = await db
        .selectFrom('memberships')
        .selectAll()
        .where('organization_id', 'in', organizations)
        .where('id', 'in', ids)
        .execute();
      const rowMap = new Map(
        rows.map((row) => [
          cacheKey({ organizationId: row.organization_id, id: row.id }),
          row
        ])
      );

      return keys.map((key) => rowMap.get(cacheKey(key)) ?? null);
    },
    { cacheKeyFn: cacheKey }
  );

  const user = new DataLoader<string, UserRow | null>(async (ids) => {
    if (ids.length === 0) {
      return [];
    }

    const rows = await db
      .selectFrom('users')
      .selectAll()
      .where('id', 'in', [...new Set(ids)])
      .execute();
    const rowMap = new Map(rows.map((row) => [row.id, row]));

    return ids.map((id) => rowMap.get(id) ?? null);
  });

  return { project, status, membership, user };
}
