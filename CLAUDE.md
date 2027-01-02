# CLAUDE.md: instructions for Claude Code sessions

These are the persistent instructions for this repository. They describe what must stay
true; `PROGRESS.md` describes where the work currently stands.

## Session rules

**At the start of every session:**

1. Read this file.
2. Read `PROGRESS.md` (current phase, open issues, handoff notes).
3. Read the sections of `README.md` relevant to the task.
4. Inspect Git state: branch, `git status`, recent commits. Never discard or overwrite
   uncommitted work you did not create; inspect it first.
5. Read the existing implementation you are about to change.

**At the end of each meaningful implementation phase**, update `PROGRESS.md`:
completed and outstanding work, architectural decisions, verification commands and
their actual results, known issues, and a short handoff for the next session. Keep it
concise and current. Replace stale entries rather than appending a history log.

## Project identity

A digital platform for a church, centered on the pastor's Bible-based sermons. Visitors
read published sermons and announcements without an account; members sign in to
comment, bookmark and follow reading plans; the pastor manages content in a separate
administration app; the platform owner administers the platform technically. It is a
Scripture-focused church platform, not a generic blog or social network. Product
vision and roadmap: `docs/ChurchPlatform.pdf`.

## Architecture

A modular monolith: Turborepo plus pnpm, two separately deployed Next.js apps, one
Express API, one PostgreSQL database accessed only through Prisma.

| Path               | Responsibility                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`         | Public app. Uses the **public** Clerk instance. No privileged logic, no DB access.                                                                        |
| `apps/admin`       | Privileged admin app. Uses the **privileged** Clerk instance. Every route requires sign-in, but signing in is not authorization: Express decides.         |
| `apps/api`         | Central backend. Verifies tokens from both Clerk instances independently, owns authorization and business rules, and is the **only runtime DB consumer**. |
| `packages/db`      | Prisma schema, migrations, client factory. Tagged `server-only`; only `apps/api` may depend on it (`pnpm check-boundaries`).                              |
| `packages/types`   | Wire contracts shared by the API and the frontends.                                                                                                       |
| `packages/content` | Pure content rules shared by the API and both apps: Bible books, Scripture references, the Markdown subset, slugs, limits and workflows. No I/O.          |
| `packages/ui`      | Tailwind v4 tokens, shadcn/ui components, `cn()`.                                                                                                         |
| `packages/config`  | ESLint configs. `packages/tsconfig`: strict TS presets.                                                                                                   |

Two Clerk instances: **public** (visitors, members) and **privileged** (platform
owner, pastor, future contributors). They are separate identity domains. The same
person may hold one account in each, and the two are never linked automatically
(for example, by matching email).

## Security principles (non-negotiable)

- Express is the authority for business operations and authorization. Frontends
  never make the final access decision.
- Frontends never connect to PostgreSQL or import `@repo/db`.
- Public and privileged identities stay separate. Each Express auth path trusts
  exactly one Clerk instance, fixed by server configuration, never by anything the
  client sends (headers, body, query, unverified claims).
- Identify an external identity by **(provider/domain, external subject ID)**, never
  by subject ID alone. Map external identities to internal records; Clerk IDs never
  become primary keys of domain entities.
- Never trust client-supplied user IDs, roles or permissions. Never use Clerk
  metadata as the authoritative source of permissions.
- Never authorize, or choose an identity provider, from the `Origin` header. CORS is
  not access control.
- Decoding a JWT is not verifying it. Use the official Clerk verification
  (`verifyToken`), always given exactly one key of the route's own instance.
- Signing keys come only from a URL fixed in code, per instance, through the
  bounded key store (cache, single-flight, unknown-`kid` cooldown, timeout).
  Never let a token or request influence where keys are fetched from. Key
  retrieval failures are `503`, never acceptance.
- Fail closed: missing auth configuration must stop startup, never disable checks.
- Secrets never reach client bundles (only `NEXT_PUBLIC_*` values do), logs or
  responses. Authorization headers and cookies are redacted from logs.
- Privileged accounts are provisioned, not self-made: `/v1/admin/me` reports
  `access` and the admin app opens only on `GRANTED`. It grants no permission
  and does not replace Clerk's Invite-only mode.
- Sensitive privileged operations are audited (see the audit rules below).
- Rate limits are plain `express-rate-limit` middleware, layered (IP, failed
  auth, verified identity), with its built-in memory store: counters are per
  process, reset on restart and are not shared, which is acceptable only while
  one API instance runs. Do not build custom stores or counters; add a shared
  express-rate-limit store before scaling out. Privileged limits are never
  looser than public ones. Forwarded headers are ignored unless `TRUST_PROXY`
  matches the real proxy topology; never set it to `true`.
- Clerk webhooks: one route per Clerk application
  (`/v1/webhooks/clerk/public`, `/v1/webhooks/clerk/admin`), each with its own
  signing secret. The route alone selects the application. Verify only with
  Clerk's `verifyWebhook` over the raw body, never by hand, and trust nothing
  in the payload before verification. A missing secret means that endpoint
  rejects everything (503).
- Identity sync: `external_identities` is keyed by (issuer, subject) and never
  linked by email. Each delivery is one transaction (advisory lock, svix-id
  ledger with a unique constraint, ordered apply). Deletion is a permanent
  tombstone, and banned is not deleted. Failures roll back and return a
  retryable 5xx. Never store raw payloads. Webhooks are eventually consistent:
  never assume a row exists at sign-in.
- Official names (`docs/authorization.md`, "Official names"): the Pastor's and
  Contributors' first and last names are typed on the invitation and edited by
  staff, kept in `official_*` columns that Clerk sync never writes, and never
  sent to Clerk. SUPER_ADMIN names come from Clerk. Nobody sets their own. Name
  staff only through `displayName()` (`authorization/principal.ts`).
- Internal identity: `users` is the internal principal. Each external
  identity owns exactly one user, created by webhook sync, never linked by
  email or across domains. Clerk profile fields sync into it; `display_name`
  is app-owned. Deletion deactivates the user and keeps its names for
  attribution. Reference `users.id`, never Clerk IDs, from domain data.
- Pastor office: at most one ACTIVE appointment, enforced in PostgreSQL by a
  UNIQUE `office_slot` and a NULL-safe CHECK, not only in code. Appointments
  are never deleted. Transitions are transactional under the `pastor-office`
  advisory lock. A pending invitation is never a Pastor.
- Invitations (Pastor, Contributor) are backend-owned rows, sent only through
  the privileged Clerk application, and committed locally before Clerk is
  called. Clerk metadata carries only an opaque `invitationRef`. Acceptance
  grants something only when a verified ADMIN-route claim, Clerk confirming
  that exact invitation as accepted, a consistent identity and a still-PENDING
  row all agree. Anything uncertain is settled by
  `pnpm admin:reconcile-invitations`. Never log invitation links or tickets.
- Authorization (`docs/authorization.md`): three roles (SUPER_ADMIN,
  PASTOR, CONTRIBUTOR), each a permission pool. Check PERMISSIONS, never
  role names. Every privileged route runs `loadPrincipal` and
  `requirePermission`, and every administration service method asserts the
  permission again. HTTP code never imports the raw appointment, invitation
  or membership modules (lint).
- Effective permissions are computed from the database on every request,
  with no cache:
  - an inactive account (suspended, banned, deleted, not synced) has none;
  - SUPER_ADMIN has all;
  - PASTOR has the assignments of the ACTIVE appointment, PASTOR and
    CONTRIBUTOR pools;
  - CONTRIBUTOR has the assignments of the ACTIVE membership, CONTRIBUTOR
    pool only.

  Never read roles or permissions from Clerk metadata, token claims or the
  client.

- Assignments: never to oneself; only within the grant's pools; a manager
  newly grants only permissions they hold. PostgreSQL CHECK constraints
  mirror the pools; keep them in step with `permissions.ts` (a test
  compares them).
- SUPER_ADMIN is granted only by `pnpm admin:grant-super-admin` (privileged
  issuer + Clerk user ID, confirmation, bootstrap once; `--additional` is
  explicit). It is removed only by `pnpm admin:revoke-super-admin`, which never
  removes the last operational SUPER_ADMIN. Never add an HTTP route, UI action or
  invitation path to either.
  Invitations confer only their backend-fixed role, with no permissions.
- Audit log (`docs/authorization.md`, "Audit log"): every sensitive write
  calls `recordAudit` with its OWN transaction, so both commit or neither.
  The log is append-only (database triggers), has no write route, and is read
  only with `audit.view` (SUPER_ADMIN pool). Never store secrets, links,
  addresses, names, note or comment text in it. Terminal and webhook events
  have no actor: never invent one. A new sensitive action needs its event.
- Content (`docs/content.md`): `messages` is the editable working copy,
  `message_revisions` are immutable snapshots, and the public site reads only
  the live revision (`live_revision_id`). Published content is never edited in
  place. Editing approved or published content discards the approval. Every
  content mutation runs under the message advisory lock with the caller's
  `expectedVersion`. Per-item editing assignment does not exist. Message bodies are
  stored as text and rendered from a parsed tree; never add raw-HTML rendering
  (`dangerouslySetInnerHTML`). Public content routes (`/v1/content`) read live
  revisions only and expose no internal ids.
- Media: file bytes never pass through Express; the browser uploads straight
  to a PRIVATE Supabase bucket with a signed upload token for one
  server-chosen path. The client never supplies bucket, path, MIME limits or
  owner. The Supabase service-role key exists only in `apps/api` (never
  `NEXT_PUBLIC_*`, never logged or returned). Storage identity in PostgreSQL
  is (provider, bucket, object path), never a URL. Finalization takes only an
  upload id and inspects the stored object. Objects are removed only through
  `pnpm storage:cleanup` (idempotent, retried, never for referenced media).
  Lock order for content: message → media.
- Lock order: identity → invitation → pastor office → roles(user) →
  super-admin.
- Members (`docs/discipleship.md`): resolve the member from the verified
  PUBLIC identity (`loadMember`); never accept a user id. Every member change
  goes through `memberWrite`, and new member data must be handled in
  `purgeMemberData`.
- Member directory (`docs/discipleship.md`): listing is opt-in; any active
  public account may browse, listed or not. It exposes only the chosen
  display name and the listing's random public id. Never add another field, a
  Clerk-name fallback or a staff route without approval. Visibility is checked
  at read time against the account's status.
- Study notes are private: ownership in every query, no staff endpoint, never
  logged, always `no-store`.
- Request logs carry the path without its query string, never request bodies
  or database error messages (`infrastructure/log-serializers.ts`).
- Comments are plain text; hidden, removed and deleted text never leaves the
  API publicly, and public responses carry public ids only.
- Analytics stays anonymous and aggregate: no account, IP, user agent, search
  query or per-person history.
- Published reading-plan days are frozen (database trigger).
- Phase 5 route modules never query the database (lint); services do.
- No public path may create privileged accounts or grant privileged roles.

## Development principles

- Strict TypeScript; no unjustified `any` (lint enforces it).
- Inspect before modifying. Before using a framework integration, read the docs that
  match the installed version: `node_modules/next/dist/docs/` (resolved from an app
  directory), the bundled Turborepo docs (see `AGENTS.md`), and current Clerk and
  Prisma documentation. Never invent SDK methods.
- Avoid unnecessary abstractions, dependencies and infrastructure: no microservices,
  queues, Redis or Kubernetes without a real requirement.
- Preserve package boundaries and the phase order in `PROGRESS.md`. Do not build
  future-phase features early.
- Test meaningful changes. Never claim something was verified unless you actually ran
  it; say plainly what was mocked and what was tested against real services.
- Never commit secrets or real `.env` files. Commit and push only when asked. Work on
  feature branches, not `main`.

## UI rules

- Reuse shadcn components from `@repo/ui/components/*` first; add missing ones
  there, never per app. Merge classes only with `cn()` from `@repo/ui/lib/utils`
  (never the npm package `cn`, which current shadcn registry files import).
- One exception to shared components: charts. Recharts is a dependency of
  `apps/admin` only and never enters `packages/ui` or the public app.
- Semantic tokens only (`bg-primary`, `text-muted-foreground`). No hardcoded
  colors: no hex values, no palette classes, no `white`/`black`. A missing color
  becomes a token in `packages/ui/src/styles/globals.css`, the only token set.
- Mobile-first: style the small screen, then add `sm:`, `md:` and `lg:`.
- Every data view has loading, empty and error states.

## Useful facts

- Node 24: `24.x` in the root, `apps/web` and `apps/admin` `package.json` (Vercel
  reads the app's own file) and `24` in `.nvmrc` (Render). Change all four together.
  pnpm 11 is pinned in the root `package.json`. Postgres via `pnpm docker:up`.
- Hosted development: `docs/deployment.md`, `render.yaml`, `apps/*/vercel.json`. A new
  environment variable or API workspace dependency must be added there too.
- In dev the API runs workspace package source through the `@repo/source` export
  condition; production uses compiled `dist/`.
- Auth design, credential map and the manual real-Clerk checklist:
  `docs/authentication.md`. Keep it accurate when auth or limits change.
- `pnpm test` loads `apps/api/.env`. The database tests use the local Postgres
  (`pnpm docker:up`, `pnpm db:deploy`) and skip without it. Every database test
  runs in a throwaway schema of a dedicated `<database>_test` database
  (`test-support/isolated-database.ts`, created on demand, migration SQL applied
  in-process) and never touches the development database.
- pnpm enforces a minimum release age for new versions. Do not weaken it by adding
  `minimumReleaseAgeExclude` entries; pin an older version instead.
