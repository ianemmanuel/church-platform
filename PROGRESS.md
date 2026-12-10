# PROGRESS.md: implementation tracker

Authoritative record of where the project stands. Update it at the end of every
meaningful phase. Keep it current; do not append history.

## Overview

Church digital platform: public Next.js app (`apps/web`), privileged Next.js admin app
(`apps/admin`), central Express API (`apps/api`, the sole DB consumer), PostgreSQL plus
Prisma, two Clerk instances. See `CLAUDE.md` for the rules and `docs/ChurchPlatform.pdf`
for the vision.

## Phase status

| Phase                                       | Status      |
| ------------------------------------------- | ----------- |
| 1. Monorepo and infrastructure foundation   | COMPLETE    |
| 2. Dual Clerk authentication                | COMPLETE*   |
| 3. Internal identities and authorization    | NOT STARTED |
| 4. Product foundation and sermon module     | NOT STARTED |
| 5+. Community modules, contributor workflow | NOT STARTED |

- Code complete and tested with local stand-in keys. Not yet exercised against
  real Clerk instances: credentials have not been supplied (see Next actions).

## Git

- Working branch: `feature/dual-clerk-authentication` (not pushed)
- Phase 1 checkpoint: `35ae337 chore: establish monorepo infrastructure foundation`
- Docs: `2e6ad17`; Phase 2: `feat(auth): integrate dual Clerk authentication`
- No Git remote is configured locally. The intended remote is
  `github.com/ianemmanuel/church-platform`.

## Key technical decisions

- **TypeScript 6.0.3, not 7.x.** TS 7 has no compiler API, so typescript-eslint can't run
  against it and `no-explicit-any` couldn't be enforced.
- **Prisma 7.10.1** (stable), not the 8.0 RC that npm tags `latest`. Uses the
  `prisma-client` generator with `@prisma/adapter-pg`; config in `prisma.config.ts`.
- **PostgreSQL 18.7** (Debian image), volume mounted at `/var/lib/postgresql`, bound to
  loopback.
- **Compiled internal packages** (`db`, `types` → `dist/`). In dev the API uses the
  `@repo/source` export condition to run their TS source, which avoids a Windows
  `tsx watch` restart race with `tsc --watch`.
- **`packages/validation` deferred** until a validation schema is actually shared.
- **Each deployable owns its env file.** Root `.env` is only for Docker and the Prisma CLI.
- **`@repo/db` tagged `server-only`**, frontends tagged `frontend`. `turbo boundaries`
  rejects any frontend dependency on it.
- **LF line endings** enforced by `.gitattributes`.
- **API verifies with `@clerk/backend` `verifyToken`, one verifier per instance**, not
  `@clerk/express` (single-instance, ambient `req.auth`). Each verifier is pinned by
  signing key (secret-key JWKS or PEM), exact issuer and authorized parties; routers are
  bound to a domain in code (`/v1/public`, `/v1/admin`).
- **Only Clerk session tokens** (header `cat` = session) are accepted; pending sessions
  rejected; impersonation rejected on the privileged domain. Bad token → 401,
  JWKS/network failure → 503.
- **Env validation requires both instances fully configured and distinct** (issuer,
  keys, disjoint authorized parties); errors name variables, never values.
- **CORS:** explicit allowlist, `credentials: false`, bearer tokens only.
- **Next.js (Clerk Core 3 / Next 16):** `proxy.ts` = `clerkMiddleware({ authorizedParties })`
  only; protection is `await auth.protect()` per page/layout, enforced by the pinned
  experimental `@clerk/eslint-plugin` rule (admin: all of `app/**` but `app/sign-in/**`;
  web: `app/account/**`). Admin has no sign-up route (`withSignUp={false}`).
  Keyless mode disabled. `instrumentation.ts` validates env at server start.

## Verification (Phase 2, last run 2026-12-10)

| Check                                                                                                                                                       | Result                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `pnpm lint`, `pnpm check-types`, `pnpm build --force`                                                                                                       | pass                        |
| `pnpm test` (API: verifier, HTTP, env; stand-in keys, real `verifyToken`)                                                                                   | 41/41 pass                  |
| Clerk lint rule flags an unprotected admin page (temporary probe file)                                                                                      | pass                        |
| `pnpm check-boundaries`, `pnpm format:check`, Prisma generate, `migrate status` up to date                                                                  | pass                        |
| API, web, admin refuse to run with blank Clerk config                                                                                                       | pass (API exits; apps 500)  |
| Built apps with fake keys, signed-out browser: web `/` `/sign-in` `/sign-up` 200, `/account` → sign-in; admin `/` → sign-in, `/sign-in` 200, `/sign-up` 404 | pass                        |
| Live API + Postgres: `/health/ready` 200, identity endpoints 401, CORS preflight, no secrets in logs                                                        | pass                        |
| **Real Clerk sign-in / token flows**                                                                                                                        | **NOT RUN: no credentials** |

## Verification (Phase 1, last run 2026-12-10)

| Check                                                                  | Result                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `turbo run lint check-types build --force`                             | 18/18 tasks pass                                                                            |
| `pnpm check-boundaries` (also confirmed it fails on a violation)       | pass                                                                                        |
| `pnpm format:check`                                                    | pass                                                                                        |
| `/health` 200, `/health/ready` 200; 503 with DB stopped, auto-recovers | pass                                                                                        |
| Data persists across `docker compose down` and `up`                    | pass                                                                                        |
| Prisma client create, read, delete (UUIDv7)                            | pass                                                                                        |
| Each app runs independently in dev and production mode                 | pass                                                                                        |
| Graceful shutdown                                                      | handler path verified (signal emitted in-process; Windows can't deliver real POSIX signals) |

## Outstanding issues

- The machine runs Node 22.15. Consider Node 24 LTS before deployment.
- `ConnectivityProbe` is a scaffold-only table. Drop it in the first domain migration.
- shadcn `style` is the placeholder `new-york`. Choose the real one in Phase 4.
- Not built yet: rate limiting, CI.
- Clerk's JWKS fetch for an unknown `kid` can be triggered by any caller; add rate
  limiting before production (cached otherwise).
- On Next.js, invalid Clerk config yields 500 for every request rather than exiting
  the process (still fail-closed).
- `@clerk/eslint-plugin` is experimental; pinned at 0.2.0.
- Clerk dev instances redirect first-time visitors through a handshake; expected.

## Next actions

- Owner: create the two Clerk applications, set the admin one to Invite-only, fill
  `apps/web/.env.local`, `apps/admin/.env.local` and the `CLERK_*` keys in
  `apps/api/.env`, then run the README "Manual verification" steps.
- Phase 3: internal identities keyed by (issuer, subject), roles, owner bootstrap, audit.

## Session handoff

Phases 1 and 2 are committed on `feature/dual-clerk-authentication` (not pushed).
Local env files exist with blank Clerk values, so `pnpm dev` fails closed until they are
filled. Real-Clerk manual verification is the only remaining Phase 2 step.
