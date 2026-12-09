# Multi-Tenant Task Board

A full-stack task board for a multi-tenant project management platform. The repository implements Parts 1 and 2 of the take-home assessment, plus a basic drag-and-drop scope extension: the data model, backend GraphQL API, and React Kanban board. The Part 3 RFC is not implemented.

## What it does

- PostgreSQL schema for organizations, memberships, projects, custom statuses, labels, tasks, comments, and activity.
- Row-Level Security with composite tenant foreign keys and a non-owner application role.
- JWT-authenticated GraphQL API with server-side task filtering, cursor pagination, summaries, and per-request DataLoaders.
- Kanban board grouped by project status with basic drag-and-drop for owners, admins, and members.
- Status, assignee, priority, and due-date filters.
- Per-column position keyset pagination with Load more.
- Total, overdue, status, assignee, and priority aggregates.
- Recharts priority-distribution chart.
- Loading, error-with-retry, empty-project, filtered-empty, drag-pending, and move-error states.
- Transactional reorder/status moves with activity history.
- Per-task comment list and comment composer with role-aware posting.
- Seed data and development-only JWT generators for every seeded role.

## Current implementation status

Basic drag-and-drop is implemented as a scope extension after Task 2.2. It is an interpretation of the Part 3 scenario, not an explicit Part 2 requirement.

The board supports reordering within a column and moving tasks between statuses in the same project. Owners, admins, and members can move tasks; viewers are read-only. Moves are transactional, serialize per project with a database lock, and write activity history.

Drag is intentionally disabled when:

- The token belongs to a viewer.
- Any filter is active.
- The source or target column still has unloaded tasks.
- Another move is pending.

Comments are available from each task card. Any active member can read comments. Owners, admins, and members can add comments; viewers cannot. Comment bodies are trimmed, must be non-empty, and are limited to 2,000 characters.

There are no optimistic updates, virtualization, targeted cache updates, fractional ordering, real-time sync, new caching layers, or task/status/project/member CRUD. Those remain RFC material.

## Repository layout

```text
/
  server/     Apollo Server, Kysely, PostgreSQL migrations, Jest tests
  web/        Vite, React, Apollo Client, MUI, Recharts, Jest/RTL/MSW tests
  docs/       Design, critique, assumptions, and decision documents
  docker-compose.yml
  server/.env.example
  web/.env.example
```

## Prerequisites

- Node.js 22.18 or newer
- npm 10 or newer
- Docker Desktop or Docker Engine with Docker Compose
- Git

The application does not require a host PostgreSQL installation. PostgreSQL runs in Docker.

## Local setup

### 1. Install dependencies

From the repository root:

```bash
npm install
```

### 2. Create environment files

```bash
cp server/.env.example server/.env
cp web/.env.example web/.env
```

Edit `server/.env` and set a development `JWT_SECRET`:

```dotenv
DATABASE_URL=postgres://app_owner:app_owner_dev@localhost:5432/app
APP_DATABASE_URL=postgres://app_user:app_user_dev@localhost:5432/app
JWT_SECRET=replace-with-a-development-secret
PORT=4000
```

`DATABASE_URL` is the migration/seed owner connection. `APP_DATABASE_URL` is the non-owner runtime connection.

### 3. Start PostgreSQL and initialize data

```bash
npm run db:up
npm run db:migrate
npm run db:seed
```

The seed is idempotent. It creates the finite dataset documented in [Seeded data](#seeded-data): two organizations, six users, three projects, ten statuses, seven tasks, and two labels. Comments and activity history are empty after seeding.

### 4. Generate a development token

The command generates a member token, writes it to `web/.env`, and prints it:

```bash
npm run dev:token
```

To generate a token for another seeded user, pass `--email`:

```bash
npm run dev:token -- --email owner@example.com
```

`web/.env` must contain Vite variables, not the server database variables:

```dotenv
VITE_GRAPHQL_URL=http://localhost:4000/
VITE_GRAPHQL_TOKEN=<token-from-dev-token>
VITE_ORGANIZATION_ID=00000000-0000-4000-8000-000000000001
VITE_PROJECT_ID=00000000-0000-4000-8000-000000000301
VITE_PROJECT_NAME=Website Launch
```

Tokens expire after one hour. Rerun `npm run dev:token` and restart Vite after changing the token.

### 5. Start the API

In one terminal:

```bash
npm run dev
```

The GraphQL endpoint is available at `http://localhost:4000/`.

### 6. Start the web app

In a second terminal:

```bash
npm run web:dev
```

Open `http://localhost:5173/`.

## Seeded data

These are the exact entities created by `npm run db:seed`. Due dates are relative to the day the seed runs.

### Organizations and users

| Organization | Organization ID | Email | Role | Active |
|---|---|---|---|---|
| Acme | `00000000-0000-4000-8000-000000000001` | `owner@example.com` | owner | yes |
| Acme | `00000000-0000-4000-8000-000000000001` | `admin@example.com` | admin | yes |
| Acme | `00000000-0000-4000-8000-000000000001` | `member@example.com` | member | yes |
| Acme | `00000000-0000-4000-8000-000000000001` | `viewer@example.com` | viewer | yes |
| Acme | `00000000-0000-4000-8000-000000000001` | `former@example.com` | member | removed |
| Globex | `00000000-0000-4000-8000-000000000002` | `globex-owner@example.com` | owner | yes |

Workspace timezone for both organizations is `UTC`.

### Projects and statuses

| Organization | Project | Project ID |
|---|---|---|
| Acme | Website Launch | `00000000-0000-4000-8000-000000000301` |
| Acme | Mobile App | `00000000-0000-4000-8000-000000000302` |
| Globex | Globex Rollout | `00000000-0000-4000-8000-000000000303` |

| Project | Status | Category | Position | Default |
|---|---|---|---|---|
| Website Launch | Todo | `backlog` | 0 | yes |
| Website Launch | In Progress | `active` | 1 | no |
| Website Launch | Done | `completed` | 2 | no |
| Website Launch | Cancelled | `cancelled` | 3 | no |
| Mobile App | Backlog | `backlog` | 0 | yes |
| Mobile App | Doing | `active` | 1 | no |
| Mobile App | Done | `completed` | 2 | no |
| Globex Rollout | Backlog | `backlog` | 0 | yes |
| Globex Rollout | Active | `active` | 1 | no |
| Globex Rollout | Done | `completed` | 2 | no |

### Tasks

| Project | Task | Task ID | Status | Priority | Position | Assignee | Due date | Created |
|---|---|---|---|---|---|---|---|---|
| Website Launch | Ship onboarding flow | `00000000-0000-4000-8000-000000000601` | In Progress | high | 0 | `owner@example.com` | today − 2 days | now − 10 days |
| Website Launch | Fix login regression | `00000000-0000-4000-8000-000000000602` | Todo | urgent | 1 | `member@example.com` | today + 1 day | now − 9 days |
| Website Launch | Write launch notes | `00000000-0000-4000-8000-000000000603` | Done | medium | 0 | `former@example.com` (removed) | today − 5 days | now − 8 days |
| Website Launch | Plan Q3 roadmap | `00000000-0000-4000-8000-000000000604` | Todo | low | 0 | unassigned | today + 10 days | now − 7 days |
| Mobile App | Prototype mobile navigation | `00000000-0000-4000-8000-000000000605` | Doing | medium | 0 | `admin@example.com` | today − 3 days | now − 6 days |
| Mobile App | Triage mobile bugs | `00000000-0000-4000-8000-000000000606` | Backlog | urgent | 0 | `member@example.com` | today | now − 5 days |
| Globex Rollout | Globex rollout | `00000000-0000-4000-8000-000000000611` | Active | high | 0 | `globex-owner@example.com` | today + 3 days | now − 4 days |

### Labels

| Label | Color | Task |
|---|---|---|
| frontend | `#16A34A` | Ship onboarding flow |
| backend | `#2563EB` | Fix login regression |

### Not seeded

`comments` and `activity_events` are empty after seeding. Task positions are seeded explicitly for every task. Activity rows are created only when a task is moved.

## Testing different seeded users

Generate a token for a specific user with:

```bash
npm run dev:token -- --email owner@example.com
npm run dev:token -- --email admin@example.com
npm run dev:token -- --email member@example.com
npm run dev:token -- --email viewer@example.com
npm run dev:token -- --email globex-owner@example.com
npm run dev:token -- --email former@example.com
```

To print tokens for every seeded user at once:

```bash
npm run dev:tokens
```

`npm run dev:token` writes the selected token to `web/.env` and prints it. Restart `npm run web:dev` after changing the token.

Current role behavior:

- `owner@example.com`, `admin@example.com`, and `member@example.com` can drag tasks.
- `viewer@example.com` can read the board but cannot drag tasks.
- `former@example.com` has a removed membership, so the API rejects organization access.
- `globex-owner@example.com` is not a member of Acme, so the default Acme environment produces a forbidden response. To view Globex, set:

```dotenv
VITE_ORGANIZATION_ID=00000000-0000-4000-8000-000000000002
VITE_PROJECT_ID=00000000-0000-4000-8000-000000000303
VITE_PROJECT_NAME=Globex Rollout
```

Then restart Vite.

## Finite-data behavior

The default web environment points at Acme / Website Launch. The current UI loads tasks with `first: 50`, and the seed has fewer than 50 tasks per project, so there is no active Load more behavior.

| Scope | Total | Overdue | Status counts | Priority counts |
|---|---|---|---|---|
| Website Launch (default) | 4 | 1 | Todo 2, In Progress 1, Done 1, Cancelled 0 | low 1, medium 1, high 1, urgent 1 |
| Mobile App | 2 | 1 | Backlog 1, Doing 1, Done 0 | low 0, medium 1, high 0, urgent 1 |
| Globex Rollout | 1 | 0 | Backlog 0, Active 1, Done 0 | low 0, medium 0, high 1, urgent 0 |

Each column loads tasks by `position ASC, id ASC` with `first: 50` and its own Load more button. For Website Launch, the default rendering is:

- Todo: Plan Q3 roadmap (position 0), then Fix login regression (position 1)
- In Progress: Ship onboarding flow (position 0)
- Done: Write launch notes (position 0)
- Cancelled: empty

Statistics and column totals are project-wide and do not follow filters. Filters affect which cards are returned. Drag is disabled while any filter is active.

After a successful move, the board columns and summary refetch. There are no optimistic card movements.

## Environment variables

### `server/.env`

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection used by migrations and seed. Uses `app_owner`. |
| `APP_DATABASE_URL` | PostgreSQL connection used by the API. Uses non-owner `app_user`. |
| `JWT_SECRET` | HS256 secret for API and development tokens. |
| `PORT` | API port. Defaults to `4000`. |

### `web/.env`

| Variable | Purpose |
|---|---|
| `VITE_GRAPHQL_URL` | GraphQL endpoint. Defaults to `http://localhost:4000/`. |
| `VITE_GRAPHQL_TOKEN` | Development JWT sent as `Authorization: Bearer ...`. |
| `VITE_ORGANIZATION_ID` | Selected organization ID. |
| `VITE_PROJECT_ID` | Selected project ID. |
| `VITE_PROJECT_NAME` | Project name shown in the board header. |

## Root package scripts

| Script | Command | Description |
|---|---|---|
| `npm run db:up` | `docker compose up -d postgres` | Start PostgreSQL in Docker. |
| `npm run db:down` | `docker compose down` | Stop PostgreSQL. The Docker volume is retained. |
| `npm run db:migrate` | server `db:migrate` | Apply migrations to the development database. |
| `npm run db:migrate:test` | server `db:migrate:test` | Apply migrations to the test database. |
| `npm run db:seed` | server `db:seed` | Seed idempotent development data. |
| `npm run dev` | server `dev` | Start the API in watch mode. Long-running. |
| `npm run web:dev` | web `dev` | Start the Vite development server. Long-running. |
| `npm run dev:token` | server `dev:token --write-web-env` | Generate a development JWT, write it to `web/.env`, and print it. Defaults to `member@example.com`; accepts `--email` or `--user-id`. |
| `npm run dev:tokens` | server `dev:token --all` | Print labeled tokens for every seeded role without changing `web/.env`. |
| `npm run test` | server test, then web test | Run all server and web tests. |
| `npm run typecheck` | server typecheck, then web typecheck | Type-check both workspaces. |
| `npm run codegen` | web `codegen` | Regenerate GraphQL types and typed document nodes. |
| `npm run build` | web `build` | Type-check and build the web app. |

Run a single workspace directly with `npm test --workspace web`, `npm run typecheck --workspace web`, or `npm run build --workspace web`.

## Server package scripts

Run these from the root with `npm run <script> --workspace server`, or from `server/`.

| Script | Description |
|---|---|
| `dev` | Start Apollo Server with `tsx watch`. Long-running. |
| `start` | Start Apollo Server once. Long-running. |
| `db:migrate` | Apply plain SQL migrations to the development database. |
| `db:migrate:test` | Apply plain SQL migrations to the test database. |
| `db:seed` | Seed development organizations, users, projects, statuses, and tasks. |
| `dev:token` | Generate a development JWT. Defaults to `member@example.com`; supports `--email`, `--user-id`, `--write-web-env`, and `--all`. |
| `dev:tokens` | Print labeled tokens for every seeded user and role. |
| `test` | Run Jest + Supertest tests against the real test PostgreSQL database. |
| `typecheck` | Run `tsc --noEmit`. |

## Web package scripts

Run these from the root with `npm run <script> --workspace web`, or from `web/`.

| Script | Description |
|---|---|
| `dev` | Start Vite. Long-running. |
| `build` | Type-check and build the production bundle. |
| `preview` | Serve the built bundle. Requires `build` first. Long-running. |
| `test` | Run Jest + React Testing Library + MSW tests. |
| `test:watch` | Run Jest in watch mode. Long-running. |
| `typecheck` | Type-check the app and test configuration. |
| `codegen` | Generate `src/generated/graphql.ts` from the server schema and documents. |

## Testing

```bash
npm run typecheck
npm test
npm run build
```

Current verified results:

- Server: 20 Jest suites, 120 tests passed.
- Web: 4 Jest suites, 27 tests passed.
- Typecheck: server and web passed.
- Build: Vite production build passed.
- Codegen: generated GraphQL types successfully.
- Database scripts: start, stop, migrate, test migration, and seed passed.
- Development services: API `dev`/`start`, Vite `web:dev`, `preview`, and `test:watch` were started and stopped successfully.

All scripts in the root, server, and web `package.json` files have been smoke-tested. `dev`, `start`, `web:dev`, `preview`, and `test:watch` are intentionally long-running; they were verified to start and serve correctly.

## Troubleshooting

### `Unable to load the task board: Authentication required`

The frontend has no valid JWT, or the token was signed with a different `JWT_SECRET`.

1. Ensure `server/.env` contains the same `JWT_SECRET` used by the running API.
2. Run `npm run dev:token`.
3. Restart `npm run web:dev` so Vite reloads `web/.env`.

Do not put `DATABASE_URL`, `APP_DATABASE_URL`, `JWT_SECRET`, or `PORT` in `web/.env`. Those belong in `server/.env`; the web app needs the `VITE_*` variables shown above.

### `Provide --email or --user-id`

The current script defaults to `member@example.com` and writes the token to `web/.env`. Run `npm run dev:token`, or run `npm run dev:token -- --email owner@example.com`.

### I cannot drag tasks

Check these conditions:

1. The user must be an owner, admin, or member. Viewer tokens are read-only.
2. Clear all filters; drag is disabled while filters are active.
3. Load all tasks in the source and target columns. Drag is disabled while a column has unloaded tasks.
4. Wait for any pending move to finish.
5. If the token is missing or expired, the board shows an authentication error. Run `npm run dev:token` and restart Vite.

A failed move keeps the existing board and shows a Retry move action. There is no optimistic movement.

## Notes

- The web bundle currently produces a Vite warning about chunks larger than 500 kB. This is not a build failure.
- Stats and column totals are project-wide and do not follow task filters. The UI labels them accordingly.
- Organization and project selection come from Vite environment variables because the backend does not expose a project-list query.
- Comment reading and creation are exposed through the comments query and addComment mutation. Activity and label types remain unexposed by the API slice.
- `web/src/generated/graphql.ts` is generated by `npm run codegen`.
- Drag-and-drop is intentionally limited to basic reorder/status moves. Optimistic updates, virtualization, fractional ordering, and real-time sync remain deferred.
