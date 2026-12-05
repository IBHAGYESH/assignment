# My Assessment of the AI Critique

## Overall view

The critique is useful because it separates defects from design risks and unmeasured hypotheses. I don't accept its severity or proposed fix in every case. My priority order is tenant isolation, then the API contract, then query performance.

## Where I agree

**V1 (self-service membership insert)** is the most serious finding. If the policy behaves as described, an authenticated user who knows an organization ID can grant themselves admin access. Every other tenant control then trusts that membership. A regression test should reproduce it before the fix.

**V2 (unbounded collections)** matters because the schema lets one request ask for an entire project's history. DataLoader reduces query count but does not limit result size.

**V3 (cursor index mismatch)** is sound reasoning: an index leading with status cannot directly provide one creation-time order across several statuses. The Task 2.1 queries should determine the final indexes, including the case without a project filter.

**N1–N2** are credible design risks that request-scoped DataLoaders should address.

## Where I disagree or would qualify

**V4:** Making a status category immutable is restrictive. Recategorization can be a legitimate correction. I would first define reporting semantics and record such changes.

**V5:** Cascading deletion does undermine audit retention, but the right fix depends on retention and erasure requirements. I would avoid exposing task deletion until that policy is defined.

**V8:** An owner role bypassing RLS is expected for migrations here. The immediate control is ensuring the application connects only as the restricted role. Forcing RLS is further hardening.

**V10:** Evaluating "overdue" in the current workspace timezone is a product choice, not a defect, provided it is documented.

**H2 and H9:** I would not add counters or copy status categories onto tasks without measurements. Both introduce drift.

## What the critique missed or underplayed

- **RLS and connection pooling:** Tenant context must be transaction-local, and every resolver and loader query must use that transaction. A query outside it may fail closed. Session-level settings could leak context between requests. Holding one transaction per request also limits query parallelism.
- **Trust in session settings:** If RLS trusts a user ID set by the application, SQL injection or arbitrary SQL as the application role could impersonate another user. RLS does not remove the need for parameterized queries.
- **Removed assignees:** We intentionally preserve assignments after removal. The API and summaries must show these clearly so that work does not appear to be owned by an active member.
- **Concurrent updates:** The critique covers status semantics but not two users overwriting each other's task changes. Future mutations should use a version check or row lock and write activity in the same transaction.
- **Request cost:** Pagination alone is insufficient. Nested GraphQL queries also need depth or complexity limits.

## What I would fix first

1. **V1:** Close the membership escalation and add a negative test, while keeping organization bootstrap controlled. This is a direct tenant breach.
2. **V2:** Bound collections and use cursor connections where needed before resolvers establish the API contract. Changing it after clients depend on it is harder.
3. **V3:** Align indexes with the actual pagination queries and confirm using `EXPLAIN (ANALYZE, BUFFERS)` on representative data.

Audit retention, status history and concurrency control come next, as the related write features are introduced. Partitioning, counters and read models should wait for evidence.
