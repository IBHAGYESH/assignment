# RFC: Task Board Performance at Scale

- Status: Proposed
- Audience: Engineering and Product
- Scope: Task board performance for large projects
- Note: All performance targets and effort ranges in this document are proposed estimates, not measured results or commitments.

## Summary

Recommendation: pursue **Option A, the incremental client/API path**, first. It keeps the current stack, completes per-column pagination, adds virtualization and normalized cache updates, and introduces optimistic drag with fractional ordering under feature flags.

Option B, event-driven real-time sync with a precomputed board read model, is stronger for cross-client collaboration and very large read volume. It adds an event pipeline, read store, eventual consistency, rebuild procedures, and significant operational ownership. Revisit it if real-time becomes a hard requirement or Option A misses the agreed targets.

## Problem statement

The assessment scenario describes a platform with 500+ organizations. Projects can contain 2,000+ tasks. The current scenario behavior is:

- One GraphQL query fetches all tasks for a project.
- The client renders the entire Kanban board.
- Every filter change or status update refetches everything.
- Page load times are reported as 6-8 seconds for large projects.
- Dragging a task triggers a full refetch.

Those figures are the scenario inputs for this RFC. They are not measurements from this repository. The repository has no production dataset or measured production baseline.

The impact is reliability and cost: users cannot tell whether a move was accepted, and repeated refetches waste database, network, and browser work across hundreds of organizations.

For this RFC, **board interactive** means the first column has rendered cards and drag controls are ready. That user-perceived threshold matters more than GraphQL response time alone.

## Current Part 2 build versus the scenario

The current build has moved beyond “fetch everything,” but is not yet a high-scale implementation.

| Scenario | Current build |
|---|---|
| One query fetches all tasks | One `taskColumn` query per status, ordered by `(position, id)`, `first: 50`, per-column Load more. The older `tasks` connection is still available but unused by the board. |
| Full board rendered client-side | Only loaded cards render. No virtualization exists, so a fully loaded large column renders every card. |
| Filters/status updates refetch everything | Filters are server-side. A move refetches active columns and summary. |
| Drag triggers a full refetch | `moveTask` is transactional; the UI refetches. No optimistic movement or targeted cache update. |
| Ordering not described | Contiguous integer `tasks.position`, deferrable unique constraint, position/id index. |
| 6-8 second page loads | Not measured here. The seed is tiny and cannot validate 2,000-task behavior. |

Drag is currently disabled for viewers, active filters, partly loaded columns, or pending moves. This avoids ambiguous target positions but limits availability.

## Options

### Option A: Incremental pagination, virtualization, cache updates, and optimistic drag

Keep the current server model and improve the client path.

- Harden per-column pagination, virtualize visible cards, and normalize Apollo task/connection cache entries.
- Update affected cache entries after a move instead of refetching the whole board.
- Make drag optimistic with rollback on failure.
- Add fractional ranks and expand-contract migration so a move does not renumber every task.

Trade-offs:

- Smaller delivery and operational risk; uses the existing stack.
- No cross-client real-time sync; another user still needs a refetch.
- Fractional ranks add collision, rebalancing, and ordering tests.
- Virtualized drag needs careful item measurement, overscan, target detection, keyboard access, and partial-column handling.
- Cache and summary consistency need explicit tests.

### Option B: Event-driven real-time sync and precomputed board read model

Serve board reads from a projection instead of recomputing from normalized task tables.

- Normalized writes emit domain events through an outbox or CDC pipeline.
- Consumers maintain a per-project/status board read model with ordered task IDs and summary counters.
- Board reads come from the read model and updates are pushed via SSE, WebSocket, or subscriptions.
- Projection reads enforce tenant isolation as strictly as the write model.

Trade-offs:

- Best fit for 500+ organizations, high read volume, and real-time collaboration.
- Cheap board reads and precomputed summaries.
- Event ordering, duplicate delivery, idempotency, replay, backfill, and projection rebuild become first-class problems.
- New event transport, consumers, read store, monitoring, deployment, and on-call ownership.
- Eventual consistency changes product semantics; users may briefly see stale boards.
- Authorization checks must be repeated at the projection boundary.
- Much larger migration, testing, and incident surface.

### Comparison

| Dimension | Option A | Option B |
|---|---|---|
| Delivery size | Smaller | Much larger |
| New infrastructure | Low or none | Event pipeline, consumers, read store |
| Cross-client real-time | No | Yes |
| Drag feedback | Optimistic locally | Optimistic plus pushed refreshes |
| Read scaling | Improved by pagination and virtualization | Strong via precomputed reads |
| Consistency model | Client cache plus authoritative mutation | Eventual consistency plus projection |
| Rollback | Feature flags and current refetch path | Consumer/read-model rollback and rebuild |
| Operational risk | Moderate | High |

## Recommendation and phases

Recommend **Option A now**. Treat Option B as a later architectural step when cross-client real-time updates are required or when Option A cannot meet the agreed targets.

Proposed phases:

1. **Baseline harness: estimate 1-2 engineering days.**
   Build a synthetic 500-organization dataset and a 2,000-task project. Add server timing, query counts, payload sizes, and browser performance measurement. Record a baseline before changing behavior.

2. **Virtualization and normalized cache: estimate 4-6 engineering days.**
   Virtualize task cards per column, normalize Apollo task/connection cache entries, and reduce refetch scope. Feature-flag virtualization and cache behavior.

3. **Fractional ordering and optimistic drag: estimate 5-8 engineering days.**
   Add nullable rank fields, backfill and dual-write, switch reads, and make drag optimistic. Reconcile with the authoritative mutation response, roll back local position on failure, and keep activity writes server-side and transactional.

4. **Rollout and cleanup: estimate 3-5 engineering days.**
   Roll out to internal organizations, allowlisted projects, and then wider cohorts. Remove compatibility fields only after the migration window. Revisit Option B if real-time cross-client updates become mandatory or Option A misses targets.

These are rough estimates, not commitments.

## Performance targets and measurement

Proposed targets, to be confirmed against a fixed reference environment:

- p95 board interactive ≤ 2 seconds for a 2,000-task project.
- p95 `taskColumn` server query ≤ 250 ms for a 50-row page.
- p95 `moveTask` round trip ≤ 300 ms.
- Optimistic drag visual feedback ≤ 100 ms.
- No full-board refetch after a move; 55+ FPS during drag.
- Error and move-failure rates remain at or below baseline thresholds.

Measurement method:

- Synthetic dataset: 500 organizations, one 2,000-task project with representative distributions.
- Fixed hardware, browser, network, and warm/cold cache definitions.
- Server timings, query counts, payload bytes, and `EXPLAIN (ANALYZE, BUFFERS)`.
- Chrome performance traces, React Profiler, Apollo network logs, Long Tasks, INP, memory, and a repeatable drag trace.
- Run multiple iterations; report p50/p95/p99 against the same baseline.

No performance result should be claimed until it is measured.

## Rollout and rollback

Use per-organization and per-project flags: `board.virtualization`, `board.optimisticMove`, `board.fractionalRanks`, and a server/API rank compatibility mode.

Rollout: internal organizations, small allowlisted projects, 5%, 25%, then 100%. Percentages are a plan, not measured data. Keep the integer-position/refetch path during the compatibility window. Expand first: nullable ranks, backfill, dual-write, validate, switch reads, then contract.

Rollback criteria, provisionally calibrated after baseline:

- Any tenant isolation or authorization regression: immediate rollback.
- Task loss, duplicate position, order divergence, or persistent client/server inconsistency: disable optimistic and rank flags.
- p95 board interactive or move mutation materially above target or baseline.
- Move error rate above the agreed threshold, or cache/summary divergence detected.

Rollback by disabling flags per tenant/project, invalidating affected Apollo state, and falling back to the current path. Database fixes use forward migrations.

## Risks and mitigations

- **Fractional ranks:** collisions, long keys, rebalancing, and ordering tests.
- **Concurrent moves:** keep the advisory lock, return the authoritative rank, and test interleaving.
- **Optimistic rollback:** revert local order and preserve the current error/retry path.
- **Virtualized drag:** overscan, stable measurement, keyboard access, and no dropping into ambiguous targets.
- **Cache/summary divergence:** explicit cache policies, consistency tests, and a refetch fallback.
- **Activity and tenant safety:** keep activity in the move transaction and never bypass RLS in caches.
- **Migration risk:** expand/contract, nullable fields, backfill validation, and flag rollback.
- **Option B:** event ordering, duplicate delivery, projection rebuild, eventual consistency, and on-call ownership.

## Assumptions and open questions

- The PDF’s 500+ organizations, 2,000+ tasks, and 6-8 second loads are inputs, not this repository’s measured baseline.
- Cross-client real-time sync is not currently a stated requirement; if it becomes one, Option B may be justified sooner.
- Reference device, browser, network, and acceptable p95 thresholds need product and engineering agreement.
- The finite seed cannot validate 2,000-task behavior; drag rules and project-wide unfiltered summary semantics remain unchanged unless product decides otherwise.
