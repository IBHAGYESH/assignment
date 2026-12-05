# Task Board Data Model

This document describes `server/db/migrations/001_schema.sql` through `011_task_query_indexes.sql` and `server/src/graphql/schema.graphql`. The SQL migrations and SDL are the source of truth.

## Model rationale and relationships

`organizations` is the tenant root and the workspace. `workspace_settings` is 1:1 with it and holds the workspace timezone used to evaluate whether a `due_date` is overdue. `users` is global. `memberships` joins users to organizations, carries the `owner`, `admin`, `member`, or `viewer` role, and uses `removed_at` for soft deletion. The unique `(organization_id, user_id)` constraint means rejoining reactivates the existing row instead of creating a second membership.

Projects belong to one organization. `task_statuses` are rows per project, so each project can define its own names while the fixed `category` values (`backlog`, `active`, `completed`, `cancelled`) keep workflow semantics consistent. Labels are organization-wide and attach to tasks through `task_labels`. Tasks reference memberships, not users, for assignee and creator, which keeps every reference inside the organization. Comments are soft-deleted with `deleted_at`; `activity_events` are append-only and record actor, constrained event type, timestamp, and a `jsonb` payload containing `old` and `new`.

All tenant tables carry `organization_id`. Parent tables expose `UNIQUE (organization_id, id)` so children can use composite foreign keys. This makes cross-organization references impossible even if RLS is disabled or misconfigured. `created_at` uses `timestamptz(3)` so values round-trip through JavaScript `Date` at millisecond precision. `due_date` is a plain `date`; overdue is a timezone-dependent calculation, not a stored flag.

### GraphQL alignment

Task 2.1 exposes a trimmed GraphQL API. `Task.assignee` is a `Membership` because membership is organization-specific. `Task.status` is `TaskStatus`, and enums mirror database checks. Raw nested collections are not exposed; tasks use a paginated connection and summary aggregates.

### Entity relationships

```mermaid
erDiagram
    ORGANIZATIONS ||--|| WORKSPACE_SETTINGS : configures
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ MEMBERSHIPS : joins
    ORGANIZATIONS ||--o{ PROJECTS : owns
    ORGANIZATIONS ||--o{ LABELS : owns
    PROJECTS ||--o{ TASK_STATUSES : defines
    PROJECTS ||--o{ TASKS : contains
    TASK_STATUSES ||--o{ TASKS : classifies
    MEMBERSHIPS ||--o{ TASKS : assigned_to
    MEMBERSHIPS ||--o{ TASKS : created_by
    MEMBERSHIPS ||--o{ COMMENTS : authors
    MEMBERSHIPS ||--o{ ACTIVITY_EVENTS : acts
    TASKS ||--o{ TASK_LABELS : tagged
    LABELS ||--o{ TASK_LABELS : applied
    TASKS ||--o{ COMMENTS : has
    TASKS ||--o{ ACTIVITY_EVENTS : records
```

Mermaid shows cardinalities; the composite tenant foreign keys are defined in the migrations and described above.

## Query patterns

### Session context

The initial membership lookup runs before an organization is selected. It needs only `app.current_user_id`; the `memberships_select` policy allows the caller’s active rows. After choosing an organization, the application sets the organization context.

```sql
SELECT set_config('app.current_user_id', $1, true);

SELECT organization_id, role
FROM memberships
WHERE user_id = app.current_user_id()
  AND removed_at IS NULL;

SELECT set_config('app.current_organization_id', $2, true);
```

“Across projects” in the following query is scoped to one organization. The current RLS policies require `app.current_organization_id` for every tenant SELECT, so a single cross-organization query is intentionally not supported.

```sql
SELECT
  t.id,
  t.title,
  t.due_date,
  t.priority,
  p.name AS project_name,
  s.name AS status_name
FROM tasks t
JOIN projects p
  ON p.organization_id = t.organization_id
 AND p.id = t.project_id
JOIN task_statuses s
  ON s.organization_id = t.organization_id
 AND s.project_id = t.project_id
 AND s.id = t.status_id
JOIN workspace_settings ws
  ON ws.organization_id = t.organization_id
WHERE t.organization_id = app.current_organization_id()
  AND t.assignee_membership_id = app.current_membership_id(t.organization_id)
  AND t.due_date IS NOT NULL
  AND t.due_date < (now() AT TIME ZONE ws.timezone)::date
  AND s.category NOT IN ('completed', 'cancelled')
ORDER BY t.due_date, t.created_at, t.id;
```

The Task 2.1 board query requires an organization, accepts an optional project, filters by status, priority, assignee, and due-date range, and uses an opaque `(created_at DESC, id DESC)` keyset cursor:

```sql
SELECT t.id, t.title, t.priority, t.due_date, t.status_id, t.created_at
FROM tasks t
WHERE t.organization_id = app.current_organization_id()
  AND ($1::uuid IS NULL OR t.project_id = $1)
  AND t.status_id = ANY($2::uuid[])
  AND ($3::text[] IS NULL OR t.priority = ANY($3::text[]))
  AND ($4::uuid[] IS NULL OR t.assignee_membership_id = ANY($4::uuid[]))
  AND ($5::date IS NULL OR t.due_date >= $5)
  AND ($6::date IS NULL OR t.due_date <= $6)
  AND (t.created_at, t.id) < ($7::timestamptz, $8::uuid)
ORDER BY t.created_at DESC, t.id DESC
LIMIT $9;
```

Summary queries use the status rows as the spine so statuses with zero tasks appear, then count tasks per assignee, priorities, and timezone-aware overdue tasks:

```sql
SELECT s.id, s.name, s.category, s.position, count(t.id) AS task_count
FROM task_statuses s
LEFT JOIN tasks t
  ON t.organization_id = s.organization_id
 AND t.project_id = s.project_id
 AND t.status_id = s.id
WHERE s.organization_id = app.current_organization_id()
  AND s.project_id = $1
GROUP BY s.id, s.name, s.category, s.position
ORDER BY s.position;

SELECT t.assignee_membership_id, count(*) AS task_count
FROM tasks t
WHERE t.organization_id = app.current_organization_id()
  AND t.project_id = $1
GROUP BY t.assignee_membership_id;

SELECT count(*) AS overdue_count
FROM tasks t
JOIN task_statuses s
  ON s.organization_id = t.organization_id
 AND s.project_id = t.project_id
 AND s.id = t.status_id
JOIN workspace_settings ws ON ws.organization_id = t.organization_id
WHERE t.organization_id = app.current_organization_id()
  AND t.project_id = $1
  AND t.due_date IS NOT NULL
  AND t.due_date < (now() AT TIME ZONE ws.timezone)::date
  AND s.category NOT IN ('completed', 'cancelled');
```

Comment and activity timelines use `(organization_id, task_id, created_at, id)` and filter comment tombstones with `deleted_at IS NULL`.

## Indexing strategy

| Index | Query or operation supported |
|---|---|
| `organizations_pkey` | Org lookup, FK target. |
| `organizations_slug_key` | Slug lookup/uniqueness. |
| `users_pkey` | User lookup, FK target. |
| `users_email_lower_key` | Email lookup/uniqueness. |
| `memberships_pkey` | Membership lookup. |
| `memberships_org_user_key` | Bootstrap lookup, rejoin, duplicate prevention. |
| `memberships_org_id_key` | Composite FK target. |
| `memberships_user_id_idx` | Initial “my memberships” query. |
| `memberships_active_org_role_idx` | Role checks, owner invariant, member lists. |
| `workspace_settings_pkey` | Timezone lookup. |
| `projects_pkey` | Project lookup. |
| `projects_org_id_key` | Composite FK target. |
| `projects_organization_id_idx` | Project list. |
| `task_statuses_pkey` | Status lookup. |
| `task_statuses_org_project_id_key` | Composite FK target. |
| `task_statuses_project_name_lower_key` | Status-name uniqueness. |
| `task_statuses_project_default_key` | Default-status lookup/uniqueness. |
| `task_statuses_project_position_idx` | Ordered board columns. |
| `labels_pkey` | Label lookup. |
| `labels_org_id_key` | Composite FK target. |
| `labels_org_name_lower_key` | Label-name uniqueness. |
| `labels_organization_id_idx` | Label list. |
| `tasks_pkey` | Task lookup. |
| `tasks_org_id_key` | Composite FK target. |
| `tasks_project_status_created_idx` | Single project/status board rows and status counts. |
| `tasks_project_status_position_idx` | Per-column position/id keyset pagination for the drag-and-drop board. |
| `tasks_org_created_idx` | Organization-only board keyset order. |
| `tasks_org_project_created_idx` | Project-filtered board keyset order. |
| `tasks_assignee_due_date_idx` | Assigned/overdue tasks, assignee due ranges. |
| `tasks_due_date_idx` | Org-wide due/overdue ranges. |
| `tasks_priority_idx` | Priority filter/distribution. |
| `tasks_project_assignee_idx` | Assignee summary, project/assignee filter. |
| `tasks_project_due_date_idx` | Project overdue/due range. |
| `task_labels_pkey` | Link lookup, duplicate prevention. |
| `task_labels_label_idx` | Tasks for a label. |
| `comments_pkey` | Comment lookup. |
| `comments_org_id_key` | Org-scoped comment identity. |
| `comments_task_created_idx` | Comment timeline. |
| `comments_author_idx` | Comments by author; author policies. |
| `activity_events_pkey` | Activity lookup. |
| `activity_events_org_id_key` | Org-scoped activity identity. |
| `activity_events_task_created_idx` | Activity timeline. |

No latency, throughput, or speedup numbers are claimed; these indexes are mapped to access paths. Plans depend on selectivity, statistics, RLS predicates, and joins. Use `EXPLAIN (ANALYZE, BUFFERS)` on representative data before changing indexes. Index-only scans are not guaranteed.

## Multi-tenancy isolation

Isolation uses a shared schema, `organization_id` on every tenant table, composite foreign keys, and row-level security. The runtime uses non-owner `app_user`. Every request transaction sets `app.current_user_id`; after a verified membership lookup, it sets `app.current_organization_id`. Helpers are `SECURITY DEFINER` with a fixed `search_path`. Missing context returns no tenant rows. Organization creation is controlled by `app.bootstrap_organization`; self-membership insertion is denied. Active members can read the current organization roster, including removed memberships and assignees; removed users have no access.

Isolation limits:

- `app_owner` owns tables and bypasses RLS because `FORCE ROW LEVEL SECURITY` is not enabled. It is for migrations and fixtures only.
- Superusers and roles with `BYPASSRLS` bypass RLS. The runtime role must remain `app_user`.
- RLS protects database rows, not caches, search indexes, logs, exports, or response caches; it is row-level, not column-level.
- Cross-organization reads require separate transactions or organization contexts. Current policies do not provide a single cross-org query.
- Soft-deleted memberships lose access, but existing assignments, comments, and activity remain for history.
- The application must derive the organization from a verified membership, not rely on a client-supplied organization ID alone.

## Migration strategy

The runner applies plain SQL files in lexical order, records each filename and SHA-256 checksum in `schema_migrations`, uses an advisory lock, and wraps each file in a transaction. Applied migrations are immutable; schema changes are new files such as `010_membership_security.sql` and `011_task_query_indexes.sql`.

Use expand-and-contract for production changes:

1. Expand: add tables, nullable columns, and indexes; deploy code that reads old and new shapes and dual-writes when needed.
2. Backfill: migrate rows in batches; add expensive constraints as `NOT VALID`, then `VALIDATE CONSTRAINT`.
3. Switch: move reads/writes to the new structure behind a feature flag while keeping the old structure compatible.
4. Contract: remove old columns, tables, and indexes after all consumers stop using them.

For large tables, use `CREATE INDEX CONCURRENTLY` outside the transactional runner, or add a nontransactional migration mode. Rollback is a forward fix plus the compatibility window, not editing an applied migration. `011_task_query_indexes.sql` is transactional for this small assessment database; apply the same SQL concurrently in production.


## Drag-and-drop extension

Task ordering adds `tasks.position`, a non-null integer scoped to `(organization_id, project_id, status_id)`. Existing rows are backfilled deterministically by `created_at DESC, id DESC` and numbered from zero. A deferrable unique constraint and `tasks_project_status_position_idx` support contiguous per-column ordering and keyset pagination on `(position, id)`.

The existing `tasks` query remains the Task 2.1 cross-column query ordered by `(created_at, id)`. The board uses a new `taskColumn` query for one status at a time, ordered by `(position, id)`. The new `moveTask` mutation reorders within a column or moves a task between statuses of the same project. It runs in one transaction under an advisory lock keyed by organization and project, renumbers affected columns, and writes activity in the same transaction.

Cross-status moves record `task_status_changed`; pure reorders record `task_reordered`; no-op moves record nothing. Viewers cannot move tasks. Filters, partially loaded columns, and pending moves disable dragging because the target position would otherwise be ambiguous.
