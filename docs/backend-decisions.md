# Backend Decisions

The API trusts a JWT only for user identity. The token does not carry organization authority; every request verifies the caller’s active membership in `app.current_organization_id` before tenant queries run. A single request is scoped to one organization. Each request uses a Kysely controlled transaction, sets `app.current_user_id` and `app.current_organization_id` transaction-locally, and commits or rolls back through an Apollo plugin. The runtime connects as the non-owner `app_user`.

Organization creation is controlled by `app.bootstrap_organization`. The old self-service membership insert was removed because it allowed a non-member to grant itself a role in any organization.

The Task 2.1 SDL is intentionally trimmed. Raw collections such as task comments, activity, labels, project tasks, and organization memberships are not exposed. `tasks` is a connection with organization required, project optional, filters for status, assignee, priority, and due-date range, and an opaque keyset cursor on `(created_at DESC, id DESC)`. Page size defaults to 50 and is capped at 100. `taskSummary` returns totals, timezone-aware overdue counts, status counts, assignee counts, and priority counts. Summary collections are aggregate and bounded.

Nested project, status, assignee, and user lookups use per-request DataLoaders bound to the same transaction. `tasks_org_created_idx` and `tasks_org_project_created_idx` match the keyset queries with and without a project filter. Existing filter indexes remain for selective status, assignee, priority, and due-date predicates.

The tradeoff is one transaction per request, which limits query parallelism but keeps transaction-local RLS context correct. Read-time aggregation avoids counter drift; counters remain deferred until measured. Other critique findings remain deferred.


## Drag-and-drop extension

Task position is a contiguous integer per `(organization_id, project_id, status_id)`. The `taskColumn` query adds per-column keyset pagination on `(position, id)` while the Task 2.1 `tasks` query keeps its created-at cursor. `moveTask` reorders within a column or moves between statuses in the same project. It validates role and tenant scope, takes a transaction-scoped advisory lock keyed by organization and project, renumbers affected columns, and writes activity in the same transaction. Cross-status moves use `task_status_changed`; pure reorders use `task_reordered`. Viewers are rejected before writes, and RLS remains the final enforcement layer.


## Comments

`comments(organizationId, taskId)` returns non-deleted comments ordered by creation time, with the author resolved through the per-request membership DataLoader. `addComment(input)` returns only the created comment ID. The resolver requires an active owner/admin/member, verifies the task belongs to the current organization, trims the body, rejects empty bodies and bodies over 2,000 characters, and inserts through the existing comments RLS policy. Expected refusals use typed GraphQL errors, and stack traces are stripped from responses.
