# Church Platform

A church digital platform built around Bible-based sermons, announcements,
Scripture engagement and reading plans. It is a modular monolith: two separately
deployed Next.js frontends and one central Express API, all in a Turborepo
monorepo. Product vision and architecture: [`docs/ChurchPlatform.pdf`](docs/ChurchPlatform.pdf).

**Current status:** Phases 1 to 4 (infrastructure, dual Clerk authentication
with webhook identity sync, roles and permissions, and the sermon content
platform with Supabase-backed covers) are on `main`. Phase 5, discipleship and
engagement (reading plans, private study notes, Scripture-aware search, comments,
announcements and anonymous analytics), and the redesign are also on `main`, as
are the audit log and sermon revision history. The application is not yet
deployed. The real-Clerk
checklist
([`docs/authentication.md`](docs/authentication.md#8-manual-verification-checklist-requires-real-credentials))
has not been recorded as complete. See [`PROGRESS.md`](PROGRESS.md).

## Documentation

| Document                                             | Purpose                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| [`docs/ChurchPlatform.pdf`](docs/ChurchPlatform.pdf) | Product vision, architecture, roadmap                            |
| [`docs/authentication.md`](docs/authentication.md)   | Auth, webhooks, credentials map, rate limits, manual checklist   |
| [`docs/authorization.md`](docs/authorization.md)     | Roles, permission pools, SUPER_ADMIN, authorization rules        |
| [`docs/content.md`](docs/content.md)                 | Sermons, editorial workflow, Supabase Storage setup, cleanup     |
| [`docs/discipleship.md`](docs/discipleship.md)       | Plans, notes, search, comments, announcements, analytics         |
| [`docs/privacy.md`](docs/privacy.md)                 | Data handling behind the privacy page; approvals outstanding     |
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
  content/     Pure content rules: Bible books, Scripture references, Markdown subset, limits and workflows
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

- Node.js 24 LTS (`24.x`, pinned in `package.json` and `.nvmrc`)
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
| Create the private media bucket    | `pnpm storage:setup`                                                       |
| Remove orphaned uploads            | `pnpm storage:cleanup [--dry-run] [--limit N]`                             |
| Expire analytics dedup rows        | `pnpm engagement:cleanup` (schedule daily; nothing does it for you)        |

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

| Endpoint                         | Authenticated by                                           | Purpose                                           |
| -------------------------------- | ---------------------------------------------------------- | ------------------------------------------------- |
| `POST /v1/webhooks/clerk/public` | Svix signature, `CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET` only | Public application's user events → identity table |
| `POST /v1/webhooks/clerk/admin`  | Svix signature, `CLERK_ADMIN_WEBHOOK_SIGNING_SECRET` only  | Privileged application's user events              |

Webhooks: see [Clerk webhooks](docs/authentication.md#5-clerk-webhooks-and-identity-synchronisation)
(verification, events, idempotency, ngrok setup).

Tokens are accepted only as `Authorization: Bearer <token>`. `503
AUTHENTICATION_UNAVAILABLE` means the API could not fetch Clerk's signing keys.
`429 RATE_LIMITED` (with `RateLimit`, `RateLimit-Policy` and `Retry-After`
headers) means a rate limit was hit.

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

API authentication and rate-limit variables (`apps/api/.env`); `<X>` is
`PUBLIC` or `ADMIN`. Which Clerk application supplies each value:
[credentials map](docs/authentication.md#3-credentials-which-clerk-application-supplies-what).

| Variable                           | Purpose                                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `CORS_ALLOWED_ORIGINS`             | Exact browser origins allowed to call the API (comma-separated, no `*`)                                     |
| `CLERK_<X>_ISSUER`                 | That application's Frontend API URL; token `iss` must match exactly (required)                              |
| `CLERK_<X>_SECRET_KEY`             | That application's secret key; used only to fetch its signing keys (JWKS)                                   |
| `CLERK_<X>_JWT_KEY`                | Optional pinned PEM key (no network; rotation needs a config change). Prefer blank                          |
| `CLERK_<X>_AUTHORIZED_PARTIES`     | Origins of the frontend on that application; token `azp` must be one of them                                |
| `TRUST_PROXY`                      | `false` (default: ignore forwarded headers), hop count, or proxy IPs/CIDRs                                  |
| `ADMIN_APP_ORIGIN`                 | Admin app origin for invitation redirects (default `http://localhost:3001`; required, https, in production) |
| `CLERK_<X>_WEBHOOK_SIGNING_SECRET` | That application's webhook endpoint secret (`whsec_…`). Blank: endpoint answers 503                         |
| `RATE_LIMIT_*`                     | Limits per layer; see [rate limiting](#rate-limiting)                                                       |

Content and media (`apps/api/.env`, details in [`docs/content.md`](docs/content.md)):
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (**server-only secret**; set both or
neither), `SUPABASE_STORAGE_BUCKET` (default `message-media`),
`MEDIA_SIGNED_READ_TTL_SECONDS` and `RATE_LIMIT_CONTENT_PER_MINUTE`. The admin app
needs only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Next.js variables (`apps/web/.env.local` for the **public** application,
`apps/admin/.env.local` for the **privileged** one):
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (publishable key, public by design),
`CLERK_SECRET_KEY` (secret key, server-side only), `CLERK_AUTHORIZED_PARTIES`
(this app's origin), `NEXT_PUBLIC_API_URL`, the sign-in/up URLs and
`NEXT_PUBLIC_CLERK_KEYLESS_DISABLED=true`. `NEXT_PUBLIC_*` values are inlined
**at build time**: a production build must be redone after changing them.

Every app validates its configuration at startup. Problems are logged
server-side by variable name, never with values; visitors only ever see a bare
`500`. Each deployable owns its own env file, so the public and privileged
Clerk keys never share a file.

## Authentication

Two Clerk instances are separate identity domains:

| Instance       | Used by      | Who                                  | Sign-up                    |
| -------------- | ------------ | ------------------------------------ | -------------------------- |
| **Public**     | `apps/web`   | Visitors who become members          | Open (`/sign-up`)          |
| **Privileged** | `apps/admin` | Platform owner, pastor, contributors | None: Invite-only in Clerk |

- The API verifies each application's tokens separately, pinned to that
  application's **signing key, issuer (`iss`) and authorized parties
  (`azp`)**, RS256 only. Which application a route trusts is fixed in code
  (`/v1/public/*` vs `/v1/admin/*`), never chosen from headers, origin or claims.
- Only active Clerk session tokens are accepted: JWT-template and M2M tokens,
  pending sessions and (on the privileged domain) impersonation are rejected.
- Signing keys are fetched per application with a bounded cache: one request
  for concurrent lookups, at most one unknown-`kid` refresh per 15 s, 5 s
  timeout, `503` (never acceptance) when Clerk is unreachable.
- An identity is `(issuer, subject)`, never the Clerk user ID alone.
- Next.js: `proxy.ts` runs `clerkMiddleware`, but access control lives in each
  page, layout and route (`await auth.protect()`), enforced by
  `@clerk/eslint-plugin`'s `require-auth-protection` lint rule for all of
  admin except `app/sign-in/**` and for web `app/account/**`.
- Admin sign-up is blocked by **Clerk's Invite-only access mode**; the missing
  `/sign-up` route only hides the UI
  ([who enforces what](docs/authentication.md#4-admin-invite-only-who-enforces-what)).
- Signed in to admin ≠ authorized. The API decides from roles and permissions.

Full design and rationale: [`docs/authentication.md`](docs/authentication.md).

### One-time Clerk setup (project owner)

1. In the [Clerk Dashboard](https://dashboard.clerk.com) create **two separate
   applications**, e.g. "Church Platform" (public) and "Church Platform Admin"
   (privileged). Never reuse one for both.
2. **Privileged application:** set _User & authentication → Access mode_
   (`https://dashboard.clerk.com/~/user-authentication/access-mode`) to
   **Invite-only**. Invite admin test users (or _Users → Create user_) with
   addresses you control and strong, unique passwords; consider requiring MFA.
3. Copy each application's publishable key, secret key and Frontend API URL
   into the files listed in the
   [credentials map](docs/authentication.md#3-credentials-which-clerk-application-supplies-what).
   Leave `CLERK_*_JWT_KEY` blank unless you need networkless verification.
4. Keep the authorized parties matched to the real origins
   (`http://localhost:3000` web, `http://localhost:3001` admin locally).
5. `pnpm db:deploy` (creates the identity tables), then `pnpm dev`, then
   set up the webhook endpoints
   ([ngrok and dashboard steps](docs/authentication.md#local-delivery-with-ngrok)), then run
   the [manual verification checklist](docs/authentication.md#8-manual-verification-checklist-requires-real-credentials).

### First administrator

After the privileged Clerk application is configured, invite the root
administrator from the repository root:

```bash
pnpm admin:invite-root
```

The command prompts for the email address and asks you to confirm. It works
only while the privileged application has no users and no pending
invitations, and it grants no platform authority. After the invitee has
signed up, grant SUPER_ADMIN from the terminal (below). Details:
[inviting the first administrator](docs/authentication.md#inviting-the-first-root-administrator).

### Internal identities, Pastor office and invitations (Phase 3A)

- **Internal users:** webhook sync maps every Clerk identity to its own
  internal user (`users`).
- **Pastor office:** at most one active Pastor, enforced in PostgreSQL;
  appointment history is kept.
- **Invitations:** Pastor and Contributor invitations are backend-owned and
  sent through the privileged Clerk application. Invitees return to
  `ADMIN_APP_ORIGIN/accept-invitation`.
- **Reconciliation:** `pnpm admin:reconcile-invitations` settles uncertain
  invitation states.

Details: [section 6 of the auth guide](docs/authentication.md#6-internal-identities-the-pastor-office-and-invitations-phase-3a).

### Roles, permissions and the SUPER_ADMIN bootstrap (Phase 3B)

- **Roles:** SUPER_ADMIN (every permission), PASTOR (the one active
  appointment) and CONTRIBUTOR. Roles are permission pools.
- **Assignments:** Pastors and Contributors hold only individually assigned
  permissions from their pools.
- **Enforcement:** the API computes the caller's permissions from the
  database on every request and checks them in route middleware and in the
  services.
- **Admin app:** offers the Pastor, Contributors and Accounts pages,
  according to the caller's permissions.

Grant SUPER_ADMIN to your existing administrator account. Copy its Clerk
user ID from the Clerk dashboard: privileged application → Users → the
account → User ID.

```bash
pnpm admin:grant-super-admin user_…
```

It confirms before granting, refuses anything but an active, synchronised
privileged account, and runs once; `--additional` is the explicit
operation for another SUPER_ADMIN. There is no HTTP or UI path to
SUPER_ADMIN. `pnpm admin:revoke-super-admin user_…` removes it, but never
from the last operational SUPER_ADMIN. Details:
[`docs/authorization.md`](docs/authorization.md).
Sensitive actions are recorded in an append-only
[audit log](docs/authorization.md#9-audit-log), readable by SUPER_ADMIN only.

## Rate limiting

Layered `express-rate-limit` middleware in the API
(`apps/api/src/http/rate-limit/limiters.ts`):

- **Per IP:** a global baseline (600/min) on everything but `/health`; route
  families `/v1/public` (300/min) and the stricter `/v1/admin` (120/min).
- **Failed authentication per IP:** public 30 and admin 10 per 15 min. Only
  `401`s count (never successful or in-progress requests); once exceeded the
  IP is blocked for the window.
- **Per verified identity (`issuer + subject`):** public 60/min, admin
  30/min, so one user or administrator cannot use up another's quota, even
  behind the same Next.js server IP.
- **Member changes, comments and engagement records** have their own tighter
  limits ([`docs/discipleship.md`](docs/discipleship.md#9-rate-limits)).
- **Webhooks:** each endpoint has its own per-IP limit (300/min) and is
  excluded from the global limit, so browsing traffic cannot block Clerk's
  deliveries.
- **Built on `express-rate-limit` with its in-memory store.** Counters are
  per API process, **reset on restart and are not shared between
  instances**. That is fine for the single API instance we run. Add a shared
  store before scaling out.
- **Forwarded headers are ignored** unless `TRUST_PROXY` describes the real
  proxy topology. Server-side Next.js calls arrive from the frontend server's
  IP; see [client IP and proxies](docs/authentication.md#client-ip-and-proxies).

### Tests

`pnpm test` runs the API suite (`node:test`, loads `apps/api/.env`):

- **Auth tests** use locally generated RSA keys (2048 and 3072-bit) and a
  local stand-in for Clerk's JWKS endpoint, with Clerk's real `verifyToken`.
- **Webhook tests** sign deliveries locally with generated `whsec_` secrets
  and run Clerk's real `verifyWebhook`.
- **Identity-sync tests** run against the real local PostgreSQL (skipped if
  `DATABASE_URL` is unset).
- **No test contacts Clerk or receives real deliveries.** Real-Clerk
  behaviour is covered only by the manual checklist.

## Before deployment

Hosted development environment (Vercel, Render, Neon): follow
[`docs/deployment.md`](docs/deployment.md). It is prepared, not deployed. Before
any deployment:

- Set `SITE_URL` (the public origin) for `apps/web` at build and run time.
- Serve both apps over HTTPS and set HSTS where TLS is terminated.
- Run `pnpm db:deploy`; schedule `pnpm storage:cleanup` and
  `pnpm engagement:cleanup`.
- Privileged Clerk application: invite-only sign-up, and MFA.
- Church: approve the [privacy page](docs/privacy.md) and supply contact and
  service details (`apps/web/lib/church-details.ts`).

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
2. Authentication: two Clerk instances, rate limiting, webhook identity sync
   (implemented; awaiting the recorded real-Clerk checklist)
3. Internal identities, roles, permissions, SUPER_ADMIN bootstrap (done)
4. Content platform: sermons, editorial workflow, Supabase media (done)
5. Discipleship and engagement (implemented; some manual checks open)
6. Contributor workflow, revision history and audit log (done)
7. Deployment, then the later modules of the product vision
