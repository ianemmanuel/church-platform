# Church Platform

A church digital platform built around Bible-based sermons, announcements,
Scripture engagement and reading plans. It is a modular monolith: two separately
deployed Next.js frontends and one central Express API, all in a Turborepo
monorepo. Product vision and architecture: [`docs/ChurchPlatform.pdf`](docs/ChurchPlatform.pdf).

**Current status:** Phase 1 (infrastructure) is complete; Phase 2 (dual Clerk
authentication) is in progress. There is no authorization or product feature yet.
See [`PROGRESS.md`](PROGRESS.md) for details.

## Documentation

| Document                                             | Purpose                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| [`docs/ChurchPlatform.pdf`](docs/ChurchPlatform.pdf) | Product vision, architecture, roadmap                            |
| [`PROGRESS.md`](PROGRESS.md)                         | Current phase, decisions, verification results, open issues      |
| [`CLAUDE.md`](CLAUDE.md)                             | Architecture and security rules for contributors and AI sessions |

## Repository layout

```
apps/
  web/         Public Next.js app (visitors, members)               :3000
  admin/       Privileged Next.js admin app (owner, pastor)         :3001
  api/         Express API: the only runtime consumer of the DB     :4000
packages/
  db/          Prisma schema, migrations, server-only DB client factory
  types/       API wire contracts shared by api, web and admin
  ui/          Tailwind v4 theme tokens, shadcn/ui config, cn() helper
  config/      Shared ESLint configs (typescript-eslint, Next, Node)
  tsconfig/    Shared strict TypeScript configs
docker/
  postgres/initdb/   Optional first-boot SQL/shell scripts (none needed yet)
docker-compose.yml   Local PostgreSQL 18
```

### Boundaries

- Frontends never touch PostgreSQL. `@repo/db` is tagged `server-only` and the
  frontends are tagged `frontend`. `pnpm check-boundaries` fails if any frontend
  depends on it, directly or transitively.
- `@repo/db` reads no environment variables. The API validates configuration
  and passes the connection string in.
- `@repo/db` and `@repo/types` compile to `dist/`. In development the API runs
  their TypeScript source directly through the `@repo/source` export condition,
  so edits hot-reload without a separate watch build.

## Prerequisites

- Node.js `>=22.12` (developed on 22.15; Node 24 LTS recommended)
- pnpm 11.25 (`corepack enable` picks up the pinned version from `package.json`)
- Docker Desktop

## First-time setup

```bash
pnpm install

# Environment files (git-ignored). Use the SAME password in both files.
cp .env.example .env                  # Docker Postgres + Prisma CLI
cp apps/api/.env.example apps/api/.env

pnpm docker:up                        # start Postgres and wait until healthy
pnpm db:deploy                        # apply committed migrations
```

You don't need to run `pnpm db:generate` by hand. Turborepo generates the Prisma
client before every `build`, `dev`, `lint` and `check-types` run, and caches it
until the schema changes.

## Everyday commands

All commands run from the repository root.

| Task                               | Command                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------- |
| Start everything (web, admin, api) | `pnpm dev`                                                                 |
| Start one app                      | `pnpm dev:web` · `pnpm dev:admin` · `pnpm dev:api`                         |
| Production build (all)             | `pnpm build`                                                               |
| Run built apps                     | `pnpm start:api` · `pnpm --filter web start` · `pnpm --filter admin start` |
| Type-check all                     | `pnpm check-types`                                                         |
| Lint all                           | `pnpm lint`                                                                |
| Check package boundaries           | `pnpm check-boundaries`                                                    |
| Format / check formatting          | `pnpm format` · `pnpm format:check`                                        |

### Database

| Task                                     | Command                               |
| ---------------------------------------- | ------------------------------------- |
| Start / stop Postgres (data is kept)     | `pnpm docker:up` · `pnpm docker:down` |
| Follow Postgres logs                     | `pnpm docker:logs`                    |
| Generate Prisma client                   | `pnpm db:generate`                    |
| Create + apply a migration (development) | `pnpm db:migrate --name <name>`       |
| Apply committed migrations (CI / deploy) | `pnpm db:deploy`                      |
| Show migration status                    | `pnpm db:status`                      |
| Browse data (Prisma Studio)              | `pnpm db:studio`                      |

Data lives in the named volume `church-platform-postgres-data`.
`docker compose down -v` **deletes it**.

## API operational endpoints

| Endpoint            | Meaning                                                       |
| ------------------- | ------------------------------------------------------------- |
| `GET /health`       | Liveness: process is up. Never touches the database.          |
| `GET /health/ready` | Readiness: `200` with DB latency, or `503` if DB unreachable. |

Every error uses one envelope (`ApiErrorResponse` in `@repo/types`):
`{ "error": { "code", "message", "requestId", "details?" } }`. The
`X-Request-Id` response header matches `requestId` and the server logs.

## Environment variables

| File            | Variable              | Purpose                                             |
| --------------- | --------------------- | --------------------------------------------------- |
| `.env`          | `POSTGRES_USER`       | Postgres superuser created on first boot            |
|                 | `POSTGRES_PASSWORD`   | Its password (local only)                           |
|                 | `POSTGRES_DB`         | Database name                                       |
|                 | `POSTGRES_PORT`       | Host port, bound to `127.0.0.1` (default `5432`)    |
|                 | `DATABASE_URL`        | Used by the Prisma CLI (migrations, studio)         |
| `apps/api/.env` | `NODE_ENV`            | `development` · `test` · `production`               |
|                 | `HOST` / `PORT`       | Listen address (default `0.0.0.0:4000`)             |
|                 | `LOG_LEVEL`           | pino level (default `info`)                         |
|                 | `DATABASE_URL`        | Runtime connection string (required)                |
|                 | `DATABASE_POOL_MAX`   | Optional pool size cap                              |
|                 | `SHUTDOWN_TIMEOUT_MS` | Grace period for in-flight requests (default 10000) |

The API validates its environment at startup and exits with a list of invalid
variables, without printing their values. Each deployable owns its own env file,
so the public and privileged Clerk keys added in Phase 2 never share a file.

## Conventions

- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`). Type-aware ESLint with
  `no-explicit-any` as an error.
- Prisma: PascalCase singular models, snake_case plural tables (`@@map`),
  snake_case columns (`@map`), UUIDv7 primary keys, `timestamptz`.
- shadcn/ui: run `pnpm dlx shadcn@latest add <component>` from `apps/web` or
  `apps/admin`. Components land in `packages/ui/src/components`.

## Roadmap

1. **Infrastructure foundation** (this phase)
2. Authentication: two Clerk instances, verified independently by the API
3. Internal identities, roles/permissions, platform-owner bootstrap, audit log
4. Product foundation: layouts, design system, sermons
5. Community modules: comments, announcements, reading plans, bookmarks
6. Contributor workflow
