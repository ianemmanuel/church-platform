# Authentication, identities, invitations, webhooks and real-Clerk verification

Companion to the README. It covers how authentication works, where every
credential goes, what is enforced by Clerk versus by this code, and the manual
checklist that must pass before Phase 2 is complete.

**Phase 2 status:** implemented and covered by automated tests that use
locally generated keys. **Not yet verified against the real Clerk
applications.** That needs the checklist in section 8.

## 1. Architecture

| Domain     | Clerk application | Frontend     | API routes     | Sign-up                  |
| ---------- | ----------------- | ------------ | -------------- | ------------------------ |
| public     | Public app        | `apps/web`   | `/v1/public/*` | open                     |
| privileged | Privileged app    | `apps/admin` | `/v1/admin/*`  | none (Clerk Invite-only) |

- **Route decides, never the request.** A route prefix is bound in code to one
  verifier, and each verifier trusts exactly one Clerk application. Headers,
  `Origin`, body, query and unverified claims never select the instance.
- **Verification** (`apps/api/src/auth/clerk-verifier.ts`):
  - The token must be no larger than 8 KB.
  - The header `alg` must be **RS256**, and `kid` must be well formed.
  - The signature is checked with **this instance's key only**: either its
    pinned PEM key or its JWKS.
  - Clerk's `verifyToken` checks `exp`/`nbf`/`iat` (5 s skew), `typ`, the exact
    `iss` and `azp` ∈ authorized parties.
  - On top of that, the token must be a Clerk **session** token (header
    `cat`), the session must be active (not `pending`) with a `sid`, and on
    the privileged domain there must be no impersonation (`act`).
- **Identity** is `(issuer, subject)`. A Clerk user ID alone is never treated
  as a global identifier. Each identity owns one internal user (section 6).
- **Failures:** a bad or missing token returns `401` with
  `WWW-Authenticate: Bearer`. If Clerk's keys can't be obtained, the API
  returns `503 AUTHENTICATION_UNAVAILABLE`. In neither case is anything
  accepted without a verified signature.
- **Next.js:**
  - `proxy.ts` runs `clerkMiddleware` with this app's `authorizedParties`, and
    refuses to run if that list is empty.
  - Access control is `await auth.protect()` in every protected
    page/layout/route.
  - The pinned `@clerk/eslint-plugin` rule fails lint when a protected page
    forgets it.
  - Keyless mode is disabled.
- **Authenticated ≠ authorized.** Any account in the privileged Clerk
  application can sign in to admin and call `/v1/admin/identity`, which
  returns only identity facts. Everything else under `/v1/admin` needs
  permissions that the API computes from the database per request
  (`docs/authorization.md`).

### Signing keys (JWKS) and unknown-`kid` protection

`@clerk/backend` 3.37's own JWKS loader re-fetches for **every** token with an
unknown `kid`, with no cooldown and no fetch timeout. The API therefore loads
keys itself (`apps/api/src/auth/signing-key-store.ts`) and hands `verifyToken`
a single PEM key, so Clerk's SDK never fetches anything:

- **One store per Clerk application.** It authenticates to
  `https://api.clerk.com/v1/jwks` (fixed in code) with that application's own
  secret key, so the public and privileged keys never mix.
- **Caching:** cached keys are used without network access for 5 minutes.
  After that they are refreshed.
- **Concurrent lookups** share one in-flight request, so there is no refresh
  storm.
- **Unknown `kid`s** trigger at most **one refresh per 15 s** per application.
  In between they are rejected (`401 jwk-kid-mismatch`). Malformed `kid`s are
  rejected without any network call.
- **Fetch limits:** 5 s timeout, no redirects, at most 64 KB of response.
  Only RSA `sig` keys of at least 2048 bits are accepted (3072-bit keys work;
  tested).
- **Clerk outage:** keys fetched within the last hour stay usable, and they
  still verify signatures. Otherwise the API returns `503`. An unknown `kid`
  during an outage is `503`, never `401` and never accepted.
- **Pinned key:** if `CLERK_<X>_JWT_KEY` is set, that PEM key is used and no
  network call is made. In that case a key rotation in Clerk requires updating
  the variable. Leaving it blank is recommended.
- **Logging:** every fetch is logged (`Fetched Clerk signing keys` with
  `domain` and `keyCount`) without any key material.

## 2. Rate limiting

Plain `express-rate-limit` 8.7.5 middleware with its built-in memory store,
configured in `apps/api/src/http/rate-limit/limiters.ts` and mounted in
`app.ts`. On a protected route the limits apply in this order:

| Layer                | Applies to                               | Keyed by         | Default     |
| -------------------- | ---------------------------------------- | ---------------- | ----------- |
| global               | everything except `/health` and webhooks | client IP        | 600 / min   |
| public routes        | `/v1/public/*`                           | client IP        | 300 / min   |
| admin routes         | `/v1/admin/*`                            | client IP        | 120 / min   |
| public auth failures | `/v1/public/*`, counts 401s              | client IP        | 30 / 15 min |
| admin auth failures  | `/v1/admin/*`, counts 401s               | client IP        | 10 / 15 min |
| public identity      | after verification                       | issuer + subject | 60 / min    |
| admin identity       | after verification                       | issuer + subject | 30 / min    |
| each webhook route   | `/v1/webhooks/clerk/{public,admin}`      | client IP        | 300 / min   |

- **What a limited client gets:** `429 RATE_LIMITED` in the standard error
  envelope, with `RateLimit`/`RateLimit-Policy` (IETF draft-8) and
  `Retry-After` headers (`legacyHeaders: false`). 429 responses also carry
  CORS headers, so browsers can read them.
- **Failed-auth limits.** A failure is counted only when authentication
  answers `401`; successful and still-running requests are never charged. Once
  the limit is reached, the IP is blocked for the rest of the window, even
  with a valid token. Requests already being verified when the limit is
  reached finish verification and then get `429`.
- **Per-identity limits** run after verification only. They stop one user (or
  one administrator) from using up another's quota, even when both reach the
  API from the same IP (e.g. the Next.js server).
- **Webhooks** are excluded from the global limit and have their own per-route
  limit, so browsing traffic can never exhaust a budget Clerk's deliveries and
  retries depend on. They remain limited, size-capped and signature-checked.
- **Configuration:** all limits are configurable (`RATE_LIMIT_*`), and
  validation refuses admin limits looser than public ones.
- **Clerk's own limits stay in place.** Sign-in and sign-up happen at Clerk,
  which keeps its own brute-force protection; these limits protect the API.

### Storage: in-memory, per process

- **Counters live in the API process's memory** (express-rate-limit's
  `MemoryStore`, one per limiter). They **reset when the API restarts** and
  are **not shared between API instances**. With N instances, each limit is
  effectively N× as generous.
- **Why this is acceptable now:** one API instance is deployed. The memory
  store cannot fail independently of the process, so there is no store-outage
  mode to handle.
- **Before scaling horizontally**, configure a shared store supported by
  express-rate-limit (e.g. Redis via `rate-limit-redis`). The PostgreSQL
  option (`@acpr/rate-limit-postgresql` 1.4.1) was evaluated and rejected:
  - last released in March 2024, and it pins old `pg`;
  - it runs un-awaited runtime DDL outside Prisma;
  - it opens one connection pool per limiter;
  - it stores raw IPs.

### Client IP and proxies

- **Default `TRUST_PROXY=false`.** The client IP is the TCP peer, and
  `X-Forwarded-For`, `X-Real-IP` and `Forwarded` are ignored. Tests prove that
  forged values don't bypass limits.
- **Behind a reverse proxy or load balancer,** set `TRUST_PROXY` to the
  **exact hop count** (e.g. `1`) or to the proxies' IPs/CIDRs (e.g.
  `10.0.0.0/8`). Express then uses the right-most untrusted address, so values
  a client prepends are ignored.
  - `true` is refused.
  - If this setting is wrong, every visitor appears as the proxy's IP, which
    makes the IP limits shared and therefore far too strict.
- **Server-side Next.js calls** (e.g. public pages) reach the API from
  the **Next.js server's IP**, not the visitor's:
  - The IP-keyed limits (global, route, failed-auth) treat all those calls as
    one client.
  - The per-identity limits still separate users.
  - Size `RATE_LIMIT_GLOBAL_PER_MINUTE` and `RATE_LIMIT_PUBLIC_PER_MINUTE` to
    cover the frontend server's aggregate traffic.
  - Repeated `401`s from server-side calls would trip that server's
    failed-auth budget for everyone. In practice `auth().getToken()` returns
    fresh tokens, so this only happens on misconfiguration.
  - Forwarding visitor IPs from Next.js would require authenticating the Next
    server to the API. That is deliberately not done, because trusting an
    unauthenticated forwarded header would let anyone spoof it.

## 3. Credentials: which Clerk application supplies what

Get these values from the Clerk Dashboard → **API keys** page of each
application. **The two applications have different values for everything.**

| Value                                                                | From               | Put it in                                                                                                                       |
| -------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Publishable key `pk_…` (public by design)                            | **Public** app     | `apps/web/.env.local` → `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`                                                                     |
| Secret key `sk_…` (secret)                                           | **Public** app     | `apps/web/.env.local` → `CLERK_SECRET_KEY` **and** `apps/api/.env` → `CLERK_PUBLIC_SECRET_KEY`                                  |
| Frontend API URL (the issuer), e.g. `https://xxx.clerk.accounts.dev` | **Public** app     | `apps/api/.env` → `CLERK_PUBLIC_ISSUER`                                                                                         |
| Publishable key `pk_…`                                               | **Privileged** app | `apps/admin/.env.local` → `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`                                                                   |
| Secret key `sk_…`                                                    | **Privileged** app | `apps/admin/.env.local` → `CLERK_SECRET_KEY` **and** `apps/api/.env` → `CLERK_ADMIN_SECRET_KEY`                                 |
| Frontend API URL (issuer)                                            | **Privileged** app | `apps/api/.env` → `CLERK_ADMIN_ISSUER`                                                                                          |
| _Optional_ JWT public key (PEM, `-----BEGIN PUBLIC KEY-----`)        | each app           | `CLERK_PUBLIC_JWT_KEY` / `CLERK_ADMIN_JWT_KEY`. Recommended: leave blank (see section 1)                                        |
| Webhook **Signing Secret** `whsec_…` (secret; _Webhooks_ → endpoint) | **Public** app     | `apps/api/.env` → `CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET` (section 5)                                                             |
| Webhook **Signing Secret** `whsec_…`                                 | **Privileged** app | `apps/api/.env` → `CLERK_ADMIN_WEBHOOK_SIGNING_SECRET` (section 5)                                                              |
| App origins (not from Clerk)                                         | you                | `CLERK_AUTHORIZED_PARTIES` in each `.env.local`; `CLERK_PUBLIC_/ADMIN_AUTHORIZED_PARTIES` and `CORS_ALLOWED_ORIGINS` in the API |

Don't mix these up:

- **Publishable key, secret key and JWT public key are three different
  things.** A publishable key never goes in a `SECRET` variable. A secret key
  never gets a `NEXT_PUBLIC_` prefix. The PEM JWT key is neither.
- **Finding the issuer.** If the dashboard doesn't show the Frontend API URL
  directly, decode it from the publishable key (which is public, so this is
  safe):
  `node -e "const k=process.argv[1];console.log('https://'+Buffer.from(k.slice(k.indexOf('_',3)+1),'base64').toString().replace(/\$$/,''))" pk_test_...`
- **The API checks the configuration.** It refuses to start if the two
  issuers are equal, the two secret keys are equal, the two webhook signing
  secrets are equal, or the authorized-party lists overlap.
- **Rebuild after changing a publishable key.** `NEXT_PUBLIC_*` values are
  inlined by `next build`, so a production build must be redone after
  changing one. `next dev` picks changes up on restart.
- **Secret keys stay server-side.** A build-output scan confirmed that a
  canary secret key reaches no file in `.next`, while the publishable key
  appears only in the browser bundle.

## 4. Admin invite-only: who enforces what

**Enforced by Clerk** (must be configured in the dashboard of the privileged
application):

- _User & authentication → Access mode_ =
  **Invite-only** (`restricted`). This blocks **every** sign-up through
  Clerk's Frontend API, including requests made directly with the publishable
  key (which is public) and social/OAuth sign-ups. The only exceptions are
  invitations and users created by dashboard members or the Backend API.
- Recommended: enable only the sign-in methods you need; require MFA if your
  plan supports it; keep the dashboard team small, because dashboard members
  can create users.

**Enforced by this code:**

- `apps/admin` has no `/sign-up` route (404), and the sign-in page hides Clerk's
  sign-up link (`apps/admin/lib/clerk-appearance.ts`). `withSignUp={false}` alone
  leaves the link visible while the application allows public sign-up, so a
  hidden link says nothing about the dashboard setting.
- Every admin page requires a session (`auth.protect()`, lint-enforced).
- `/v1/admin/*` accepts only privileged-application tokens and refuses
  impersonated sessions.

**Not sufficient on its own:** hiding the sign-up page. Anyone can call
Clerk's sign-up API with the publishable key, so the dashboard setting is
what actually prevents account creation. Checklist item 5c verifies it.

**Enforced by the app (second line, not a replacement):** every sign-up in
the privileged application is synchronised, invited or not. `GET /v1/admin/me`
therefore reports `access`, and the admin app opens only on `GRANTED`:

| `access`     | When                                                                          | Admin app shows                     |
| ------------ | ----------------------------------------------------------------------------- | ----------------------------------- |
| `GRANTED`    | SUPER_ADMIN, the active Pastor, or a current (also suspended) Contributor     | the app                             |
| `SETTING_UP` | Not synchronised yet, or a claimed invitation is still `SENDING` or `PENDING` | `/no-access`: "being set up"        |
| `NONE`       | Anything else, including a removed Contributor and a former Pastor            | `/no-access`: "no access", sign out |

If the API cannot answer, the app stays closed. The redirect is in the
protected layout, so access revoked mid-session is enforced by the API at once
and by the redirect on the next full page load. The root administrator sees
"no access" between accepting the Clerk invitation and
`pnpm admin:grant-super-admin`. No Clerk account is deleted or changed.

**To set Invite-only** (manual, per Clerk application, development and
production separately): Clerk Dashboard → select the **privileged** application
and the instance → _User & authentication_ → _Access mode_ (also listed under
_Restrictions_) → **Restricted** → save. Leave the public application open.
Then run checklist item 5c.

**Enforced by the API since Phase 3B:** what an authenticated privileged
account may do. Roles, permission pools and every administration route are
described in [`docs/authorization.md`](authorization.md). Signing in to the
admin app grants nothing by itself.

### Inviting the first (root) administrator

From the repository root:

```bash
pnpm admin:invite-root
```

- **Requires** a valid `apps/api/.env`. The command loads the API's normal
  configuration checks, and uses **only `CLERK_ADMIN_SECRET_KEY`**, the
  privileged application's secret key. The public key is never used.
- **Needs the database** (to write its audit record before calling Clerk), but
  no running API. This is a terminal command; there is no HTTP endpoint.

What it does:

1. Prompts for the email address, then trims, lowercases and validates it.
2. Checks the privileged application through Clerk's Backend API, with no
   writes:
   - **That address already has an account:** prints that and exits `0`.
     Nothing is sent.
   - **That address already has a pending invitation:** prints that and exits
     `0`. Nothing is sent, so running the command twice is safe.
   - **Any other user or pending invitation exists:** refuses and exits `1`.
     The command only bootstraps the **first** administrator; later
     Pastors and Contributors are invited by authorized administrators, and
     further SUPER_ADMINs only come from `pnpm admin:grant-super-admin
--additional`.
3. Asks you to type `yes`. Anything else cancels, and nothing is sent.
4. Creates one Clerk invitation (`invitations.createInvitation`) that:
   - sends Clerk's standard email;
   - expires after 7 days;
   - carries no metadata.

The output names the email and the invitation ID. It never shows keys, the
invitation link (it contains a sign-up ticket) or raw Clerk responses. Clerk
errors are reported as HTTP status and error codes, and network failures as
"could not reach Clerk".

Expected output on success:

```
Initial root administrator setup
================================
Sends a Clerk invitation from the PRIVILEGED (admin) Clerk application.
Clerk mode: test. This grants no platform authority by itself.

Root administrator email: owner@example.com

About to invite owner@example.com as the first privileged administrator.
Type "yes" to send the invitation: yes

Invitation sent to owner@example.com (invitation inv_…).
It expires in 7 days. Next steps: …
```

**Completing the invitation.** The email link leads to
`<ADMIN_APP_ORIGIN>/accept-invitation` (section 6), where Clerk's `<SignUp/>`
consumes the ticket, and the invitee lands in the admin app. With the admin
webhook configured, `user.created` creates an `ADMIN` user and identity.
(The first administrator was invited before this redirect existed and went
through Clerk's hosted Account Portal instead.)

To revoke or resend, use the privileged dashboard → _Users → Invitations_.
Clerk refuses a second invitation to the same address.

**What it does not do:** grant authority. Nothing is written to Clerk
metadata (metadata is never a source of permissions), and nothing is linked
by email. Once the invitee has signed up and the webhook has synchronised
the account, grant SUPER_ADMIN with `pnpm admin:grant-super-admin`.

### SUPER_ADMIN and staff invitations

- **SUPER_ADMIN:** `pnpm admin:grant-super-admin <user_…>` grants it to an
  existing, synchronised privileged account, selected by the privileged
  issuer and its Clerk user ID. It is never granted from the UI, an HTTP
  route, an invitation, an email or Clerk metadata. It is removed only by
  `pnpm admin:revoke-super-admin <user_…>`, which never removes the last
  operational SUPER_ADMIN. Usage:
  [`docs/authorization.md` §6](authorization.md#6-workflows).
- **Pastor and Contributor invitations:**
  - a SUPER_ADMIN (`pastor.appoint`) invites or appoints the Pastor;
  - the Pastor (`contributors.invite`) or a SUPER_ADMIN invites
    Contributors.

  Both are done from the admin app or the permission-checked API.

## 5. Clerk webhooks and identity synchronisation

Both Clerk applications deliver user lifecycle events to the API, each to its
own endpoint:

| Clerk application | Endpoint                         | Signing secret variable               |
| ----------------- | -------------------------------- | ------------------------------------- |
| Public            | `POST /v1/webhooks/clerk/public` | `CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET` |
| Privileged        | `POST /v1/webhooks/clerk/admin`  | `CLERK_ADMIN_WEBHOOK_SIGNING_SECRET`  |

### Verification

- **The route decides the application.** The endpoint path alone selects the
  Clerk application, its signing secret and its issuer. Nothing in the body,
  headers or payload selects it.
- **Signature check:** Clerk's official `verifyWebhook` from
  `@clerk/backend/webhooks` (Svix / Standard Webhooks) verifies the **raw**
  bytes. Webhook routes use
  `express.raw({ type: "application/json", limit: "256kb" })` and are mounted
  before `express.json`; other routes are unaffected.
- **Replay protection:** deliveries timestamped more than 5 minutes away are
  rejected.
- **No session tokens:** the Svix signature is the only authentication for
  these routes. Clerk's single shared `CLERK_WEBHOOK_SIGNING_SECRET` fallback
  is refused at startup, and the two secrets must differ.
- **Unset secret:** the API still starts (with a warning), but that endpoint
  rejects every delivery with `503 WEBHOOK_NOT_CONFIGURED`. Unsigned events
  are never accepted.

| Response | When                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------- |
| `200`    | `{status:"processed",outcome}`, `{status:"duplicate"}`, or `{status:"ignored"}` (unsupported type) |
| `400`    | Missing or invalid signature, stale timestamp, non-JSON body, unexpected payload shape             |
| `413`    | Body over 256 KB (`PAYLOAD_TOO_LARGE`)                                                             |
| `429`    | Webhook rate limit                                                                                 |
| `503`    | Secret not configured, or processing failed (Clerk retries)                                        |

### Events

Handled: `user.created`, `user.updated`, `user.deleted`. Other types are
acknowledged with `200 ignored`, so that Clerk does not retry them.

- **Bans:** Clerk has no ban event. Banning and unbanning arrive as
  `user.updated` with `banned: true|false`, which sets `banned` and `status`
  (`BANNED`/`ACTIVE`). Banned is not deleted.
- **Locked accounts** (Clerk's temporary lockout after failed sign-ins) are a
  different restriction and are not stored.
- **Deletions:** `user.deleted` carries only `{ id, deleted }`.

### Database (`packages/db`)

- **`external_identities`:**
  - columns: `id` (UUIDv7), `domain` (`PUBLIC`/`ADMIN`), `issuer`, `subject`,
    `primary_email`, `first_name`, `last_name`, `status`, `banned`,
    `deleted_at`, `provider_created_at`, `provider_updated_at`,
    `last_event_at`, timestamps
  - **unique (issuer, subject)**
  - never matched or merged by email: a public account and an admin account
    are always separate rows
  - each row points to exactly one internal user (`user_id`, section 6);
    roles and permissions are in `docs/authorization.md`
- **`clerk_webhook_events`:** the idempotency ledger.
  - **unique (domain, svix_id)**
  - stores the event type, subject, outcome, event time and processing time
  - payloads are **not** stored

### Processing rules

Each delivery runs in **one transaction**:

1. A per-identity advisory lock serialises concurrent deliveries for the same
   (issuer, subject).
2. If the `svix-id` is already in the ledger, the event is acknowledged as
   `duplicate` and nothing is re-applied.
3. The event is applied:
   - **Already deleted:** if the identity has `deleted_at` set, the event is
     ignored (`IGNORED_DELETED`). Deletion is final and Clerk never reuses
     user IDs, so late create/update events cannot resurrect it.
   - **`user.deleted`:** sets `status=DELETED` and `deleted_at` (event time)
     and clears the email and names. The row is kept for attribution and
     history. If the user was never seen, a tombstone row is created.
   - **`user.created` / `user.updated`:** applied only if newer than the
     stored state, ordered by Clerk's `updated_at` and then by the event
     timestamp. Otherwise `IGNORED_STALE`.
4. The ledger row is written in the same transaction.

**Failures:** any error rolls back both the identity change and the ledger
row, and the API returns `503 WEBHOOK_PROCESSING_FAILED` so Clerk retries. An
event is never acknowledged without its effect committed.

**Eventual consistency:** webhooks arrive asynchronously, at least once and
in any order. A user can be signed in before their row exists, so nothing may
assume a row is present at sign-in. Authorization looks the identity up by
(issuer, subject) and treats a missing row as "no authority" (`NOT_SYNCED`).

**Logs** contain the domain, `svix-id`, event type, Clerk user ID and outcome.
They never contain emails, names, payloads, signatures (`svix-signature` is
redacted) or secrets.

### Local delivery with ngrok

Both applications send to the **same API**, so one tunnel is enough:

1. Start the API (`pnpm dev` or `pnpm dev:api`; port 4000). Make sure
   migrations are applied (`pnpm db:deploy`).
2. Run `ngrok http 4000` and note the forwarding URL, e.g.
   `https://<your-subdomain>.ngrok-free.app`. The URL is not a secret and
   plays no part in authentication.
3. **Public** Clerk application dashboard → _Webhooks_ → _Add Endpoint_:
   - URL: `https://<forwarding-host>/v1/webhooks/clerk/public`
   - subscribe to `user.created`, `user.updated`, `user.deleted`
   - create the endpoint
4. **Privileged** Clerk application dashboard → _Webhooks_ → _Add Endpoint_:
   - URL: `https://<forwarding-host>/v1/webhooks/clerk/admin`
   - subscribe to the same three events
5. On each endpoint's page, copy its **Signing Secret** (`whsec_…`) into
   `apps/api/.env`:
   - public → `CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET`
   - privileged → `CLERK_ADMIN_WEBHOOK_SIGNING_SECRET`

   Never paste the same secret into both, and never paste secrets into chats
   or tickets. Restart the API afterwards (watch mode doesn't reload `.env`).

6. Use _Testing → Send example_ on each endpoint, and check _Message Attempts_
   there for the HTTP status.

When the ngrok URL changes (free plans change it on every restart), edit both
endpoint URLs in the dashboards. The signing secrets stay the same. Clerk
retries failed deliveries with backoff for several days, and _Message
Attempts → Resend_ replays one immediately.

**Client IP behind ngrok:** the agent connects from localhost, so with the
default `TRUST_PROXY=false` all tunnelled requests share the loopback IP. That
is harmless for local development.

## 6. Internal identities, the Pastor office and invitations (Phase 3A)

These are internal building blocks. Since Phase 3B, HTTP reaches them only
through the permission-checked administration service. Every route answers
`401` without a privileged token and `403` without the permission. See
[`docs/authorization.md`](authorization.md).

### Identity model

```
Clerk app (issuer) ─┐
                    ├─ external_identities (issuer, subject) ──1:1──▶ users ◀── pastor_appointments
Clerk user (sub) ───┘        (webhook projection)                     (internal principal)   invitations
```

- **`users`** is the internal principal. Content, appointments and accepted
  invitations reference `users.id`, never Clerk IDs.
  - **Domain:** `domain` (PUBLIC/ADMIN) is copied from the identity; a public
    member and a privileged account are always different users.
  - **Names:** `first_name` and `last_name` are synchronised from Clerk by the
    webhooks.
  - **Display name:** `display_name` is application-owned and never written
    from Clerk.
  - **Official name:** `official_first_name` and `official_last_name` (ADMIN
    domain only, both or neither) are set by the church for the Pastor and
    Contributors and never written from Clerk. An invitation carries them, and
    accepting it copies them to the user. They are not sent to Clerk. See
    `docs/authorization.md`, "Official names".
  - **Lifecycle:** `status` is ACTIVE or DEACTIVATED.
- **Creation:** webhook sync creates a new user together with each new
  identity, in the same transaction. Users are never linked by email or
  across domains. Each identity has exactly one user; account linking would
  be a separate, explicit operation, and none exists.
- **Clerk account deletion:**
  - The identity becomes a tombstone without personal data.
  - The user becomes DEACTIVATED but **keeps its names**, so historical
    content stays attributed.
  - A Pastor whose account is deleted has their appointment ended
    (`IDENTITY_DELETED`).
- **Bans** stay on the identity (`status = BANNED`). Authorization requires
  an active user _and_ an active identity. A platform administrator can
  also suspend a user in the app (`users.status = SUSPENDED`).
- **No per-request Clerk calls.** Profiles come only from webhooks, plus
  `pnpm admin:reconcile-invitations` for invitations.

### The Pastor office

**`pastor_appointments`:**

- Status: `PENDING` → `ACTIVE` → `ENDED`, or `PENDING` → `CANCELLED`.
- Rows are never deleted, so former Pastors stay attributed.
- `replaces_appointment_id` records an explicit succession.
- `end_reason` is one of: REPLACED, ENDED_BY_ADMINISTRATOR, IDENTITY_DELETED,
  INVITATION_REVOKED/EXPIRED/FAILED, CONFLICTING_ACTIVE_PASTOR.

**Database invariants (PostgreSQL, not just code):**

- `office_slot` is `ACTIVE`, `PENDING` or NULL, with a **UNIQUE** index. That
  allows at most one active Pastor and at most one pending Pastor invitation,
  even under concurrent transactions.
- A NULL-safe CHECK ties `office_slot` to `status`, so an ACTIVE row cannot
  dodge the unique index.
- A CHECK requires ACTIVE and ENDED rows to name a user and an activation
  time.

**Transitions** run in transactions under a `pastor-office` advisory lock, so
concurrent attempts get a clear error rather than a constraint violation.
The services (internal only) are:

- `appointPastor`: an existing eligible privileged user.
  - `replaceActive` ends the current Pastor in the same transaction.
  - Without it, an active Pastor makes the call fail.
- `endActivePastorAppointment`.
- Invitation-driven activation, described below.

**Eligibility:** an ADMIN-domain user that is ACTIVE, whose identity is
neither banned nor deleted.

A pending invitation is **not** a Pastor. Only `ACTIVE` counts.

### Invitations (Pastor, Contributor)

Invitations are owned by the backend (`invitations` table), sent through the
**privileged** Clerk application (`CLERK_ADMIN_SECRET_KEY` only) with
`redirectUrl = <ADMIN_APP_ORIGIN>/accept-invitation`, and expire after 7 days.

| Status     | Meaning                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| `SENDING`  | Recorded locally; the Clerk call is in flight or its outcome is unknown                                   |
| `PENDING`  | Created at Clerk (`clerk_invitation_id`), awaiting acceptance                                             |
| `ACCEPTED` | Correlated with a verified privileged account (`accepted_user_id`)                                        |
| `EXPIRED`  | Clerk reports it expired                                                                                  |
| `REVOKED`  | Revoked by us (locally first, then at Clerk)                                                              |
| `FAILED`   | `ACCOUNT_EXISTS`, `CLERK_REJECTED`, `CLERK_UNAVAILABLE`, `NOT_CREATED_AT_CLERK` or `CORRELATION_MISMATCH` |

**Outstanding-invitation limits.** `outstanding_key` (UNIQUE, set only while
SENDING or PENDING, enforced by a CHECK) allows **one** outstanding Pastor
invitation and one per Contributor address. A Pastor invitation also reserves
the `PENDING` office slot. It is refused while a Pastor is active, unless it
is created with `replaceActivePastor`, which records the appointment it will
replace.

**Creation order (Clerk and PostgreSQL are not atomic together):**

1. Commit the invitation row (SENDING) and, for a Pastor, the PENDING
   appointment.
2. Check whether the address already has a privileged account. If it does,
   the result is `FAILED / ACCOUNT_EXISTS` and nothing is sent; appoint the
   existing user directly instead.
3. Create the Clerk invitation. Its public metadata carries only
   `{ invitationRef: <row id> }`.
4. Record `clerk_invitation_id` and move to PENDING.

Failure handling:

- **Clerk 4xx:** FAILED, and the pending appointment is cancelled.
- **Timeout or 5xx:** the row stays SENDING.
- **Response lost after Clerk created the invitation:** the row stays
  SENDING.

`reconcile()` then settles SENDING rows. It adopts the Clerk invitation
(found by reference) or, if Clerk has none, marks the row
`FAILED / NOT_CREATED_AT_CLERK`.

**Revocation** is local first. Once a row is REVOKED, no acceptance can be
honoured. The service then revokes at Clerk; a failure there is retried by
reconciliation.

### Acceptance correlation (security-critical)

Clerk sends **no webhook for application invitations**. Clerk does copy an
invitation's public metadata into the new user's public metadata, which only
the backend can write. The API therefore requires **all** of the following
before anything is granted:

1. **A claim.** A signature-verified `user.created`/`user.updated` arrives on
   the **ADMIN** webhook route, and its `public_metadata.invitationRef` names
   an outstanding row. The claim is recorded (`claimed_identity_id`) in the
   sync transaction and grants nothing.
   - The public route never claims.
   - Unknown or closed references are ignored.
   - A second, different account claiming the same row fails it
     (`CORRELATION_MISMATCH`).
2. **Clerk's confirmation.** The privileged Backend API reports **that row's
   `clerk_invitation_id`** as `accepted`. This is checked right after the
   webhook commits, and again by reconciliation if Clerk was unreachable or
   the events arrived out of order.
3. **Consistency.** The claiming identity:
   - has the privileged issuer;
   - is not deleted;
   - has a verified primary email equal to the invited address (a check,
     never the link);
   - belongs to an ACTIVE user.

   Otherwise the result is `FAILED / CORRELATION_MISMATCH`.

4. **Still PENDING,** re-read under the invitation lock: not revoked,
   expired, failed or already consumed.

Then, in one transaction:

- The row becomes ACCEPTED with `accepted_user_id`.
- For a Pastor invitation, the PENDING appointment becomes ACTIVE.
  - It may end only the appointment recorded at creation.
  - If a _different_ Pastor became active meanwhile, nobody is displaced:
    the appointment is CANCELLED (`CONFLICTING_ACTIVE_PASTOR`) and the
    account remains merely accepted.

Duplicate deliveries hit the Svix ledger. Repeated claims by the same
identity are no-ops.

**Lock order:** identity → invitation → pastor office → roles(user) →
super-admin. Logs record invitation
IDs and outcomes, never emails, links or tickets.

### Acceptance page and redirect

- **`ADMIN_APP_ORIGIN`** (API):
  - defaults to `http://localhost:3001` outside production;
  - **required in production**, must use `https`, and must be one of
    `CLERK_ADMIN_AUTHORIZED_PARTIES`.
  - Production never falls back to localhost.
- **Redirect:** Clerk sends invitees to `<origin>/accept-invitation` with
  `__clerk_ticket` and `__clerk_status`.
- **`apps/admin/app/accept-invitation`** is public (the invitee has no account
  yet) and renders:
  - `sign_up` (or no status) with a ticket → Clerk's `<SignUp/>`, which
    consumes the ticket. Afterwards the invitee lands on `/` in the admin
    app.
  - `sign_in` with a ticket → `<SignIn/>`, for an account that already
    exists.
  - `complete` → "already accepted".
  - signed in → asks to sign out first, so a session never absorbs someone
    else's invitation.
  - no ticket → explanation. There is no sign-up form, and the instance stays
    invite-only.
- **Expired, revoked and invalid tickets** are rejected by Clerk itself.
- **Keeping the ticket private:**
  - our code only checks that the ticket is present;
  - `Referrer-Policy: no-referrer` and `Cache-Control: no-store`;
  - the dev server's request log ignores this path.

The root-administrator CLI uses the same redirect.

### Reconciliation

`pnpm admin:reconcile-invitations` (repository root) needs `apps/api/.env`
with the privileged key and issuer. It is idempotent and prints counts only.
It:

- adopts or fails SENDING rows;
- marks revoked and expired rows;
- confirms accepted ones;
- retries Clerk revocations for up to 31 days.

Run it after any reported `unconfirmed` or `retry-pending` result, and
periodically once invitations are in use.

**Required webhook subscription:** the privileged endpoint must receive
`user.created` and `user.updated` (already required by section 5).

## 7. Production considerations

- Run `pnpm db:deploy` before starting the API (identity tables).
- Rate-limit counters are per process: run one API instance, or add a shared
  express-rate-limit store before scaling out.
- Register production webhook endpoints in the production Clerk instances,
  each with its own signing secret.
- Set `ADMIN_APP_ORIGIN` to the production admin origin (https), and list it
  in `CLERK_ADMIN_AUTHORIZED_PARTIES`.
- Run `pnpm admin:reconcile-invitations` periodically while invitations are
  in use.
- Set `TRUST_PROXY` to match the real proxy topology (section 2).
- Use production Clerk instances (`pk_live_`/`sk_live_`), production origins
  in all `*AUTHORIZED_PARTIES` and `CORS_ALLOWED_ORIGINS`, and an HTTPS
  `NEXT_PUBLIC_API_URL`.
- Provide `NEXT_PUBLIC_*` at **build** time for each Next.js app.
- Never put the privileged application's keys in the web app's environment,
  or the reverse.

## 8. Manual verification checklist (requires real credentials)

Prerequisites:

1. Fill in the values from section 3 in `apps/web/.env.local`,
   `apps/admin/.env.local` and `apps/api/.env`.
2. Run `pnpm docker:up` and `pnpm db:deploy`, then `pnpm dev`.
3. Watch the API terminal throughout.

Commands below are for Git Bash; in PowerShell, use `curl.exe` instead of
`curl`.

To get a session token:

1. Open the app (web `:3000` or admin `:3001`) signed in.
2. Open DevTools → Console and run `await window.Clerk.session.getToken()`.
3. Paste the result where the commands below say `$WEB_TOKEN` or
   `$ADMIN_TOKEN` (e.g. `WEB_TOKEN='eyJ…'`).

Tokens expire after about 60 s, so copy a fresh one before each command.
**Never paste tokens into tickets, chats or committed files.**

| #   | Check                       | Steps                                                                                                                                                       | Expected                                                                                                                        |
| --- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1a  | Public sign-up              | `http://localhost:3000/sign-up`, create an account with an address you control                                                                              | Account created; returned signed in                                                                                             |
| 1b  | Public sign-in              | Sign out, then `/sign-in`                                                                                                                                   | Signed in; header shows Account and user button                                                                                 |
| 2   | Public sign-out             | Account page → Sign out                                                                                                                                     | Signed out; header shows Sign in                                                                                                |
| 3   | Public identity endpoint    | `curl -i -H "Authorization: Bearer $WEB_TOKEN" http://localhost:4000/v1/public/identity`                                                                    | `200`, `"domain":"public"`, `issuer` = your public Frontend API URL, `Cache-Control: no-store`                                  |
| 4   | Member account page         | Signed in, open `/account`                                                                                                                                  | The account hub loads your reading progress (no error); DevTools → Network shows the `/v1/public/plans` request returning `200` |
| 5a  | Privileged sign-in          | Run `pnpm admin:invite-root` (section 4) with an address you control; accept the email invitation; sign in at `http://localhost:3001/sign-in`               | Sign-in works; the form has no sign-up link                                                                                     |
| 5b  | No admin sign-up route      | `http://localhost:3001/sign-up`                                                                                                                             | 404                                                                                                                             |
| 5c  | Clerk blocks admin sign-ups | On `http://localhost:3001/sign-in` console: `await window.Clerk.client.signUp.create({ emailAddress: 'probe@example.com', password: 'Probe-Only-12345!' })` | Rejected by Clerk (restricted/invite-only error); no user appears in the dashboard                                              |
| 6   | Admin access                | `http://localhost:3001/`                                                                                                                                    | Admin page; both checks read "Verified by the API: privileged identity user_…"                                                  |
| 7   | Public → admin rejected     | `curl -i -H "Authorization: Bearer $WEB_TOKEN" http://localhost:4000/v1/admin/identity`                                                                     | `401 UNAUTHENTICATED`; API log `reason: jwk-kid-mismatch`                                                                       |
| 8   | Admin → public rejected     | `curl -i -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:4000/v1/public/identity`                                                                  | `401`                                                                                                                           |
| 9a  | Missing token               | `curl -i http://localhost:4000/v1/admin/identity`                                                                                                           | `401`, `WWW-Authenticate: Bearer realm="church-platform"`                                                                       |
| 9b  | Expired token               | Copy a token, wait ≥ 70 s, repeat #3 with it                                                                                                                | `401`; API log `reason: token-expired`                                                                                          |
| 10a | Key fetch and cache         | Restart the API; run #3 three times with fresh tokens                                                                                                       | Exactly **one** `Fetched Clerk signing keys` line with `domain: public`; all `200`                                              |
| 10b | Unknown-kid cooldown        | Make a bogus-kid token (below) and send it 20 times quickly to `/v1/public/identity`                                                                        | All `401` (or `429` once the failure budget is used); **at most one** extra fetch log line                                      |
| 10c | Isolation                   | Do #6, then check the log                                                                                                                                   | A separate `Fetched Clerk signing keys` with `domain: privileged`                                                               |
| 11a | CORS from web               | #4's request in DevTools → Network                                                                                                                          | `Access-Control-Allow-Origin: http://localhost:3000`; no `Allow-Credentials`                                                    |
| 11b | CORS from admin             | #6's browser check                                                                                                                                          | `Access-Control-Allow-Origin: http://localhost:3001`                                                                            |
| 11c | Foreign origin              | `curl -i -H "Origin: https://evil.example" http://localhost:4000/v1/public/identity`                                                                        | No `Access-Control-Allow-Origin` header                                                                                         |
| 12a | Web sign-out protection     | Sign out on web, open `/account`                                                                                                                            | Redirect to `/sign-in`                                                                                                          |
| 12b | Admin sign-out protection   | Sign out on admin, open `http://localhost:3001/`                                                                                                            | Redirect to `/sign-in`                                                                                                          |
| 12c | Old token after sign-out    | Reuse a token copied before sign-out (within 60 s)                                                                                                          | Still `200` until `exp`: session tokens are stateless and short-lived. Then `401`. Expected Clerk behaviour                     |

To make a bogus-kid token for 10b, start from a real token and replace the
`kid` in its header. The signature then no longer matches, so the token is
harmless:

```bash
BOGUS=$(node -e "const [h,p,s]=process.argv[1].split('.');const H=JSON.parse(Buffer.from(h,'base64url'));H.kid='ins_bogus_'+Date.now();console.log(Buffer.from(JSON.stringify(H)).toString('base64url')+'.'+p+'.'+s)" "$WEB_TOKEN")
for i in $(seq 20); do curl -s -o /dev/null -w "%{http_code} " -H "Authorization: Bearer $BOGUS" http://localhost:4000/v1/public/identity; done
```

### Webhook checks (real deliveries from Clerk)

Prerequisites: the ngrok tunnel and both dashboard endpoints from section 5,
both signing secrets in `apps/api/.env`, and the API restarted. To inspect
the projection, run `pnpm --filter @repo/db exec prisma studio` (or query
`external_identities` / `clerk_webhook_events` with psql).

| #   | Check                        | Steps                                                                                                                   | Expected                                                                                                 |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| W1  | Startup                      | Restart the API                                                                                                         | No `Webhook signing secret not set` warning                                                              |
| W2  | Public test event            | Public dashboard → endpoint → _Testing_ → send `user.created` example                                                   | Message Attempts shows `200`; API log `Webhook processed` with `webhook: clerk-public`                   |
| W3  | Admin test event             | Same on the privileged endpoint                                                                                         | `200`; log `webhook: clerk-privileged`; row with `domain = ADMIN`                                        |
| W4  | Public sign-up syncs         | Do #1a                                                                                                                  | A `PUBLIC` row with the public issuer, the new `user_…` subject and the email                            |
| W5  | Admin invitation syncs       | Do #5a                                                                                                                  | An `ADMIN` row, separate from W4 even if you used the same email                                         |
| W6  | Profile update               | Change the first name (user button → Manage account)                                                                    | `first_name` and `provider_updated_at` change; outcome `APPLIED`                                         |
| W7  | Ban and unban                | Dashboard → user → _Ban user_, then _Unban user_                                                                        | `status` BANNED then ACTIVE, `banned` true then false; `deleted_at` stays empty                          |
| W8  | Delete                       | Dashboard → user → _Delete user_                                                                                        | Row kept, `status = DELETED`, `deleted_at` set, email and names empty                                    |
| W9  | Duplicate                    | _Message Attempts_ → _Resend_ an already-successful event                                                               | `200 {"status":"duplicate"}`; no new `clerk_webhook_events` row; identity unchanged                      |
| W10 | Wrong application's endpoint | Temporarily point the **public** endpoint's URL at `…/v1/webhooks/clerk/admin`, send a test event; then restore the URL | `400 INVALID_WEBHOOK_SIGNATURE` in Message Attempts; no row changes; log `signature-verification-failed` |

### Invitation and authorization checks (Phases 3A and 3B)

| #   | Check                      | Expected                                                                                                                                         |
| --- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| I1  | Accept page without ticket | `http://localhost:3001/accept-invitation` shows "No invitation found"; no sign-up form                                                           |
| I2  | Pastor invitation email    | Link leads to `http://localhost:3001/accept-invitation?__clerk_ticket=…`; `<SignUp/>` completes; lands on `/`                                    |
| I3  | Correlation                | After sign-up: invitation ACCEPTED, appointment ACTIVE for the new ADMIN user                                                                    |
| I4  | Revoked link               | Revoked invitation's link is rejected by Clerk; nothing changes in the database                                                                  |
| A1  | SUPER_ADMIN bootstrap      | `pnpm admin:grant-super-admin <your admin user_…>`, confirm; the admin app's Overview lists every permission                                     |
| A2  | Pastor flow                | Pastor page → invite a second test address → accept (I2) → Overview of that account shows PASTOR, no permissions; assign some on the Pastor page |
| A3  | Contributor flow           | As that Pastor (with `contributors.*`): invite, accept, assign `content.submit`; the Contributor's Overview shows it                             |
| A4  | Denials                    | As the Contributor, open `/pastor`, `/users`, `/contributors`: each shows "Not authorized"                                                       |

Also check the API log for the whole session. It must contain no emails,
names, payloads, `svix-signature` values or secrets.

Record the results in `PROGRESS.md`. Phase 2 is complete only when every item
passes.
