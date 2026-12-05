# Backend Decisions

The API trusts a JWT only for user identity. The token does not carry organization authority; every request verifies the caller’s active membership in `app.current_organization_id` before tenant queries run. A single request is scoped to one organization. Each request uses a Kysely controlled transaction, sets `app.current_user_id` and `app.current_organization_id` transaction-locally, and commits or rolls back through an Apollo plugin. The runtime connects as the non-owner `app_user`.

Organization creation is controlled by `app.bootstrap_organization`. The old self-service membership insert was removed because it allowed a non-member to grant itself a role in any organization.

The Task 2.1 SDL is intentionally trimmed. Raw collections such as task comments, activity, labels, project tasks, and organization memberships are not exposed. `tasks` is a connection with organization required, project optional, filters for status, assignee, priority, and due-date range, and an opaque keyset cursor on `(created_at DESC, id DESC)`. Page size defaults to 50 and is capped at 100. `taskSummary` returns totals, timezone-aware overdue counts, status counts, assignee counts, and priority counts. Summary collections are aggregate and bounded.

Nested project, status, assignee, and user lookups use per-request DataLoaders bound to the same transaction. `tasks_org_created_idx` and `tasks_org_project_created_idx` match the keyset queries with and without a project filter. Existing filter indexes remain for selective status, assignee, priority, and due-date predicates.

The tradeoff is one transaction per request, which limits query parallelism but keeps transaction-local RLS context correct. Read-time aggregation avoids counter drift; counters remain deferred until measured. Other critique findings remain deferred.
