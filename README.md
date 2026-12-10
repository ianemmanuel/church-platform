# Church Platform

A church digital platform built around Bible-based sermons, announcements,
Scripture engagement and reading plans. It is a modular monolith: two separately
deployed Next.js frontends and one central Express API, all in a Turborepo
monorepo. Product vision and architecture: [`docs/ChurchPlatform.pdf`](docs/ChurchPlatform.pdf).

**Current status:** Phases 1 (infrastructure) and 2 (dual Clerk authentication)
are implemented. Signing in proves _who_ someone is; there is no authorization
(roles, permissions) and no product feature yet.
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
cp apps/web/.env.example apps/web/.env.local     # PUBLIC Clerk instance keys
cp apps/admin/.env.example apps/admin/.env.local # PRIVILEGED Clerk instance keys

pnpm docker:up                        # start Postgres and wait until healthy
pnpm db:deploy                        # apply committed migrations
```

Then fill in the Clerk values (see [Authentication](#authentication)). Until
they are set, the API refuses to start and both Next.js apps answer every
request with an error: authentication never silently switches off.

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
| Run tests                          | `pnpm test`                                                                |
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

| Endpoint                  | Accepts                                       | Returns                                             |
| ------------------------- | --------------------------------------------- | --------------------------------------------------- |
| `GET /v1/public/identity` | Session token of the **public** instance only | `IdentityResponse` (`@repo/types`), `401` otherwise |
| `GET /v1/admin/identity`  | Session token of the **privileged** instance  | `IdentityResponse`, `401` otherwise                 |

Tokens are accepted only as `Authorization: Bearer <token>`. `503
AUTHENTICATION_UNAVAILABLE` means the API could not fetch Clerk's signing keys.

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

API authentication variables (`apps/api/.env`); `<X>` is `PUBLIC` or `ADMIN`:

| Variable                       | Purpose                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------- |
| `CORS_ALLOWED_ORIGINS`         | Exact browser origins allowed to call the API (comma-separated, no `*`)          |
| `CLERK_<X>_ISSUER`             | The instance's Frontend API URL; the token `iss` must match exactly (required)   |
| `CLERK_<X>_SECRET_KEY`         | That instance's secret key, used only to fetch its JWKS                          |
| `CLERK_<X>_JWT_KEY`            | Optional PEM public key for networkless verification (instead of or with secret) |
| `CLERK_<X>_AUTHORIZED_PARTIES` | Origins of the app on that instance; the token `azp` must be one of them         |

Next.js variables (`apps/web/.env.local` and `apps/admin/.env.local`, each
for its own instance): `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`,
`CLERK_AUTHORIZED_PARTIES`, `NEXT_PUBLIC_API_URL`, the sign-in/up URLs and
`NEXT_PUBLIC_CLERK_KEYLESS_DISABLED=true`. `NEXT_PUBLIC_*` values are inlined
**at build time**, so production builds need the publishable key and API URL
present when `next build` runs.

Every app validates its configuration at startup and lists the invalid
variables without printing their values. Each deployable owns its own env file,
so the public and privileged Clerk keys never share a file.

## Authentication

Two Clerk instances are separate identity domains:

| Instance       | Used by      | Who                                  | Sign-up                    |
| -------------- | ------------ | ------------------------------------ | -------------------------- |
| **Public**     | `apps/web`   | Visitors who become members          | Open (`/sign-up`)          |
| **Privileged** | `apps/admin` | Platform owner, pastor, contributors | None: Invite-only in Clerk |

- The API verifies tokens with `@clerk/backend` `verifyToken`, one verifier per
  instance, each pinned to that instance's **signing key, issuer and authorized
  parties**. Which instance a route trusts is fixed in code
  (`/v1/public/*` vs `/v1/admin/*`), never chosen from headers, origin or claims.
- Only active session tokens are accepted: JWT-template and M2M tokens, pending
  sessions and (on the privileged domain) impersonation sessions are rejected.
- An identity is `(issuer, subject)`, never the Clerk user ID alone.
- Next.js: `proxy.ts` runs `clerkMiddleware`, but access control lives in each
  page, layout and route: they call `await auth.protect()`, and
  `@clerk/eslint-plugin`'s `require-auth-protection` rule fails lint for any
  admin file (everything except `app/sign-in/**`) or web `app/account/**` file
  that forgets.
- Signed in to admin ≠ authorized. Roles and permissions arrive in Phase 3.

### One-time Clerk setup (project owner)

1. In the [Clerk Dashboard](https://dashboard.clerk.com) create **two separate
   applications**: e.g. "Church Platform" (public) and "Church Platform Admin"
   (privileged). Never reuse one for both.
2. **Privileged app:** set _User & authentication → Access mode_
   (`https://dashboard.clerk.com/~/user-authentication/access-mode`) to
   **Invite-only** (API value `restricted`), so nobody can self-register. Create admin test
   users in the dashboard (_Users → Create user_) or invite them; use real
   addresses you control and strong, unique passwords. Consider enabling MFA
   for this instance.
3. For each app, from _API keys_ copy:
   - Publishable key and secret key → that app's `.env.local`
   - Secret key again and the **Frontend API URL** (the issuer) →
     `CLERK_PUBLIC_*` or `CLERK_ADMIN_*` in `apps/api/.env`
   - Optionally the PEM **JWT public key** → `CLERK_<X>_JWT_KEY`
4. Keep the authorized parties matched to the real origins (`http://localhost:3000`
   for web, `http://localhost:3001` for admin; production domains later).

### Manual verification (requires real Clerk keys)

Run `pnpm dev`, then:

1. `http://localhost:3000` loads signed out; sign up at `/sign-up`; `/account`
   shows "Verified by the API: public identity user_…" for both the server and
   the browser check; sign out works.
2. `http://localhost:3001` redirects to `/sign-in`, which offers no sign-up
   link; sign in with a dashboard-created user; the page shows a verified
   **privileged** identity.
3. Cross-domain: copy a web session token (browser devtools, `await
window.Clerk.session.getToken()`) and call
   `curl -H "Authorization: Bearer <token>" http://localhost:4000/v1/admin/identity`:
   expect `401`. The reverse (admin token on `/v1/public/identity`) is also `401`.
4. Wait > 60 s and reuse an old token: expect `401` (session tokens are short-lived).

### Tests

`pnpm test` runs the API suite (`node:test`). It uses **locally generated RSA
keys and a local stand-in for Clerk's JWKS endpoint**, with Clerk's real
`verifyToken`. No test contacts Clerk; the manual steps above cover that.

## Conventions

- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`). Type-aware ESLint with
  `no-explicit-any` as an error.
- Prisma: PascalCase singular models, snake_case plural tables (`@@map`),
  snake_case columns (`@map`), UUIDv7 primary keys, `timestamptz`.
- shadcn/ui: run `pnpm dlx shadcn@latest add <component>` from `apps/web` or
  `apps/admin`. Components land in `packages/ui/src/components`.

## Roadmap

1. Infrastructure foundation (done)
2. Authentication: two Clerk instances, verified independently by the API (done)
3. Internal identities, roles/permissions, platform-owner bootstrap, audit log
4. Product foundation: layouts, design system, sermons
5. Community modules: comments, announcements, reading plans, bookmarks
6. Contributor workflow
