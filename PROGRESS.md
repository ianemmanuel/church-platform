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

| Phase                                       | Status                                                 |
| ------------------------------------------- | ------------------------------------------------------ |
| 1. Monorepo and infrastructure foundation   | COMPLETE                                               |
| 2. Dual Clerk auth, rate limits, webhooks   | IMPLEMENTED: AWAITING REAL-CLERK CHECKS                |
| 3A. Identity, Pastor office, invitations    | COMPLETE (owner reports Clerk flow works)              |
| 3B. Roles, permissions, SUPER_ADMIN, routes | COMPLETE (owner reports Clerk flow works)              |
| 3C. Phase 3 finalization                    | COMPLETE: see "Phase 3 finalization"                   |
| 4. Content platform (sermons, media)        | IMPLEMENTED: storage adapter verified vs real Supabase |
| 5. Discipleship and engagement              | COMPLETE: some manual checks documented                |
| UI foundation (shadcn, skills)              | COMPLETE: see "UI foundation"                          |
| UI redesign and design completion           | COMPLETE: merged to `main`; church content open        |
| 6. Contributor workflow, revisions, audit   | COMPLETE: see "Application completion, part 1"         |
| 7. Deployment                               | DEVELOPMENT LIVE: hosted checks still open             |

Phase 2 is not complete until every item of the manual checklist
(`docs/authentication.md` §8, including webhook checks W1–W10) passes with the
real Clerk applications and real webhook deliveries from both.

## Git

- `main` is the only active branch and holds Phases 1 to 5, the UI foundation and
  the finished design. Start new work on a new feature branch from `main`.

## Official names and staff details (2027-01-02)

Branch `feature/staff-official-names`. Rules: `docs/authorization.md`, "Official names".

- **Names:** Pastor and Contributor invitations require first name, last name and
  email; the name is edited afterwards by SUPER_ADMIN (both) or the Pastor
  (Contributors). Clerk supplies only SUPER_ADMIN names and the fallback.
- **Migration** `20270102100000_staff_official_names` (additive). Applied to the
  development database (no drift, rows unchanged). Render applies it to the
  hosted one during its build.
- **Screens:** `/contributors/[id]` (details, name, permissions, status; the list
  only links to it), details and name on `/pastor`, own details on `/account`.
- **Decisions:** nobody sets their own official name, the Pastor included; no new
  permission key; published sermons keep their stored author name.
- **Verified:** API 372 tests (disposable PostgreSQL 18.7), admin 35, web 24,
  content 33; check-types, lint, build; `migrate deploy` with no drift. Signed in
  as SUPER_ADMIN on a temporary copy of the development database with sample
  staff: both name forms, permissions, audit entries. Phone width with sample
  data. **Not verified:** a real invitation and acceptance, a signed-in Pastor or
  Contributor.
- **Owner:** set official names for existing staff, and give
  the Pastor the three Contributor permissions (the Pastor page warns).

## Application completion, part 1 (2026-12-25)

- **Audit log:** `audit_events` (migration `20261224100000_audit_log`),
  append-only, written in each action's transaction; `audit.view` (SUPER_ADMIN)
  and the admin `/audit` screen. See `docs/authorization.md` §9.
- **Revision history:** read-only API and admin screens over
  `message_revisions`; same visibility as the sermon. No restore (not in the
  specification).
- **Removed** `content.edit_assigned` (never granted anything; the same
  migration tightens the pool CHECKs).
- **Failed-auth limit:** counts only real 401s; in-progress requests are not
  charged. The admin app's four-request cap, a workaround, is gone.
- **Web:** security headers (both apps), `/privacy` (draft), robots, sitemap,
  canonical links (`SITE_URL`), real 404s (list skeletons moved into
  `(list)` route groups), lasting cover address for link previews.
- **CSP is narrow on purpose** (framing, objects, base, form targets). A script
  and connection policy needs nonces and the production domains.

**Verification (2026-12-24/25):** API 339 tests in two parallel halves, web 24,
admin 27, content 31; check-types and lint in all packages; both production
builds; smoke test of the built apps; `migrate deploy` on the development
database (row counts unchanged, no schema drift). Browser: public pages, admin
sign-in form, audit screen (empty on the development database; populated on a
temporary copy, since dropped) and revision history at desktop width; the three
admin screens measured at 398 px without overflow. Real Clerk deliveries and
the Supabase upload path were not re-exercised.

## Part 2: reader bookmarks (2026-12-25)

- Table `sermon_bookmarks` (migration `20261225100000_sermon_bookmarks`),
  `/v1/public/bookmarks`, "Save sermon" on the sermon page and
  `/account/saved`. See `docs/discipleship.md`.
- The migration is applied to the development database (verified: no schema
  drift).

## Part 3: member directory (2026-12-25)

- Table `directory_listings` (migration `20261225110000_directory_listings`),
  `/v1/public/directory`, the listing control on `/account`,
  `/account/directory` and `/account/directory/[id]`. See
  `docs/discipleship.md`.
- Opt-in; any active public account may browse. Display name only.
- The migration is applied to the development database (no drift; other
  tables unchanged). Opt-in, removal, name clearing, suspension, ban and
  deletion were checked there inside a rolled-back transaction.
- Checked in a browser on a temporary database copy: pagination (45 entries,
  20/20/5, none repeated or missing), signed-out redirect, header menu and
  footer links, 398px layout. The admin `/no-access` page was checked the same
  way (no redirect loop); its "Sign out" button was not clicked.

## Finalization (2026-12-25)

- **Admin access safeguard:** the admin app opens only for provisioned
  accounts; others get `/no-access` (`docs/authentication.md` §4).
- **Manual, still to do:** set the privileged Clerk application to Restricted
  (Invite-only), development and later production; enable MFA.
- **Before launch:** `SITE_URL`, HTTPS with HSTS, `pnpm db:deploy`, scheduled
  `storage:cleanup` and `engagement:cleanup`, privacy page approval and contact
  details, retention periods, real Clerk and Supabase checks on production.

## Node 24 runtime (2026-12-30)

- `engines.node` is `24.x`, `.nvmrc` is
  `24`. pnpm 11.25.0, dependencies and lockfile are unchanged.
- **Verified on Node 24.24.0**, before and after the pin, in a clean clone with
  a disposable PostgreSQL 18.7: frozen install, all builds, lint, check-types
  and boundaries; tests: api 366, content 31, web 24, admin 29. After the pin
  also: `db:deploy`, `engagement:cleanup` and a start of all three built apps.
- **Not run:** the opt-in real-Supabase suite, real Clerk, Linux.
- **Later:** `mock.module()` options in the web and admin tests are deprecated in
  Node 24; `@types/node` is still 22.
- **Owner:** install Node 24 on the development machine (it runs 22.15).

## Hosted development, preparation (2026-12-30)

- **Added:** `render.yaml` (API), `apps/web/vercel.json` and
  `apps/admin/vercel.json` (deploy `main` only), `engines.node` in both frontends
  and `docs/deployment.md` (guide, variable inventory, order of work).
- **Decisions:** Vercel Hobby, Render Free (owner, 2026-12-30), empty Neon Free PostgreSQL 18
  with a direct connection, existing Supabase project with bucket
  `message-media-dev`, existing Clerk development instances, provider addresses.
- **Found:** the Prisma CLI does not verify the certificate with
  `sslmode=verify-full` alone; the URL also needs `sslaccept=strict`.
- **Verified** with the commands from `render.yaml` in a Linux container (Node 24,
  512 MB, half a CPU, disposable PostgreSQL 18.7 with TLS): build, all 18
  migrations (twice), start, health, CORS, shutdown, the cleanup job and its
  failure exit; both frontend builds; both config formats against the official
  schemas. **Not verified:** anything at a real provider.
- **Render Free:** no pre-deploy command, cron or Shell. Migrations run at the end
  of the build; cleanup and admin commands run by hand with `pnpm hosted <file>`
  and the git-ignored `apps/api/.env.hosted`. The container rehearsal above used
  the earlier paid layout (pre-deploy and cron).
- **Region:** `frankfurt` in `render.yaml`, next to Neon (`aws-eu-central-1`).
- **Blocking:** set the privileged Clerk application to Invite-only with MFA;
  then create the two Vercel projects.
- **Live (2026-12-30):** `church-platform-api-dev.onrender.com` on Neon,
  `the-fountain-dev.vercel.app` and `the-fountain-admin-dev.vercel.app`. Bucket
  `message-media-dev` created; the privileged webhook delivers; the bootstrap
  SUPER_ADMIN is granted on the hosted database.
- **Hosted checks still open:** a public webhook delivery, a cover upload, the
  Pastor invitation, `TRUST_PROXY` (guide, step 9), and privileged Clerk
  Invite-only with MFA (neither privileged account has MFA yet).
- **After the first deploy:** settle `TRUST_PROXY` (guide, step 9).

## Neon project linked (2026-12-30)

- **Linked:** the repository to Neon project `church-platform` (PostgreSQL 18.7,
  `aws-eu-central-1`, branch `production`) with `neon init`. It added
  `neon.ts`, `@neon/config` and `@neon/env` (root `package.json`) and the
  git-ignored `.neon`. The database is empty: no migration has been run there.
- **Local database unchanged:** the root `.env` and `apps/api/.env` both point
  `DATABASE_URL` at local Docker. `neon init`, `neon env pull` and
  `neon checkout` (without `--no-env-pull`) overwrite the root one with Neon.
- **For Render:** `DATABASE_URL_UNPOOLED` in the git-ignored root `.env` holds the
  direct Neon URL with `sslmode=verify-full&sslaccept=strict`. Paste it into
  Render as `DATABASE_URL`. Never put it in a tracked file.
- **Open:** `neon.ts`, `@neon/config` and `@neon/env` are not used by the
  application (Prisma only); the owner decides whether to remove them.
- **Verified:** read-only connection to both URLs, type checks, lint, boundaries
  and all tests (API tests against local Docker Postgres).

## UI foundation (2026-12-22)

- shadcn (new-york-v4, Radix) button, card, input, field, label, separator,
  dialog, sheet, sonner and skeleton are in `packages/ui`. `<Toaster />` is
  mounted in both apps.
- Files were generated from the official registry JSON, not the CLI: the
  registry now lists an npm package `cn` as a dependency, which must not be
  installed. Imports point to `@repo/ui/lib/utils`. `next-themes` was dropped
  (light theme only).
- New tokens: `--destructive-foreground`, `--overlay`.
- Agent skills live in `.claude/skills` (`skills-lock.json`).
- Verified: check-types, lint, test, build (25 tasks; web 24, admin 27,
  content 31 tests pass; the api tasks were replayed from cache, unchanged),
  format check and boundaries.

## UI redesign and design completion (2026-12-24)

Reference: `docs/design/Grace Fellowship Web Experience.png` (layout and mood
only; the church is **Fountain of Restoring Destinies**, FORD).

- **Design system:** `packages/ui/src/styles/globals.css` holds every token
  (warm public set, grey admin set under `[data-app="admin"]`), type sizes,
  shadows and motion. A new `--text-*` size must also be listed in
  `lib/utils.ts`, or `cn()` drops it. Light theme only.
- **Shared by both apps:** `links` (`linkClass`, `MoreLink`, `BackLink`),
  `empty-state`, `pager`, `lib/clerk-appearance`. `packages/ui` therefore has a
  `next` peer dependency. Page frames stay local to each app.
- **Focus:** solid rings. Put `on-navy` on any navy or photographic surface to
  switch them to the light ring.
- **Church facts:** `apps/web/lib/church-details.ts` is all `null` until the
  church supplies them, and the site then says "To be announced"
  (`data-placeholder` in the page). Never enter guesses. Wording to approve:
  `apps/web/lib/site-content.ts`.
- **Photos:** `apps/web/images`, CC0 stock that does not show the church; sources
  in `docs/image-credits.md`.
- **Announcements have no event date.** The site shows "Posted on" only, and the
  editor tells writers to put an event's date in the text.
- **Admin:** the overview is `components/overview.tsx`; role, permissions and the
  sign-in check are on `/account`. Permission wording for people is
  `lib/permissions.ts` (a new key will not compile without it).
- **API change:** `AnalyticsResponse.topSermons[].coverUrl` (signed, live cover).
- **Request cap:** `apps/admin/lib/admin-data.ts` sends at most 4 API requests
  at once. The API's failed-sign-in limit (10 per IP) counts requests until they
  finish, and all admin pages come from one server, so more in parallel gave
  `429`. The limiter itself is unchanged; fixing it belongs in `apps/api`.
- **Rate limit:** the overview makes about 7 requests, so the local
  `apps/api/.env` sets `RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE=60`. **Production
  needs the same.**
- **OWNER ACTION, security:** the privileged Clerk application is in **public**
  sign-up mode (seen 2026-12-24), not Invite-only. The link is hidden, which
  secures nothing. Set _Access mode_ to Invite-only (`docs/authentication.md`,
  section 4). The API grants such accounts no permission.
- **Server gaps, unchanged:** a reviewer may approve their own sermon (the
  screen warns), plans and announcements have no approval step, and image
  descriptions are requested but not required.
- **Verified (2026-12-24):** check-types, lint, format, boundaries and build
  pass; tests: api 324, content 31, admin 27, web 24. One API test (SUPER_ADMIN
  grant) hit its 5 s transaction limit while other checks ran beside it, and
  passed when the suite ran alone.
- **In a browser (production builds):** public and signed-out admin pages with
  the real API at 1440, 1024, 390 and 375 px, no horizontal overflow; keyboard
  focus, mobile menus, error page and its retry. Lists with several items, the
  admin overview, account page, permission list and announcement editor were
  seen with **sample data** in a temporary route, not in a signed-in session.
- **Load, throttled phone (1.6 Mbit/s, 150 ms), local server:** home page largest
  paint 1.1 to 1.8 s, layout shift at most 0.006, 585 KB of script (mostly
  Clerk). Lighthouse was not run again; its 90 target (83 to 84 before) stays
  open and is best measured on the deployed site.
- **Not verified:** signed-in admin and member screens after this change, a
  completed sign-in or invitation, `global-error` screens.
- **Next:** the church's content and logo; the Clerk setting; owner review.

## Phase 5: discipleship and engagement

Details: `docs/discipleship.md`. Built: reading plans, private study notes,
full-text and Scripture-reference search, comments with moderation,
announcements, anonymous analytics, their public, member and staff screens, and
four PASTOR-pool permissions.

**Decisions**

- One member layer (`members/`): resolve per request, write under the member
  lock, erase in the deletion webhook transaction.
- Search: generated weighted `tsvector` plus revision reference rows; live
  revisions only.
- Frozen plan days, one-level replies and same-plan completion are enforced by
  PostgreSQL as well as by services.
- Member screens call the API from the browser with the public token; public
  pages stay free of member data.
- The `/account` page replaced the development API check.
- Scoped `search_path` in `createDatabaseClient` when a schema is given, so raw
  SQL works in isolated test schemas.

**Defects fixed on the way:** archive order now follows first publication;
invalid search filters no longer show the outage page; explicit request body
limits; a deleted member's report wording is erased; member views are scoped to
the signed-in account.

**Review remediation (2026-12-12).** An independent review of the whole diff
found two high, three medium and ten low issues; all are fixed with regression
tests. Request logs carry no query strings; suspended members can be listed and
reactivated; public names are checked from both sources; drafts survive
conflicts and comment actions. One additive migration
(`…260000_comment_report_versions`). Accepted limits are listed in
`docs/discipleship.md`. Component tests use `node:test` with `jsdom` and module
mocks (`apps/*/test`).

**Acceptance (2026-12-12).** A second, single-reviewer pass found four issues
(words typed during a save were lost, plus three minor ones), all fixed. The
seven Phase 5 migrations are **applied to the development database**, after a
test-restored backup kept outside the repository. Browser acceptance with real
Clerk sessions covered the public pages, one member's plan, note, comment and
display-name flows, and SUPER_ADMIN plans, announcements, moderation,
suspension, reactivation and analytics. It found three small defects, fixed.

| Check                                                           | Result                                        |
| --------------------------------------------------------------- | --------------------------------------------- |
| `turbo run check-types lint test build --force` (25 tasks)      | pass                                          |
| Tests                                                           | api 324, content 31, admin 27, web 22, 0 fail |
| `pnpm format:check`, `pnpm check-boundaries`, `prisma validate` | pass                                          |
| Development database: migration status and drift                | up to date, no drift                          |
| `pnpm engagement:cleanup`; `pnpm storage:cleanup --dry-run`     | run; real storage removal not run             |

**Manual verification items** (accepted by the owner, not done in a browser):

- With a second member: another member's note is not readable (covered by API
  ownership tests and a web account-switch test); report a comment and dismiss
  the report as staff (covered by API tests).
- A staff account without a permission, a real phone (pages were checked in a
  375 px frame), the browser's own leave-page dialog, real deletion webhooks,
  and deployment.

The acceptance test records were removed or archived through the app. An
archived test plan and announcement remain in the development database.
`storage:cleanup` has five abandoned uploads pending, unreviewed and not run.

**Before production:** schedule `engagement:cleanup` daily and `storage:cleanup`
hourly, keep one API instance, and drop query strings from proxy and host logs.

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
- It grants no authority. (Historical note: written before Phase 3, when the
  role was still called `PLATFORM_OWNER`. It is `SUPER_ADMIN` now, granted by
  `pnpm admin:grant-super-admin`, bound to (issuer, subject), never by email or
  metadata. The sequence is in `docs/authentication.md` §4.)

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
- Phase 3A itself had no HTTP routes or UI actions for invitations or
  appointments; Phase 3B added them behind permissions (`/v1/admin/...`).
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
- **SUPER_ADMIN CLIs:** `pnpm admin:grant-super-admin <user_…> [--additional]`
  and `pnpm admin:revoke-super-admin <user_…>` (added in finalization), both
  run under advisory locks with re-checks in the transaction. Revocation never
  removes the last operational SUPER_ADMIN.
- **Admin UI:** Overview, Pastor, Contributors and Accounts pages; Server
  Actions forward to the API, and results are fixed codes in the URL.
- **Auditing:** deliberately not implemented.

## Phase 3 finalization

**Defects found and fixed**

- **Test flake.** The first full API run failed 12 tests with
  `Command failed: npx prisma migrate deploy`; the harness discarded Prisma's
  output. The cause was **not reproduced** (8 concurrent deploys into separate
  schemas passed, and so did every later run), so no cause is claimed. Every
  candidate race was removed instead: `test-support/isolated-database.ts` now
  applies the real migration SQL files in-process (no `npx` process per suite,
  no Prisma CLI lock, which is database-wide with a 10 s timeout), serialises
  database creation with an advisory lock, and any failure throws with the
  real error.
- **Tests used the development database.** Database tests ran in throwaway
  schemas of the development database, and the identity-sync suite wrote to
  its `public` schema with scoped deletes. Every database suite now uses a
  dedicated `<database>_test` database (created on demand) and one throwaway
  schema per suite, including the identity-sync suite. Tests never touch the
  development database.
- **No SUPER_ADMIN revocation.** Added `pnpm admin:revoke-super-admin` (rules
  in `docs/authorization.md`). The existing model supports it safely: a grant
  row is deleted only while another ACTIVE, non-banned, non-deleted
  SUPER_ADMIN remains, so a grant always exists, bootstrap stays closed and
  `--additional` stays the recovery path. 9 tests on real PostgreSQL, including
  concurrent revocations and a change during confirmation.
- **Stale documentation and comments** (`PLATFORM_OWNER`, "no HTTP routes", "no
  user records yet", "Phase 3" in the future tense) corrected in code
  comments, README, CLAUDE.md, `docs/` and this file.

**Reviewed and found correct (no change):** grant CLI (issuer from config,
Clerk ID only, ADMIN domain, status checks, confirmation, idempotent,
concurrency-safe, one bootstrap slot in PostgreSQL); effective authority
(pure, per request, no cache, inactive accounts none, SUPER_ADMIN gets every
registered permission with no stored list); route and service permission
checks, strict bodies, no self-changes, pool and held-permission rules; admin
Server Actions forward only the caller's own token and fixed fields (no
bypass); invitation correlation, reconciliation and Pastor office tests. The
12-permission catalogue stays: `content.approve` is `content.review`, and
`platform.manage` is not registered (no feature needs it).
`POST /v1/admin/invitations` returning 404 is correct: there is no generic
invitation endpoint, only purpose-specific routes behind their own
permissions; the test now says so.

**Real Clerk.** The owner reports the Clerk integration, invitation flow and
the SUPER_ADMIN grant work. This session did **not** re-run any real-Clerk
flow (no dashboard or email access), so the manual checklist in
`docs/authentication.md` §8 (I1–I4, A1–A4, W1–W10) is still the record to
tick off by hand. Automated coverage uses locally signed tokens and webhooks
and a fake Clerk API.

**Verification (2026-12-12), all actually run**

| Check                                                                                                    | Result                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `turbo run lint check-types build test --force` (all apps and packages, production builds included)      | 20/20 tasks pass                                                                                                                                                  |
| API tests: 184 tests, 5 full runs after the harness fix; then 193 tests (with revocation), 4 full runs   | 100% pass, 0 skipped, every run                                                                                                                                   |
| Admin tests                                                                                              | 8/8 pass (`web` has no test script)                                                                                                                               |
| `pnpm check-boundaries`, `pnpm format:check`, `prisma validate`                                          | pass                                                                                                                                                              |
| `prisma migrate deploy` + `migrate status`, scratch schema of the dedicated test database (7 migrations) | applied; "Database schema is up to date"                                                                                                                          |
| `admin:revoke-super-admin` with an unknown ID against the development database                           | refused, exit 2, nothing written                                                                                                                                  |
| Development data afterwards                                                                              | 3 users, 3 identities, **1 SUPER_ADMIN grant (intentional, untouched)**, 0 appointments, memberships and invitations; no leftover test schemas in either database |

## Phase 4: content platform

Details: `docs/content.md`. Built: messages (sermons) with Scripture references and
topics; workflow DRAFT → SUBMITTED → CHANGES_REQUESTED → APPROVED → PUBLISHED, plus
unpublish, archive and restore; immutable published revisions; direct-to-Supabase
cover uploads with a verified lifecycle and a cleanup command; admin overview, list,
editor and review UI; public `/sermons` list and detail pages.

**Decisions**

- `messages` is the working copy; `message_revisions` are immutable (DB trigger)
  snapshots; public = `live_revision_id IS NOT NULL`. Editing approved or
  published content returns it to DRAFT and keeps the old revision live.
- Optimistic concurrency (`version`) plus a per-message advisory lock. Lock order for
  content: message → media (separate from the identity chain).
- Shared pure rules in `packages/content`; no HTML is ever rendered (Markdown
  subset → typed tree → React).
- Private bucket + signed read URLs; no storage RLS policies needed. The
  service-role key is API-only. Storage identity = (provider, bucket, path).
- An _editor_ holds review + publish.
- New unauthenticated read prefix `/v1/content` (own per-IP limiter).

**Verification (2026-12-12), all actually run**

| Check                                                                 | Result                                                 |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| `pnpm lint`, `pnpm check-types` (11 tasks each)                       | pass                                                   |
| `pnpm format:check`, `pnpm check-boundaries`                          | pass (160 files, no issues)                            |
| `prisma validate`                                                     | valid                                                  |
| `prisma migrate deploy` + `status` on a scratch schema of `<db>_test` | all 8 migrations applied; "up to date"; schema dropped |
| `prisma migrate diff` (migrated scratch schema vs `schema.prisma`)    | no drift                                               |
| `pnpm test`, run 3 times in a row                                     | api 251/251, admin 16/16, content 16/16, every run     |
| `pnpm build` (all apps and packages)                                  | 7/7; web and admin list the new routes                 |
| Browser bundles searched for the service-role key                     | absent from `.next/static` (both apps)                 |

The content HTTP tests (39) run the real Express app, real token verification and
real PostgreSQL (isolated schema) with an **in-memory fake storage**.

**Real Supabase (2026-12-12, owner's project, legacy JWT keys):** `pnpm storage:setup`
created the private `message-media` bucket (5 MB, JPEG/PNG/WebP, confirmed by reading
it back). A throwaway round trip with the real adapter passed 10/10 and left no object:
signed upload token; browser-style upload with the anon key; overwrite refused; object
info; 64-byte header read and PNG sniff; signed read URL; unsigned public URL denied;
anon key cannot list or download; remove. The migration was applied to the development
database with `pnpm db:deploy` (8 migrations, up to date).

**Real-Supabase integration test** (`REAL_SUPABASE_TESTS=1 pnpm --filter api test:real-supabase`, opt-in,
throwaway DB schema, removes its own objects): 7/7 passed. Covers intent, browser-style
upload with the anon key + token, finalize, canonical (provider, bucket, path) row with
no URL, signed read (HEAD 200 with exact content-length, `accept-ranges: bytes`,
`cache-control: private, no-cache`; Range `bytes=0-15` gives 206 with
`content-range: bytes 0-15/64`), unsigned URL denied, unpublished/published/unpublished
visibility, wrong-user finalize (404), early/repeated finalize, non-image rejected, no
overwrite, SVG refused by the bucket policy, expired/abandoned cleanup with an injected
removal failure then retry, referenced media never removed.

**Browser verification** (Claude in Chrome, real Clerk sign-in, real Supabase, local
servers): admin Messages overview; create draft with Scripture (Romans 8:28-30), three
topics and a real PNG cover uploaded straight to Supabase; invalid file refused; unsaved
changes guard ("Leave site?"); changes-requested refused without a note; request changes,
resubmit, approve, two-step publish; admin API returns 401 without/with a bad token.
Public site: list shows only after publish (approved was not public), cover from a signed
URL, search/topic/book filters, empty and not-found states, detail page, safe rendering of
`<script>` and `javascript:` text, OG/description metadata. **Defects found and fixed:**
a `NEXT_PUBLIC_SUPABASE_URL` ending in `/rest/v1/` broke uploads (PGRST125): the admin
now reduces the URL to its origin; API URL drops a trailing slash.
**Not verified:** mobile viewport (the window resize did not change the page viewport),
pagination (1 message only), loading/error states, a second privileged role (owner is
SUPER_ADMIN, so separation of duties and denied-action UI were not exercised; API-level
denial is covered by automated tests). `og:image` is a signed URL that expires with the
read TTL, so link-preview caches may go stale. The test sermon remains published in the
dev database.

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

Historical record of the original implementation session. Current state
(including the one SUPER_ADMIN grant now in the development database) is in
"Phase 3 finalization" above.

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
- **Privileged Clerk application** (development instance) allows public sign-up
  and has no second factor: set invite-only and MFA before launch.
- **Privileged lockout:** after 10 failures in 15 min, an IP is blocked even for
  valid admin tokens. This is intentional.
- **In-memory rate limits** are per process; running more than one API instance
  multiplies every limit. Add a shared store first.
- **Eventual consistency:** a signed-in user may have no `external_identities`
  row yet; authorization reports `NOT_SYNCED` and grants nothing.
- **Audit history** starts at migration `20261224100000`; no retention period.
- **SUPER_ADMIN revocation** is `pnpm admin:revoke-super-admin`, never from
  HTTP or the UI.
  **Suspending the Pastor** removes their authority but keeps the appointment;
  end it explicitly.
- **Privacy page** is an unapproved draft; see `docs/privacy.md`.
- **`SITE_URL`** must be set in production, or there are no canonical links
  and the sitemap is empty.
- **JPEG dimensions** are not read at finalization (PNG and WebP are).
- **Admin identity rate limit** (30/min default) is easy to reach with several
  API calls per page; raise it (must stay ≤ the public one) if staff see 429s.
- **Prisma/pg deprecation warning** (`client.query()` while busy) appears in
  content, community and analytics tests, from Prisma loading relations inside
  a transaction. Harmless on pg 8; recheck before pg 9.
- **Public engagement endpoint** can be inflated by scripted requests.
- **Home and sermon pages** render per request; API reads are cached 60 s.
- **No browser/e2e tests** for the editor or the public pages (logic is in unit-tested
  helpers; the pages are linted, type-checked and built).
- **Admin UI** has inline confirmation for publish, unpublish and archive and
  required checkboxes elsewhere; no automated browser test exists.
- **Reconciliation is manual** (CLI); schedule it once invitations are in use.
- **Former Pastor names are kept** after Clerk deletion, for attribution.
  Revisit if a data-erasure policy is adopted.
- **No step-up checks yet:** `fva` is recorded but not enforced.
- **No CI.** Node is pinned to 24 (see "Node 24 runtime"); pnpm only warns on
  another version.
  `ConnectivityProbe` is still scaffold-only.
- **Test database:** tests create `<database>_test` on the same PostgreSQL
  server on demand; the role needs CREATEDB (the local one has it).
- **`@clerk/eslint-plugin` 0.2.0** is experimental and pinned.

## Remaining manual checks

1. `pnpm dev`, then review the audit log after a real role change.
2. As SUPER_ADMIN: make and publish a reading plan and an announcement; check
   Comments and Analytics. Assign the Pastor the four new permissions if wanted.
3. As a member: start a plan and complete days; write, search and delete a
   note; comment, reply, edit, report; change the display name.
4. Check narrow screens and keyboard use.
5. The real-Clerk checklist (`docs/authentication.md` §8) and webhooks,
   including that `user.deleted` removes a member's notes and progress.
6. **Supabase** in-app checks (`docs/content.md` §5.4).

## Next actions

- Owner: run the checks above; then push the branch and open a pull request
  (needs separate authorization).
- Nothing schedules the two cleanup commands; on Render Free they are run by hand.
- Next: the open hosted checks above.

## Session handoff

- **State:** everything through application completion part 1 is on `main`
  (commit locally; push needs authorization).
- **Roles:** SUPER_ADMIN, PASTOR and CONTRIBUTOR; 16-key permission catalogue
  in `apps/api/src/authorization/permissions.ts`.
- **Development database:** at the latest migration; holds one intentional
  SUPER_ADMIN grant and a published test sermon. Do not revoke, recreate or
  reset. Three leftover schemas in `church_platform_test`: leave them.
- **Local state:** real Clerk and Supabase values are in local env files; never
  print or overwrite them.
- **CLIs:** `pnpm admin:invite-root`, `admin:grant-super-admin`,
  `admin:revoke-super-admin`, `admin:reconcile-invitations`, `storage:setup`,
  `storage:cleanup`, `engagement:cleanup`.
