# Authentication, rate limiting, Clerk webhooks and real-Clerk verification

Companion to the README. It covers how authentication works, where every
credential goes, what is enforced by Clerk versus by this code, and the manual
checklist that must pass before Phase 2 is complete.

**Phase 2 status:** implemented and covered by automated tests that use
locally generated keys. **Not yet verified against the real Clerk
applications.** That needs the checklist in section 7.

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
  as a global identifier. No internal user records exist yet (Phase 3).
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
  returns only identity facts. Nothing else is granted until Phase 3 adds
  roles and permissions.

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
- **Failed-auth limits.** These count only `401` responses. Once exceeded,
  the IP is blocked for the rest of the window, even when it presents a valid
  token.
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
- **Server-side Next.js calls** (e.g. the `/account` page) reach the API from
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

- `apps/admin` has no `/sign-up` route (404), and `<SignIn withSignUp={false}>`
  hides the sign-up link.
- Every admin page requires a session (`auth.protect()`, lint-enforced).
- `/v1/admin/*` accepts only privileged-application tokens and refuses
  impersonated sessions.

**Not sufficient on its own:** hiding the sign-up page. Anyone can call
Clerk's sign-up API with the publishable key, so the dashboard setting is
what actually prevents account creation. Checklist item 5c verifies it.

**Not enforced yet (Phase 3):**

- what an authenticated privileged account may do
- internal user records
- platform-owner authority (the Clerk invitation for the first administrator
  exists; see below)
- pastor invitations

### Inviting the first (root) administrator

From the repository root:

```bash
pnpm admin:invite-root
```

- **Requires** a valid `apps/api/.env`. The command loads the API's normal
  configuration checks, and uses **only `CLERK_ADMIN_SECRET_KEY`**, the
  privileged application's secret key. The public key is never used.
- **No database or running API needed.** This is a terminal command; there is
  no HTTP endpoint for it.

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
     administrators are invited by an authorized administrator (Phase 3).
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

**Completing the invitation.** The invitee opens the email link and finishes
creating the account. The admin app deliberately has no sign-up page, so
Clerk's hosted Account Portal handles the ticket. The invitee then signs in at
the admin app's `/sign-in`. With the admin webhook configured, the
`user.created` event creates an `ADMIN` row in `external_identities`.

To revoke or resend, use the privileged dashboard → _Users → Invitations_.
Clerk refuses a second invitation to the same address.

**What it does not do:** grant authority. There is no role system yet, nothing
is written to Clerk metadata (metadata is never a source of permissions), and
nothing is linked by email.

### Platform-owner authority and pastor invitations (Phase 3 dependency)

**Platform-owner authority (`PLATFORM_OWNER`).** Today, every signed-in
privileged account is only authenticated. Phase 3 should grant this authority
in a separate step:

- Run an explicit, server-side, one-time command once the root
  administrator's `ADMIN` row exists.
- The operator selects that row by **(issuer, subject)**, never by email, and
  the step creates the internal user and the grant.
- The command should refuse if an owner already exists, and should be
  audited.

**Pastor invitations from the admin UI.** These need, in order:

1. Internal users mapped from `external_identities`.
2. Roles `PLATFORM_OWNER` and `PASTOR`, kept separate, with permissions
   checked by Express.
3. The owner bootstrap above.
4. An audit log.
5. An authenticated `POST /v1/admin/invitations` that:
   - requires a permission such as `invitations:create`;
   - is rate-limited and audited;
   - sends the invitation through the privileged application;
   - records the **intended** role server-side, as a pending grant keyed to
     the invitation ID.
6. When the invitee's account appears, the API grants the pending role.
   - The link is the invitation ID (Clerk's `user.created` carries no
     invitation ID, so this needs a lookup of the accepted invitation, or a
     confirm step by the owner).
   - It is never made by matching email alone.
7. The admin UI form.

A pastor invited this way gets `PASTOR`, never `PLATFORM_OWNER`. None of this
is needed for the root-administrator command, which works today.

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
  - not an internal user record: no roles or permissions (Phase 3)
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
assume a row is present at sign-in. Phase 3 must handle that, for example by
looking the identity up by (issuer, subject) and tolerating its absence.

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

## 6. Production considerations

- Run `pnpm db:deploy` before starting the API (identity tables).
- Rate-limit counters are per process: run one API instance, or add a shared
  express-rate-limit store before scaling out.
- Register production webhook endpoints in the production Clerk instances,
  each with its own signing secret.
- Set `TRUST_PROXY` to match the real proxy topology (section 2).
- Use production Clerk instances (`pk_live_`/`sk_live_`), production origins
  in all `*AUTHORIZED_PARTIES` and `CORS_ALLOWED_ORIGINS`, and an HTTPS
  `NEXT_PUBLIC_API_URL`.
- Provide `NEXT_PUBLIC_*` at **build** time for each Next.js app.
- Never put the privileged application's keys in the web app's environment,
  or the reverse.

## 7. Manual verification checklist (requires real credentials)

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

| #   | Check                       | Steps                                                                                                                                                       | Expected                                                                                                    |
| --- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1a  | Public sign-up              | `http://localhost:3000/sign-up`, create an account with an address you control                                                                              | Account created; returned signed in                                                                         |
| 1b  | Public sign-in              | Sign out, then `/sign-in`                                                                                                                                   | Signed in; header shows Account and user button                                                             |
| 2   | Public sign-out             | Account page → Sign out                                                                                                                                     | Signed out; header shows Sign in                                                                            |
| 3   | Public identity endpoint    | `curl -i -H "Authorization: Bearer $WEB_TOKEN" http://localhost:4000/v1/public/identity`                                                                    | `200`, `"domain":"public"`, `issuer` = your public Frontend API URL, `Cache-Control: no-store`              |
| 4   | Member account page         | Signed in, open `/account`; click **Verify from the browser**                                                                                               | Both lines read "Verified by the API: public identity user_…"                                               |
| 5a  | Privileged sign-in          | Run `pnpm admin:invite-root` (section 4) with an address you control; accept the email invitation; sign in at `http://localhost:3001/sign-in`               | Sign-in works; the form has no sign-up link                                                                 |
| 5b  | No admin sign-up route      | `http://localhost:3001/sign-up`                                                                                                                             | 404                                                                                                         |
| 5c  | Clerk blocks admin sign-ups | On `http://localhost:3001/sign-in` console: `await window.Clerk.client.signUp.create({ emailAddress: 'probe@example.com', password: 'Probe-Only-12345!' })` | Rejected by Clerk (restricted/invite-only error); no user appears in the dashboard                          |
| 6   | Admin access                | `http://localhost:3001/`                                                                                                                                    | Admin page; both checks read "Verified by the API: privileged identity user_…"                              |
| 7   | Public → admin rejected     | `curl -i -H "Authorization: Bearer $WEB_TOKEN" http://localhost:4000/v1/admin/identity`                                                                     | `401 UNAUTHENTICATED`; API log `reason: jwk-kid-mismatch`                                                   |
| 8   | Admin → public rejected     | `curl -i -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:4000/v1/public/identity`                                                                  | `401`                                                                                                       |
| 9a  | Missing token               | `curl -i http://localhost:4000/v1/admin/identity`                                                                                                           | `401`, `WWW-Authenticate: Bearer realm="church-platform"`                                                   |
| 9b  | Expired token               | Copy a token, wait ≥ 70 s, repeat #3 with it                                                                                                                | `401`; API log `reason: token-expired`                                                                      |
| 10a | Key fetch and cache         | Restart the API; run #3 three times with fresh tokens                                                                                                       | Exactly **one** `Fetched Clerk signing keys` line with `domain: public`; all `200`                          |
| 10b | Unknown-kid cooldown        | Make a bogus-kid token (below) and send it 20 times quickly to `/v1/public/identity`                                                                        | All `401` (or `429` once the failure budget is used); **at most one** extra fetch log line                  |
| 10c | Isolation                   | Do #6, then check the log                                                                                                                                   | A separate `Fetched Clerk signing keys` with `domain: privileged`                                           |
| 11a | CORS from web               | #4's browser check succeeds; DevTools → Network → the `identity` request                                                                                    | `Access-Control-Allow-Origin: http://localhost:3000`; no `Allow-Credentials`                                |
| 11b | CORS from admin             | #6's browser check                                                                                                                                          | `Access-Control-Allow-Origin: http://localhost:3001`                                                        |
| 11c | Foreign origin              | `curl -i -H "Origin: https://evil.example" http://localhost:4000/v1/public/identity`                                                                        | No `Access-Control-Allow-Origin` header                                                                     |
| 12a | Web sign-out protection     | Sign out on web, open `/account`                                                                                                                            | Redirect to `/sign-in`                                                                                      |
| 12b | Admin sign-out protection   | Sign out on admin, open `http://localhost:3001/`                                                                                                            | Redirect to `/sign-in`                                                                                      |
| 12c | Old token after sign-out    | Reuse a token copied before sign-out (within 60 s)                                                                                                          | Still `200` until `exp`: session tokens are stateless and short-lived. Then `401`. Expected Clerk behaviour |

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

Also check the API log for the whole session. It must contain no emails,
names, payloads, `svix-signature` values or secrets.

Record the results in `PROGRESS.md`. Phase 2 is complete only when every item
passes.
