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

| Phase                                       | Status                                      |
| ------------------------------------------- | ------------------------------------------- |
| 1. Monorepo and infrastructure foundation   | COMPLETE                                    |
| 2. Dual Clerk auth, rate limits, webhooks   | IMPLEMENTED: AWAITING REAL-CLERK CHECKS     |
| 3A. Identity, Pastor office, invitations    | COMPLETE (automated); real-Clerk I1–I4 open |
| 3B. Roles, permissions, SUPER_ADMIN, routes | COMPLETE (automated); real-Clerk A1–A4 open |
| 4. Product foundation and sermon module     | NOT STARTED                                 |
| 5+. Community modules, contributor workflow | NOT STARTED                                 |

Phase 2 is not complete until every item of the manual checklist
(`docs/authentication.md` §8, including webhook checks W1–W10) passes with the
real Clerk applications and real webhook deliveries from both.

## Git

- Branch `feature/dual-clerk-authentication`. Nothing has been pushed, and there is
  no remote configured locally. The intended remote is
  `github.com/ianemmanuel/church-platform`.
- `35ae337` chore: establish monorepo infrastructure foundation
- `2e6ad17` docs: add project guidance and development tracking
- `ed5223a` feat(auth): integrate dual Clerk authentication
- `fdb4d32` feat(security): harden authentication and add API rate limiting
- `c763872` docs: record hardening commit in PROGRESS
- `d443cea` feat(webhooks): sync Clerk identities via webhooks and simplify rate
  limiting
- `6837f89` feat(admin): add CLI to invite the first root administrator
- `f988022` feat(identity): add internal users, Pastor office and backend-owned
  invitations
- `f603510` feat(authz): add roles, permission pools, authorization and
  SUPER_ADMIN bootstrap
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

- The owner decided to use the built-in **memory store**. The custom Postgres store,
  its table and its tests were removed; migration `20261210162215` drops
  `rate_limit_buckets`, and the earlier creating migration stays in history.
- Counters are per process, reset on restart and not shared. That is acceptable for
  the single API instance; a shared express-rate-limit store is needed before
  scaling out.
- Layers: global per IP, then route family per IP (admin is stricter), then failed
  auth per IP (counts 401s only), then per verified identity.
- Each webhook route has its own per-IP limit (300/min) and is excluded from the
  global limit.
- Headers: draft-8 `RateLimit`/`RateLimit-Policy`, no legacy headers; 429s use the
  standard error envelope.

**Clerk webhooks and identity sync**

- Two routes, `/v1/webhooks/clerk/public` and `/v1/webhooks/clerk/admin`. The route
  fixes the application, its secret and its issuer.
- Verified with `verifyWebhook` from `@clerk/backend/webhooks` over the
  `express.raw` body (256 KB cap), mounted before `express.json`.
- Separate `whsec_` secrets, which must differ. Clerk's single
  `CLERK_WEBHOOK_SIGNING_SECRET` is refused. A missing secret means 503 on that
  route; the app still starts.
- `external_identities`: unique (issuer, subject), domain PUBLIC/ADMIN, primary
  email and names, status ACTIVE/BANNED/DELETED, `banned`, `deleted_at` and
  provider and event timestamps. No email linking and no roles.
- `clerk_webhook_events`: unique (domain, svix_id) ledger with type, subject,
  outcome and times. No payloads are stored.
- Each delivery is one transaction: advisory lock per identity, then the ledger
  check, then an ordered apply (`updated_at`, then event timestamp), then the
  ledger insert. A P2002 race resolves to duplicate.
- Deletion is a permanent tombstone with PII cleared. Bans come from
  `user.updated`. Failures roll back and return 503 so Clerk retries.
- Other event types get `200 ignored`.

**Root administrator invitation** (`pnpm admin:invite-root`, `apps/api/src/cli/`)

- An interactive terminal command; there is no HTTP endpoint. It uses only
  `CLERK_ADMIN_SECRET_KEY`, through `createClerkClient` →
  `invitations.createInvitation` (notify, 7-day expiry, no metadata).
- It works only while the privileged application has 0 users and 0 pending
  invitations. Running it again for the same address reports "already invited" or
  "already registered" and sends nothing.
- It grants no authority. `PLATFORM_OWNER` is to be granted in Phase 3 by an
  explicit server-side step bound to (issuer, subject), never by email or
  metadata. Pastor invitations depend on Phase 3; the sequence is in
  `docs/authentication.md` §4.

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

**Phase 3A: identity, Pastor office, invitations** (details in `docs/authentication.md` §6)

- `users` is the internal principal: one per external identity, created by
  webhook sync, never linked by email. Profile names sync from Clerk;
  `display_name` is app-owned. Deletion deactivates the user and keeps its
  names. The migration backfilled one user per existing identity.
- `pastor_appointments`: one ACTIVE and one PENDING at most (UNIQUE
  `office_slot` + NULL-safe CHECK, added by follow-up migration
  `20261210201000` after a test exposed that the first CHECK passed on NULL).
  History is kept, and succession is explicit (`replaces_appointment_id`).
- `invitations`: backend-owned, with states SENDING/PENDING/ACCEPTED/EXPIRED/
  REVOKED/FAILED, a UNIQUE `outstanding_key` (one Pastor; one per Contributor
  address), and the row committed before Clerk is called.
- Correlation: an ADMIN-route verified claim (`public_metadata.invitationRef`),
  plus Clerk confirming that exact invitation accepted, plus a consistent
  identity (privileged issuer, not deleted, same verified email, active user),
  plus a still-PENDING row. Clerk has no application-invitation webhooks, so
  confirmation queries Clerk after the webhook commits and on reconciliation.
- `/accept-invitation` in apps/admin uses Clerk's `<SignUp/>`/`<SignIn/>`
  ticket handling. `ADMIN_APP_ORIGIN` (required in production) sets the
  redirect, and the root CLI now uses it.
- No HTTP routes or UI actions for invitations or appointments (Phase 3B).
  `pnpm admin:reconcile-invitations` settles uncertain states.
- Tests touching the global Pastor office run in a throwaway schema with all
  migrations applied.

**Phase 3B: roles, permissions, authorization** (details in `docs/authorization.md`)

- **Reconciled with Phase 3A before building:**
  - Contributor acceptance now creates a membership (it granted nothing
    before).
  - `UserStatus.SUSPENDED` was added; Clerk deletion now also deactivates
    suspended users.
  - A SUPER_ADMIN can make an existing account a Contributor, since
    invitations refuse existing accounts.
  - The 3A test expecting `404` for admin routes now expects `401`/`403`.
- **Roles have their own homes:**
  - `super_admin_grants`, terminal only, with a UNIQUE `bootstrap_slot`;
  - the ACTIVE `pastor_appointments` row;
  - `contributor_memberships`, UNIQUE `current_user_id` plus CHECK.

  There is no generic role table and no fourth role.

- **Permission assignments** attach to an appointment or a membership, so an
  ended appointment's permissions die with it and a re-appointment starts
  empty. CHECK constraints mirror the pools.
- **Catalogue (12):** `content.approve` merged into `content.review`;
  `platform.manage` not registered (no feature yet).
- **Enforcement:** principal loaded per request (no cache), route
  `requirePermission`, and the service asserting again. Strict bodies; lint
  bans HTTP imports of the raw modules. Rules: no self-changes, no grants
  outside pools, no delegation of unheld permissions.
- **SUPER_ADMIN CLI:** `pnpm admin:grant-super-admin <user_…> [--additional]`,
  run under advisory locks with re-checks in the transaction.
- **Admin UI:** Overview, Pastor, Contributors and Accounts pages; Server
  Actions forward to the API, and results are fixed codes in the URL.
- **Auditing:** deliberately not implemented.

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

## Verification (Phases 3A and 3B, 2026-12-11)

| Check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Result                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `turbo run lint check-types build test --force`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 20/20 tasks pass                 |
| API tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 184/184 pass, 0 skipped          |
| ↳ authorization, HTTP + isolated Postgres (22): 401s, NOT_SYNCED, SUPER_ADMIN all, Pastor/Contributor assigned only, DB CHECK = catalogue, suspended/banned/deleted none, immediate revocation, Pastor/Contributor cannot appoint or end, explicit replacement + history, former Pastor loses authority, re-appointment empty, SA independent, pool and self rules, invite only Contributors, injected fields 400, revoke by purpose, no SUPER_ADMIN route, protected SA accounts, full invite → accept → assign flow, pending confers nothing | pass                             |
| ↳ SUPER_ADMIN grant on isolated Postgres (10): success, idempotent, confirmation, 8 invalid targets, bootstrap once / --additional, 6 concurrent → 1, same account concurrent, re-check during confirmation, DB single bootstrap, suspended SA has nothing                                                                                                                                                                                                                                                                                     | pass                             |
| ↳ permission catalogue and effective calculation (7, pure)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | pass                             |
| ↳ Phase 3A suites (Pastor office 6, invitations 28, adapter, env): still pass; Contributor acceptance now asserts the membership                                                                                                                                                                                                                                                                                                                                                                                                               | pass                             |
| Admin tests (acceptance view, navigation, feedback)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 8/8 pass                         |
| `check-boundaries`, `format:check`, `prisma validate`, `migrate status` (7, up to date), no schema drift                                                                                                                                                                                                                                                                                                                                                                                                                                       | pass                             |
| CLI smoke on the dev database with an unknown ID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | refused, exit 2, nothing written |
| Dev data after tests: 3 users / 3 identities, 0 SUPER_ADMIN grants, memberships, assignments, invitations, appointments; no leftover test schemas                                                                                                                                                                                                                                                                                                                                                                                              | confirmed                        |
| **Real Clerk: ticket flow and correlation (I1–I4), bootstrap and role flows in the browser (A1–A4)**                                                                                                                                                                                                                                                                                                                                                                                                                                           | **NOT RUN**                      |

## Verification (Phase 2 finalization, 2026-12-10)

| Check                                                                                                                                                                                                                                                                                                        | Result                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `turbo run lint check-types build test --force`                                                                                                                                                                                                                                                              | 19/19 tasks pass            |
| `pnpm test` (API), including the root-invite CLI                                                                                                                                                                                                                                                             | 106/106 pass, 0 skipped     |
| ↳ root-invite CLI: valid invite, invalid email, cancellation, missing or shared admin key, Clerk 4xx/401, network error, existing user or invitation, refusal when not first, real SDK against a local stand-in (privileged key on every call, one POST, no metadata, ticket never printed)                  | pass                        |
| ↳ token verification, HTTP auth, signing-key store (local keys, real `verifyToken`)                                                                                                                                                                                                                          | pass                        |
| ↳ rate limits: 429 envelope and headers, admin stricter, failed auth, per identity, XFF ignored, trusted proxy, webhook exclusion and own limit, per-process counters                                                                                                                                        | pass                        |
| ↳ webhook verification (real `verifyWebhook`, locally signed): public/admin valid, cross-secret both ways, missing headers, forged, tampered, replayed, missing secret, malformed, unsupported, oversized, non-JSON, no PII or secrets in logs                                                               | pass                        |
| ↳ identity sync against **real local Postgres**: create (both domains), update, ban/unban, delete tombstone, duplicate, 12 concurrent duplicates, out of order, late update after delete, invalid signature → no write, mid-transaction rollback then retry, DB down → 503, same email/subject kept separate | pass                        |
| ↳ env validation (Clerk, limits, `TRUST_PROXY`, webhook secrets)                                                                                                                                                                                                                                             | pass                        |
| `pnpm check-boundaries`, `pnpm format:check`, `prisma validate`, `prisma migrate status` (4, up to date)                                                                                                                                                                                                     | pass                        |
| Live API (port 4100, fake issuers, one generated secret): signed delivery → 200 processed, resend → duplicate, unconfigured admin route → 503, secret absent from log                                                                                                                                        | pass                        |
| **Real Clerk sign-in flows (checklist #1–#12)**                                                                                                                                                                                                                                                              | **NOT RUN: no credentials** |
| **Real webhook deliveries from Clerk (checklist W1–W10)**                                                                                                                                                                                                                                                    | **NOT RUN: no credentials** |

All webhook tests use locally generated secrets and locally signed payloads. No
delivery from Clerk has been received yet.

## Outstanding issues

- **Revoked sessions:** session tokens are verified statelessly, so a token stays
  valid until `exp` (about 60 s) after sign-out or revocation. This is expected Clerk
  behaviour. Authority itself is reloaded per request from the database.
- **Shared Next.js server IP:** IP-keyed limits treat every server-side Next.js call
  as one client. Size the global and route limits accordingly, and remember that
  repeated server-side 401s would trip that server's failed-auth budget.
- **Privileged lockout:** after 10 failures in 15 min, an IP is blocked even for
  valid admin tokens. This is intentional.
- **In-memory rate limits** are per process; running more than one API instance
  multiplies every limit. Add a shared store first.
- **Eventual consistency:** a signed-in user may have no `external_identities`
  row yet; authorization reports `NOT_SYNCED` and grants nothing.
- **No audit trail** (deferred by decision): role and permission changes are
  only in application logs and current rows.
- **SUPER_ADMIN revocation** has no command yet (terminal operation to add when
  needed). **Suspending the Pastor** removes their authority but keeps the
  appointment; end it explicitly.
- **`content.*` permissions** have no consumers until the content module;
  `content.edit_assigned` needs the per-item grant then.
- **Admin UI** has no client-side confirmation dialogs beyond required
  checkboxes; it was type-checked, linted and built, not clicked through.
- **Clerk ticket handling by the prebuilt components** is documented by Clerk
  but has not been exercised against the real instance (checklist I2).
- **Reconciliation is manual** (CLI); schedule it once invitations are in use.
- **Former Pastor names are kept** after Clerk deletion, for attribution.
  Revisit if a data-erasure policy is adopted.
- **No step-up checks yet:** `fva` is recorded but not enforced.
- **No CI.** The machine runs Node 22.15; consider Node 24 LTS.
  `ConnectivityProbe` is still scaffold-only.
- **`@clerk/eslint-plugin` 0.2.0** is experimental and pinned.

## Remaining Phase 2 blockers

1. Done by the owner (reported, not verified here): credentials are filled in, and
   the root administrator was invited and has registered.
2. Confirm both webhook endpoints (ngrok) receive real deliveries with their own
   secrets (`docs/authentication.md` §5).
3. Run the manual checklist (`docs/authentication.md` §8: #1–#12, W1–W10, and
   I1–I4 for Phase 3A) and record the results here.

## Next actions

- Do the blockers above, then mark Phase 2 complete. The owner reports that the
  first administrator accepted their invitation and registered; record the
  checklist results here.
- Grant SUPER_ADMIN to the existing administrator:
  `pnpm admin:grant-super-admin <their privileged user_…>` (checklist A1), then run
  I1–I4 and A2–A4 in the browser and record the results.
- Design auditing (separate task), then Phase 4 (content module, which consumes
  the `content.*` permissions).

## Session handoff

- **Latest implementation commit:** `f603510` (Phase 3B).
- **Local state:** the owner's real Clerk values are in the local env files; never
  print, populate or overwrite them. `ADMIN_APP_ORIGIN` is unset locally, so it
  defaults to `http://localhost:3001`. No SUPER_ADMIN has been granted yet; the
  owner runs the command.
- **Dev requirements:** `pnpm docker:up` and `pnpm db:deploy` (7 migrations)
  before `pnpm dev`.
