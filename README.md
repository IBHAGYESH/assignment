# Multi-Tenant Task Board

A full-stack task board for a multi-tenant project management platform. The repository currently implements Parts 1 and 2 of the take-home assessment: the data model, backend GraphQL API, and read-only React Kanban board. Part 3 is not implemented.

## What it does

- PostgreSQL schema for organizations, memberships, projects, custom statuses, labels, tasks, comments, and activity.
- Row-Level Security with composite tenant foreign keys and a non-owner application role.
- JWT-authenticated GraphQL API with server-side task filtering, cursor pagination, summaries, and per-request DataLoaders.
- Read-only Kanban board grouped by project status.
- Status, assignee, priority, and due-date filters.
- Total, overdue, status, assignee, and priority aggregates.
- Recharts priority-distribution chart.
- Loading, error-with-retry, empty-project, and filtered-empty states.
- Seed data and a development-only JWT generator.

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

The seed is idempotent. It creates:

- Organization `Acme`: `00000000-0000-4000-8000-000000000001`
- Organization `Globex`: `00000000-0000-4000-8000-000000000002`
- Project `Website Launch`: `00000000-0000-4000-8000-000000000301`
- Users: `owner@example.com`, `admin@example.com`, `member@example.com`, `viewer@example.com`
- A removed member with a preserved task assignment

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
| `dev:token` | Generate a development JWT. Defaults to `member@example.com`; supports `--email`, `--user-id`, and `--write-web-env`. |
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

- Server: 18 Jest suites, 102 tests passed.
- Web: 1 Jest suite, 12 tests passed.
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

## Notes

- The web bundle currently produces a Vite warning about chunks larger than 500 kB. This is not a build failure.
- Stats and column totals are project-wide and do not follow task filters. The UI labels them accordingly.
- Organization and project selection come from Vite environment variables because the backend does not expose a project-list query.
- The legacy GraphQL types for comments, activity, and labels are intentionally not exposed by the Task 2.1/2.2 API slice.
- `web/src/generated/graphql.ts` is generated by `npm run codegen`.
