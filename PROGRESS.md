# PROGRESS.md: implementation tracker

Authoritative record of where the project stands. Update it at the end of every
meaningful phase. Keep it current; do not append history.

## Overview

Church digital platform: public Next.js app (`apps/web`), privileged Next.js admin app
(`apps/admin`), central Express API (`apps/api`, the sole DB consumer), PostgreSQL plus
Prisma, two Clerk applications. See `CLAUDE.md` for the rules,
`docs/authentication.md` for the auth design, and `docs/ChurchPlatform.pdf` for the
vision.

## Phase status

| Phase                                        | Status                                  |
| -------------------------------------------- | --------------------------------------- |
| 1. Monorepo and infrastructure foundation    | COMPLETE                                |
| 2. Dual Clerk authentication + rate limiting | IMPLEMENTED: AWAITING REAL-CLERK CHECKS |
| 3. Internal identities and authorization     | NOT STARTED                             |
| 4. Product foundation and sermon module      | NOT STARTED                             |
| 5+. Community modules, contributor workflow  | NOT STARTED                             |

Phase 2 is not complete until every item of the manual checklist
(`docs/authentication.md` §6) passes with the real Clerk applications.

## Git

- Branch `feature/dual-clerk-authentication`. Nothing has been pushed, and there is
  no remote configured locally. The intended remote is
  `github.com/ianemmanuel/church-platform`.
- `35ae337` chore: establish monorepo infrastructure foundation
- `2e6ad17` docs: add project guidance and development tracking
- `ed5223a` feat(auth): integrate dual Clerk authentication
- `fdb4d32` feat(security): harden authentication and add API rate limiting
- `apps/admin/.env.example` has two blank lines added by the owner. That change is
  uncommitted and deliberately left alone; no keys are in it.

## Key technical decisions

**Phase 1**

- TypeScript 6.0.3: TS 7 has no compiler API, so typescript-eslint can't run on it.
- Prisma 7.10.1 (`prisma-client` generator, `@prisma/adapter-pg`).
- PostgreSQL 18.7.
- Compiled internal packages, with the `@repo/source` export condition in dev.
- Each deployable owns its env file.
- `@repo/db` is tagged `server-only`, and `turbo boundaries` enforces it.
- LF line endings.

**Phase 2 authentication**

- One `@clerk/backend` `verifyToken` verifier per Clerk application, not
  `@clerk/express`.
- Each verifier is pinned by signing key, exact `iss` and `azp`, and accepts only
  RS256, with a maximum token size of 8 KB.
- A route prefix fixes the trusted application.
- Only session tokens (`cat`) are accepted. Pending sessions are rejected, and so is
  impersonation on the privileged domain.
- Identity is `(issuer, subject)`.

**Signing keys: own bounded store** (`auth/signing-key-store.ts`)

- Built because Clerk's loader refetches on every unknown `kid`, with no cooldown and
  no timeout.
- Keeps a cache per application (fresh for 5 min, usable for 1 h during an outage).
- Concurrent lookups share one fetch.
- Unknown-`kid` refreshes are limited to one per 15 s, fetches time out after 5 s, and
  only RSA keys of at least 2048 bits are accepted.
- `verifyToken` always receives exactly one PEM key, so Clerk never fetches anything
  itself.

**Rate limiting** (`express-rate-limit` 8.7.5, pinned because 8.7.6 is too new for the
release-age gate)

- Layers: global per IP, then route family per IP (admin is stricter), then failed
  auth per IP (counts 401s only), then per verified identity.
- Shared counters live in a Postgres table (`rate_limit_buckets`, migration
  `20261210151815`), keyed by hashes.
- Redis was not added: Postgres is already the only stateful dependency.
- If the shared store fails, public routes fall back to per-process counters and
  admin routes fail closed with 503.
- In production, the in-memory store is refused.

**Client IP**

- `TRUST_PROXY` defaults to `false`, so forwarded headers are ignored; `true` is
  refused.
- Server-side Next.js calls share the frontend server's IP. The per-identity limits
  are what separate users.

**Next.js**

- `proxy.ts` refuses an empty `CLERK_AUTHORIZED_PARTIES`, because an empty list would
  make Clerk skip the `azp` check.
- Pages are protected with `auth.protect()`, enforced by the Clerk ESLint rule.
- Keyless mode is disabled.

## Security review (Phase 2 hardening): findings and fixes

| Finding                                                                                    | Fix                                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Unknown `kid` → unbounded JWKS refetch (Clerk loader has no cooldown)                      | Own key store: cooldown, single-flight, timeout                                      |
| JWKS fetch had no timeout; Clerk's retry made "unreachable" take ~3 s                      | 5 s abort, no redirects, 64 KB cap; failure → 503 immediately                        |
| Algorithm not pinned by us (Clerk allows RS256/384/512)                                    | RS256 only, checked before key lookup                                                |
| No token size bound                                                                        | 8 KB limit                                                                           |
| `proxy.ts` with empty authorized parties would disable the `azp` check in Next             | Throws (fail closed)                                                                 |
| No rate limiting                                                                           | Layered limits, as described above                                                   |
| 3072-bit Clerk keys (default since 2026-12-04): a pinned PEM needs `@clerk/backend` ≥ 3.36 | Installed 3.37.0, so no upgrade needed; verified by 3072-bit tests (JWKS and pinned) |

Reviewed and found sound:

- `iss` and `azp` checks, and the expiry window
- cross-instance rejection
- session category, pending and impersonation handling
- CORS (allowlist, no credentials)
- log redaction
- fail-closed config in all three apps
- visitors see only a bare `500` when config is invalid
- the secret key is absent from `.next` output, checked with a canary build

## Verification (Phase 2 hardening, 2026-12-10)

| Check                                                                                                                                | Result                      |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `turbo run lint check-types build test --force` (clean `.next`)                                                                      | 19/19 tasks pass            |
| `pnpm test` (API), including 3 suites run in parallel                                                                                | 72/72 pass                  |
| ↳ token verification and HTTP auth (local keys, real `verifyToken`)                                                                  | pass                        |
| ↳ signing-key store: cache, single-flight, cooldown, rotation, isolation, outages, 3072-bit                                          | pass                        |
| ↳ rate limits: 429 envelope and headers, admin stricter, failed auth, per identity, XFF spoofing, trusted proxy, store failure       | pass                        |
| ↳ Postgres store against **real local Postgres**: shared across instances, atomic, windows, hashing, cleanup, two live API instances | pass                        |
| ↳ env validation (Clerk, rate limits, `TRUST_PROXY`, production store)                                                               | pass                        |
| `pnpm check-boundaries`, `pnpm format:check`, `prisma migrate status` (2 migrations, up to date)                                     | pass                        |
| Live API with Postgres store: 10 bad admin tokens → 401, then 429; XFF ignored; headers present                                      | pass                        |
| Canary build: secret key in 0 `.next` files; publishable key only in the client bundle                                               | pass                        |
| Blank keys or empty authorized parties → apps serve a bare 500, details only in the server log                                       | pass                        |
| **Real Clerk flows (manual checklist)**                                                                                              | **NOT RUN: no credentials** |

An earlier pipeline run had 2 test failures that did not reproduce. The Postgres
store tests were then given wider timing margins, and all later runs pass.

## Outstanding issues

- **Revoked sessions:** session tokens are verified statelessly, so a token stays
  valid until `exp` (about 60 s) after sign-out or revocation. This is expected Clerk
  behaviour. Revisit for sensitive Phase 3 operations.
- **Shared Next.js server IP:** IP-keyed limits treat every server-side Next.js call
  as one client. Size the global and route limits accordingly, and remember that
  repeated server-side 401s would trip that server's failed-auth budget.
- **Privileged lockout:** after 10 failures in 15 min, an IP is blocked even for
  valid admin tokens. This is intentional.
- **No step-up checks yet:** `fva` is recorded but not enforced.
- **No CI.** The machine runs Node 22.15; consider Node 24 LTS.
  `ConnectivityProbe` is still scaffold-only.
- **`@clerk/eslint-plugin` 0.2.0** is experimental and pinned.

## Remaining Phase 2 blockers

1. The owner creates the two Clerk applications and sets the privileged one to
   Invite-only.
2. The owner fills in the credentials (map in `docs/authentication.md` §3). Local env
   files exist with blank Clerk values.
3. Run the manual checklist (`docs/authentication.md` §6) and record the results here.

## Next actions

- Do the blockers above, then mark Phase 2 complete.
- Phase 3: internal identities keyed by (issuer, subject), roles and permissions,
  platform-owner bootstrap, pastor invitations, audit log.

## Session handoff

- **Latest implementation commit:** `fdb4d32` feat(security): harden
  authentication and add API rate limiting.
- **Local state:** `apps/web/.env.local`, `apps/admin/.env.local` and the `CLERK_*`
  entries in `apps/api/.env` exist with blank values. The owner fills them;
  never populate or overwrite them.
- **Dev requirements:** `pnpm dev` requires Postgres and `pnpm db:deploy` (rate-limit
  table), because the store defaults to `postgres`.
