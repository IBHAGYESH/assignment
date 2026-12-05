# Assumptions

## Confirmed by the user

1. An organization is the workspace. `workspace_settings` is 1:1 with `organizations`.
2. Owners and admins manage projects, statuses, and labels. Members manage tasks and comments. Members may edit and delete only their own comments. Owners and admins may delete any comment. Viewers are read-only. Only owners manage owner roles.
3. Labels are organization-wide.
4. Memberships are soft-deleted with `removed_at`. Removed members lose access and cannot receive new assignments. Existing assignments and history are preserved. Rejoining reactivates the same membership row.
5. Deleting a status that still has tasks is restricted.
6. Every organization must keep at least one active owner. This is enforced by a deferred constraint trigger that locks the organization row so concurrent changes cannot remove the last owner.
7. Task priorities are `low`, `medium`, `high`, and `urgent`.
8. Comments are soft-deleted with `deleted_at`.
9. The application does not hard-delete users.
10. Tasks have no position column. Drag-and-drop ordering belongs to the Part 3 RFC.
11. Timezones are validated by a trigger against `pg_timezone_names`.
12. Activity history is append-only: actor, timestamp, constrained `event_type`, and a `jsonb` payload containing old/new values.

## Minor gaps resolved with the simplest option

- Organization slugs use lowercase letters, digits, and hyphens.
- User emails are unique case-insensitively.
- Labels have a six-digit hex color and are unique case-insensitively per organization.
- Status names are unique case-insensitively per project, and at most one status per project is marked default.
- `workspace_settings` is created automatically when an organization is inserted.
- Owners and admins inherit member capabilities for tasks and comments.
- Any active membership can be assigned a task, including a viewer; the explicit rule only forbids removed members.
- Owners and admins can update workspace settings; only owners can delete an organization.
- Activity payloads must be JSON objects containing both `old` and `new` keys.
- A membership row is unique per `(organization_id, user_id)` so re-adding a removed member updates the existing row.
- Activity event types are: `task_created`, `task_updated`, `task_status_changed`, `task_assignee_changed`, `task_priority_changed`, `task_due_date_changed`, `task_label_added`, `task_label_removed`, `comment_created`, `comment_updated`, `comment_deleted`.
- Activity is append-only for the application role through table grants, plus a trigger that rejects direct updates/deletes while allowing cascades from tasks and organizations.
- Owners and admins may only soft-delete other users' comments; they cannot edit comment bodies.
- `app_owner` owns tables and helper functions and is used for migrations and fixtures. `app_user` is the non-owner runtime role with `NOBYPASSRLS`.
- RLS is enabled but not forced in this task. Forcing RLS would require a separate `BYPASSRLS` helper owner.
- Plain SQL migrations are executed by a small `pg`-based runner. Kysely is deferred until data-access code exists in Task 2.
- Supertest is deferred because Task 1.1 has no HTTP layer.
- The `/web` and `/docs` npm workspaces are deferred until their respective tasks. The repository layout remains `/server`, `/web`, and `/docs`.

## Implementation notes and deviations

- Status deletion uses `ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED` instead of literal `RESTRICT`. A direct status deletion with tasks still fails at commit, but project and organization cascades can remove tasks and statuses in the same transaction.
- Tenant SELECT policies require `app.current_organization_id` after the initial membership lookup. Cross-organization reads require switching the transaction-local organization context. The bootstrap membership query itself needs only `app.current_user_id`.
- Activity remains append-only for `app_user` through grants and a trigger. The trigger permits only the internal `actor_membership_id -> NULL` action caused by hard-deleting a membership, plus cascaded deletes from task or organization removal.
- Comment authors are set to `NULL` if a membership is ever hard-deleted. The application does not hard-delete users; this only protects organization cascade cleanup.
- The active-owner constraint trigger serializes per organization with `SELECT ... FOR UPDATE` on the organization row, then checks active owners.
- `workspace_settings` is created by an `AFTER INSERT` trigger on `organizations`.
- Package versions are pinned. TypeScript is pinned to `5.9.3` because `ts-jest` 29 does not support TypeScript 7.
- Server tests use Jest and `pg` directly against the real Docker PostgreSQL test database. Supertest is not used because Task 1.1 has no HTTP layer.
