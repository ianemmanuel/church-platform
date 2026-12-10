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
| 2. Dual Clerk authentication                | IN PROGRESS |
| 3. Internal identities and authorization    | NOT STARTED |
| 4. Product foundation and sermon module     | NOT STARTED |
| 5+. Community modules, contributor workflow | NOT STARTED |

## Git

- Working branch: `feature/dual-clerk-authentication` (not pushed)
- Phase 1 checkpoint: `35ae337 chore: establish monorepo infrastructure foundation`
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

## Next actions

- Phase 2: integrate the public Clerk instance (web) and the privileged one (admin),
  with independent token verification in Express; then tests and docs.

## Session handoff

Phase 1 is committed. Phase 2 work happens on `feature/dual-clerk-authentication`.
Clerk credentials will be supplied by the project owner; until then, example env files
hold empty placeholders.
