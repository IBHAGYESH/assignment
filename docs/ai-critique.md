# AI Critique: Task Board Schema and Documentation

## Scope and method

This is the AI critique output only. It reviews the SQL migrations in `server/db/migrations/001_schema.sql` through `009_task_board_indexes.sql`, the GraphQL SDL in `server/src/graphql/schema.graphql`, and the technical documentation in `docs/data-model.md`.

No GraphQL resolvers exist yet. Findings about N+1 behavior are therefore design risks, not verified runtime defects. Index findings are based on static comparison of query shapes and index column order; no latency or throughput measurements are claimed.

## Severity and confidence

- **Critical** — tenant breach or data loss.
- **High** — authorization bypass, major scaling failure, or destructive audit loss.
- **Medium** — incorrect reporting, workflow corruption, or significant operational risk.
- **Low** — optimization or maintainability risk.
- **Confidence High** — proven by SQL, schema, or documentation inspection.
- **Confidence Medium** — probable and workload-dependent.
- **Confidence Low** — hypothesis requiring measurement.

## Verified defects

### V1. Self-service membership insert allows joining any organization

**Evidence:** `server/db/migrations/007_rls_policies.sql:52-63`; owner-role guard at `server/db/migrations/006_rls_helpers.sql:135-177`.

**Failure scenario:** The first branch of `memberships_insert` allows a row when `user_id = app.current_user_id()` and `organization_id = app.current_organization_id()`. It does not require an existing membership or admin role. An authenticated `app_user` can set `app.current_organization_id` to a victim organization and insert itself as `admin`, `member`, or `viewer`. The owner-role guard only restricts rows where the new or old role is `owner`, so it does not block non-owner roles. The new membership makes `app.is_org_member` and `app.is_org_admin` return true, exposing that organization’s projects, tasks, comments, and activity.

**Severity:** Critical. **Confidence:** High.

**Suggested fix:** Remove self-insert for existing organizations. If organization bootstrap must stay in the same transaction, require `role = 'owner'` and no active memberships, or move organization plus owner-membership creation into a `SECURITY DEFINER` bootstrap function. Add a regression test that a non-member cannot insert itself into an existing organization.

### V2. GraphQL collections are unbounded and unpaginated

**Evidence:** `server/src/graphql/schema.graphql:47-48`, `64`, `85-86`, `121-123`.

**Failure scenario:** `Organization.memberships`, `Organization.projects`, `User.memberships`, `Project.statuses`, `Project.tasks`, `Task.labels`, `Task.comments`, and `Task.activity` are all non-null lists with no arguments. A client can request every task, comment, and activity row for a large project or task. At 100x volume this produces unbounded payloads, memory pressure, and long database scans.

**Severity:** High. **Confidence:** High.

**Suggested fix:** Introduce connection types with cursor and limit arguments, enforce a maximum page size, and make nested collections opt-in through explicit fields. The Task 2.1 cursor design should be reflected in the SDL before resolvers are implemented.

### V3. The board cursor index does not match the documented multi-status query

**Evidence:** `server/db/migrations/004_tasks_task_labels.sql:36-37`; documented query at `docs/data-model.md:86-100`, especially `93` and `98-99`.

**Failure scenario:** The documented board query filters with `t.status_id = ANY($2::uuid[])` and orders by `(t.created_at, t.id)`. The existing index is `(organization_id, project_id, status_id, created_at, id)`. Because `status_id` precedes `created_at`, the index cannot provide a single global `created_at, id` order across multiple statuses. The planner must sort, and cursor pagination may scan more rows than expected.

**Severity:** High at 100x volume. **Confidence:** High.

**Suggested fix:** Add `tasks_project_created_idx (organization_id, project_id, created_at, id)` for the multi-status cursor path, or use per-status cursors and merge results. Validate the chosen plan with `EXPLAIN (ANALYZE, BUFFERS)` on representative data.

### V4. Status category changes retroactively alter overdue and completion semantics

**Evidence:** `server/db/migrations/003_projects_statuses_labels.sql:15-33`; admin update policy at `server/db/migrations/007_rls_policies.sql:144-153`; overdue logic at `docs/data-model.md:81-82`.

**Failure scenario:** Overdue counts exclude tasks whose status category is `completed` or `cancelled`. An admin can update a status category at any time. Recategorizing an active status as completed silently removes its historical tasks from overdue counts. Renaming a status changes reporting labels. There is no `completed_at` timestamp or status-transition history, so reopening a completed task loses the completion time.

**Severity:** Medium. **Confidence:** High.

**Suggested fix:** Make `task_statuses.category` immutable once tasks reference the status, or version status definitions. Add `completed_at` and a transition history if completion timing matters. Enforce transition rules in the service layer or a dedicated trigger.

### V5. “Append-only” activity is destroyed by task and organization cascades

**Evidence:** `server/db/migrations/005_comments_activity.sql:11-14` and `56-59`; cascade allowance at `server/db/migrations/006_rls_helpers.sql:306-318`; claim at `docs/data-model.md:9`.

**Failure scenario:** The activity trigger blocks direct application updates and deletes, but it permits deletes when the parent task no longer exists. `activity_events_task_fk` uses `ON DELETE CASCADE`, so deleting a task or organization erases its activity history. Task deletion also hard-deletes comments even though comments are described as soft-deleted. The model is append-only at row level, not retention-level.

**Severity:** Medium to High. **Confidence:** High.

**Suggested fix:** Soft-delete tasks instead of hard-deleting them, archive activity before deletion, or change the task foreign key to `RESTRICT` with an explicit archival path. Define whether audit retention survives organization deletion.

### V6. Activity payloads can contain incorrect old/new values

**Evidence:** `server/db/migrations/005_comments_activity.sql:51-55`.

**Failure scenario:** The constraint only requires `payload` to be an object containing `old` and `new` keys. A resolver or service can write an event whose payload does not match the actual task change. The activity history then looks structurally valid but is factually wrong.

**Severity:** Medium. **Confidence:** High.

**Suggested fix:** Centralize activity writes in a typed service or database trigger that derives the diff from the actual update. Add tests asserting that each event type carries the expected old/new shape.

### V7. Projects can have zero statuses and zero default statuses

**Evidence:** `server/db/migrations/003_projects_statuses_labels.sql:15-40`.

**Failure scenario:** `task_statuses` enforces unique names and at most one default per project, but it does not require any status to exist. A project can be created without statuses, making task creation impossible. A project can also have statuses but no default, forcing every caller to choose one explicitly.

**Severity:** Medium. **Confidence:** High.

**Suggested fix:** Create default statuses in the project-creation transaction or an `AFTER INSERT` trigger. Add a deferred constraint trigger requiring at least one status and exactly one default per project.

### V8. `app_owner` bypasses RLS and privileged helpers widen the boundary

**Evidence:** `server/db/migrations/007_rls_policies.sql:1-11`; helper definitions at `server/db/migrations/006_rls_helpers.sql:19-94`; documented limitation at `docs/data-model.md:191`.

**Failure scenario:** RLS is enabled but not forced, so `app_owner` bypasses it. Accidental runtime use of `app_owner`, credential compromise, or a bug in a `SECURITY DEFINER` helper bypasses tenant isolation. The helpers are intentionally privileged to avoid recursive RLS, but they are now part of the security boundary.

**Severity:** High. **Confidence:** High.

**Suggested fix:** Use `FORCE ROW LEVEL SECURITY` and move helper ownership to a separate `BYPASSRLS` role. Keep `app_user` non-owner, restrict `app_owner` credentials to migrations, and audit every `SECURITY DEFINER` function for fixed `search_path` and minimal return values.

### V9. Membership and role changes have no organization-level audit trail

**Evidence:** `server/db/migrations/005_comments_activity.sql:31` and `36-49`; membership table at `server/db/migrations/002_tenancy_core.sql:25-36`.

**Failure scenario:** `activity_events.task_id` is not null and the event-type list is task/comment-focused. There is no durable record of who promoted, demoted, removed, or reactivated a member. After a role change, the system cannot answer who changed it and when.

**Severity:** Medium. **Confidence:** High.

**Suggested fix:** Add an organization-level audit table or allow `activity_events.task_id` to be nullable with membership event types. Record actor, target membership, old role, and new role.

### V10. Timezone changes retroactively reclassify overdue tasks

**Evidence:** `server/db/migrations/002_tenancy_core.sql:43-48`; overdue query at `docs/data-model.md:81`.

**Failure scenario:** Overdue is computed from the current workspace timezone. Changing the timezone changes which historical tasks are considered overdue. Reports run before and after the change can disagree for the same task.

**Severity:** Low to Medium. **Confidence:** High.

**Suggested fix:** Document that overdue is evaluated at query time. If historical reporting matters, snapshot the effective timezone per report or version workspace settings changes.

## N+1 design risks

Resolvers do not exist yet. These are design risks, not verified defects.

### N1. Nested collections invite per-parent queries

**Evidence:** `server/src/graphql/schema.graphql:47-48`, `64`, `85-86`, `121-123`.

**Failure scenario:** A query such as `organization → projects → tasks → comments/activity/labels` can become `1 + N + N*M` queries if each field resolver queries independently.

**Severity:** High. **Confidence:** High as a design risk.

**Suggested fix:** Use DataLoader keyed by parent IDs and organization, or resolve nested collections through bounded joins. Apply the same batching to `Project.statuses`, `Task.labels`, `Task.comments`, and `Task.activity`.

### N2. Membership, status, and author lookups per row

**Evidence:** `server/src/graphql/schema.graphql:114`, `117`, `135`, `146`; membership back-references at `69-70`.

**Failure scenario:** Resolving `Task.assignee`, `Task.status`, `Comment.author`, `ActivityEvent.actor`, `Membership.user`, or `Membership.organization` per parent can add one query per row.

**Severity:** High. **Confidence:** Medium as a design risk.

**Suggested fix:** Batch by membership or status ID, or include these joins in the parent query. Avoid resolving fields that the client did not request.

### N3. Back-reference task lookups

**Evidence:** `server/src/graphql/schema.graphql:134`, `145`.

**Failure scenario:** Traversing `Comment.task` or `ActivityEvent.task` for many rows can issue one task query per comment or event.

**Severity:** Medium. **Confidence:** Medium as a design risk.

**Suggested fix:** Batch task lookups by organization and task ID. Resolve the field only when requested.

### N4. One-to-one settings lookups per organization

**Evidence:** `server/src/graphql/schema.graphql:44`.

**Failure scenario:** Listing organizations and resolving `settings` for each one can issue one query per organization.

**Severity:** Low. **Confidence:** High as a design risk.

**Suggested fix:** Join `workspace_settings` in the organization query or cache settings by organization ID.

## Hypotheses and unmeasured risks

### H1. RLS helpers may execute per row

**Evidence:** `server/db/migrations/007_rls_policies.sql` throughout; `server/db/migrations/006_rls_helpers.sql:19-37`, `74-94`.

**Failure scenario:** `app.is_org_member(organization_id)` and `app.shares_org_with_user(id)` take row-dependent arguments. On large scans, membership checks may run for each row rather than once per request. This is a hypothesis until measured.

**Severity:** Medium. **Confidence:** Medium.

**Suggested fix:** Cache the verified membership and role in transaction-local settings and compare scalars where possible. Confirm with `EXPLAIN (ANALYZE, BUFFERS)`.

### H2. Summary queries aggregate at read time with no counters

**Evidence:** `docs/data-model.md:103-135`; no counter tables in migrations `001`-`009`.

**Failure scenario:** Status counts, assignee counts, and overdue counts aggregate project tasks on every board load. At 100x this may become expensive, especially with filters and RLS predicates.

**Severity:** Medium. **Confidence:** Medium.

**Suggested fix:** Introduce transactional counters or a materialized read model only after measurement. Define backfill and drift-repair procedures before adding denormalized counters.

### H3. Activity and comments grow without partitioning or retention

**Evidence:** `server/db/migrations/005_comments_activity.sql:1-72`.

**Failure scenario:** Append-only activity and soft-deleted comments accumulate indefinitely. Storage, backup size, and index maintenance grow with history.

**Severity:** Medium. **Confidence:** Medium.

**Suggested fix:** Partition by `created_at`, archive old activity, and define comment-retention rules.

### H4. The owner invariant serializes membership writes per organization

**Evidence:** `server/db/migrations/006_rls_helpers.sql:96-132`.

**Failure scenario:** Every membership insert, update, and delete locks the organization row in the deferred trigger. Concurrent membership changes in the same organization serialize.

**Severity:** Low. **Confidence:** High.

**Suggested fix:** Accept for low per-organization write rates. Monitor lock waits; batch or shard only if measured contention appears.

### H5. Comment timelines lack a partial live-comment index

**Evidence:** `server/db/migrations/005_comments_activity.sql:22-23`; query filter at `docs/data-model.md:137`.

**Failure scenario:** The comment timeline index includes soft-deleted rows. Queries filtering `deleted_at IS NULL` must inspect tombstones.

**Severity:** Low. **Confidence:** Medium.

**Suggested fix:** Consider `(organization_id, task_id, created_at, id) WHERE deleted_at IS NULL` if deleted comments are a meaningful fraction of the table.

### H6. Project-level priority distribution has no dedicated index

**Evidence:** `server/db/migrations/004_tasks_task_labels.sql:46`; index table at `docs/data-model.md:170`.

**Failure scenario:** Project-scoped priority filters or distributions may use the organization-level priority index or scan the project prefix of another index.

**Severity:** Low. **Confidence:** Medium.

**Suggested fix:** Measure first. Add `(organization_id, project_id, priority)` only if plans show a need.

### H7. Bootstrap lookup has no partial active-membership index

**Evidence:** `server/db/migrations/002_tenancy_core.sql:38`; policy at `server/db/migrations/007_rls_policies.sql:42-50`.

**Failure scenario:** The initial lookup filters `removed_at IS NULL` after using `memberships_user_id_idx`. If removed memberships are common, the index still includes them.

**Severity:** Low. **Confidence:** Medium.

**Suggested fix:** Add a partial index on `(user_id) WHERE removed_at IS NULL` if the ratio justifies it.

### H8. The documented overdue query may call `current_membership_id` per row

**Evidence:** `docs/data-model.md:79`; helper at `server/db/migrations/006_rls_helpers.sql:59-72`.

**Failure scenario:** `app.current_membership_id(t.organization_id)` appears to depend on the task row even though the organization is constant for the query. The planner may not fold it into a single call.

**Severity:** Low. **Confidence:** Medium.

**Suggested fix:** Compute the membership ID once in a CTE or scalar and compare it to `assignee_membership_id`.

### H9. Denormalizing status category could reduce joins but adds drift risk

**Evidence:** `docs/data-model.md:72-82`; `server/db/migrations/004_tasks_task_labels.sql`.

**Failure scenario:** Overdue and summary queries join `task_statuses` for category filtering. Copying `status_category` onto tasks could remove that join, but the copy can drift if status changes are not handled transactionally.

**Severity:** Low. **Confidence:** Medium.

**Suggested fix:** Evaluate after measurement. If used, maintain the column with a trigger and define a backfill and repair path.

## Deliberate tradeoffs and non-findings

- No denormalized counters exist today, so there is no counter drift. The cost is read-time aggregation, covered by H2.
- Redundant `organization_id` columns and composite foreign keys intentionally trade storage and write cost for tenant integrity.
- The deferred status foreign key intentionally allows project and organization cascades while still blocking direct status deletion when tasks reference it.
- Soft-deleted memberships intentionally preserve historical assignments, comments, and activity.
- `app_owner` bypass is documented; V8 treats it as a security boundary risk rather than a hidden defect.
- `SECURITY DEFINER` helpers are necessary to avoid recursive RLS and use fixed `search_path`; the remaining risk is privileged-code scope.

## Coverage of the five required areas

- **N+1 query risks:** N1-N4.
- **Data consistency challenges:** V4-V7, V9-V10, H2, H9.
- **Scalability at 100x:** V2-V3, H1-H4, H6-H9.
- **Security concerns:** V1, V8, H1.
- **Missing indexes and denormalization:** V3, H5-H9.

This document stops at the AI critique. The author’s 500-750 word assessment is intentionally not included.
