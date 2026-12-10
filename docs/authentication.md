# Authentication, rate limiting and real-Clerk verification

Companion to the README. It covers how authentication works, where every
credential goes, what is enforced by Clerk versus by this code, and the manual
checklist that must pass before Phase 2 is complete.

**Phase 2 status:** implemented and covered by automated tests that use
locally generated keys. **Not yet verified against the real Clerk
applications.** That needs the checklist in section 6.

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

Implemented with `express-rate-limit` 8.7.5, in `apps/api/src/http/rate-limit/`.
Limits apply in this order on a protected route:

| Layer                | Applies to                  | Keyed by         | Default     | If store fails  |
| -------------------- | --------------------------- | ---------------- | ----------- | --------------- |
| global               | everything except `/health` | client IP        | 600 / min   | memory fallback |
| public routes        | `/v1/public/*`              | client IP        | 300 / min   | memory fallback |
| admin routes         | `/v1/admin/*`               | client IP        | 120 / min   | **503**         |
| public auth failures | `/v1/public/*`, counts 401s | client IP        | 30 / 15 min | memory fallback |
| admin auth failures  | `/v1/admin/*`, counts 401s  | client IP        | 10 / 15 min | **503**         |
| public identity      | after verification          | issuer + subject | 60 / min    | memory fallback |
| admin identity       | after verification          | issuer + subject | 30 / min    | **503**         |

- **What a limited client gets:** a `429 RATE_LIMITED` response in the
  standard error envelope, with `RateLimit`/`RateLimit-Policy` (IETF draft-8)
  and `Retry-After` headers. 429 responses also carry CORS headers, so
  browsers can read them.
- **Failed-auth limits.** These count only `401` responses. Once exceeded,
  the IP is blocked for the rest of the window, even when it presents a valid
  token.
- **Per-identity limits** come after verification. They stop one user (or one
  administrator) from using up another's quota, even when both reach the API
  from the same IP.
- **Configuration:** all limits are configurable (`RATE_LIMIT_*`), and
  validation refuses admin limits looser than public ones.
- **Clerk's own limits stay in place.** Sign-in and sign-up happen at Clerk,
  and Clerk keeps its own brute-force protection. These limits protect the API.

### Storage

- **`RATE_LIMIT_STORE=postgres`** (default; **required in production**):
  - Counters are stored in the `rate_limit_buckets` table and shared by every
    API instance.
  - Each counted request is one atomic upsert.
  - Keys are SHA-256 hashes, so IPs and subjects are never stored in clear.
  - Expired rows are deleted every 5 minutes.
  - Store calls time out after 1 s.
- **`RATE_LIMIT_STORE=memory`**: per-process counters, for development only.
- **Why Postgres and not Redis.** Postgres is already the only stateful
  dependency. At this platform's scale, one indexed upsert per request is
  cheap, and adding Redis would mean new infrastructure with nothing else to
  use it. Revisit if request volume makes the upsert load noticeable; the
  store interface makes swapping in Redis a local change.
- **If the store is down:**
  - Public routes keep limiting with per-process counters (degraded, still
    limited).
  - Privileged routes **fail closed with `503`**, so they are never
    unthrottled.
  - Failures are logged at most every 30 s per limiter.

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
  issuers are equal, the two secret keys are equal, or the authorized-party
  lists overlap.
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
- the platform-owner bootstrap
- pastor invitations

## 5. Production considerations

- Set `NODE_ENV=production`. The API then requires the Postgres rate-limit
  store. Run `pnpm db:deploy` before starting.
- Set `TRUST_PROXY` to match the real proxy topology (section 2).
- Use production Clerk instances (`pk_live_`/`sk_live_`), production origins
  in all `*AUTHORIZED_PARTIES` and `CORS_ALLOWED_ORIGINS`, and an HTTPS
  `NEXT_PUBLIC_API_URL`.
- Provide `NEXT_PUBLIC_*` at **build** time for each Next.js app.
- Never put the privileged application's keys in the web app's environment,
  or the reverse.

## 6. Manual verification checklist (requires real credentials)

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
| 5a  | Privileged sign-in          | In the privileged Clerk dashboard, invite a user (or _Users → Create user_); accept the invite; sign in at `http://localhost:3001/sign-in`                  | Sign-in works; the form has no sign-up link                                                                 |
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

Record the results in `PROGRESS.md`. Phase 2 is complete only when every item
passes.
