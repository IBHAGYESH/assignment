# AGENTS.md

## Source of truth

- `assignment.md` is the working source of requirements and replaces `assignment.pdf`.
- Do not read `assignment.pdf` unless the user explicitly asks.
- If `assignment.md` appears incomplete or ambiguous, stop and tell the user before proceeding.
- Ask when ambiguous; record assumptions in `docs/assumptions.md`.

## Execution discipline

- Work strictly one task at a time, in the assignment's order as defined by `assignment.md` (mirroring the original PDF's order). Never start the next task.
- Implement only what the current task asks.
- The Part 3 problems (virtualization, optimistic updates, drag-and-drop, real-time sync, caching layers) are RFC material: do not implement them in Parts 1 or 2.
- Do not change anything outside the current task's scope.

## Layout

Use npm workspaces at the repository root with:

- `/server`
- `/web`
- `/docs`

## Stack

- TypeScript, Node.js
- Apollo Server
- PostgreSQL (Docker Compose)
- Kysely with plain SQL migrations
- React, Vite, Apollo Client, MUI, Recharts

## Tests

- Server: Jest + Supertest against a real PostgreSQL test database.
- Web: Jest + React Testing Library + MSW.

## Dependencies

- Verify package versions and compatibility before installing (Node support, peer dependencies, and framework interop).

## Verification

- Never claim something works without running it; show the command and its output.
- Never weaken or skip a test to make it pass.
