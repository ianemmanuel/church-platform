# Hosted development deployment

How to put the platform online as a **development** environment. Production is
separate and not covered (section 9). Commands are run from the repository root.

**Status:** the configuration is prepared and was rehearsed locally on Linux. The
API (Render, Neon) and both Vercel apps are live; open checks are in `PROGRESS.md`.

## 1. Who hosts what

| Part         | Provider                 | Name                       | Configured by                        |
| ------------ | ------------------------ | -------------------------- | ------------------------------------ |
| Public app   | Vercel Hobby             | `the-fountain-dev`         | `apps/web/vercel.json` + dashboard   |
| Admin app    | Vercel Hobby             | `the-fountain-admin-dev`   | `apps/admin/vercel.json` + dashboard |
| API          | Render Free              | `church-platform-api-dev`  | `render.yaml`                        |
| Cleanup      | Your computer, by hand   | `pnpm hosted`              | `apps/api/.env.hosted`               |
| Database     | Neon Free, PostgreSQL 18 | your choice                | Neon dashboard                       |
| Cover images | Existing Supabase        | bucket `message-media-dev` | `pnpm storage:setup`                 |
| Sign-in      | Existing Clerk dev pair  | public and privileged      | Clerk dashboard                      |

Render Free has no pre-deploy command, Shell or cron jobs. Migrations therefore
run at the end of the build, and terminal commands run from your computer
(section 4.4).

Only the API reaches the database and holds the Supabase secret key. Browsers
upload covers straight to Supabase with a one-time token.

**URLs.** This guide uses these placeholders. Providers may add a suffix when a
name is taken, so always use the address they actually give you, as an **origin**:
`https://`, no path, no trailing slash.

| Placeholder | Expected                                       |
| ----------- | ---------------------------------------------- |
| `<WEB>`     | `https://the-fountain-dev.vercel.app`          |
| `<ADMIN>`   | `https://the-fountain-admin-dev.vercel.app`    |
| `<API>`     | `https://church-platform-api-dev.onrender.com` |

## 2. Before you start

- [x] **Region: Frankfurt.** Neon is in `aws-eu-central-1`, so `render.yaml` uses
      `frankfurt`; choose Frankfurt (`fra1`) for Vercel functions too. Render and
      Neon **cannot change region later**.
- [ ] **Privileged Clerk application is Invite-only** and requires MFA (step 2).
      It was seen in public sign-up mode on 2026-12-24.
- [ ] The branch with this configuration is merged into `main` and pushed. All
      three deployments read `main`.
- [ ] The Vercel Hobby account owner is the author of the commits (Hobby only
      deploys its owner's commits) and the GitHub repository belongs to a personal
      account, not an organization.

## 3. Order of work

Neon → Clerk → Render → bucket → Vercel → correct the URLs → verify. The API
comes before the frontends because `next build` fixes the API address into the
browser code.

### Step 1: Neon database

**Done** for project `church-platform`: the finished direct string is
`DATABASE_URL_UNPOOLED` in the git-ignored root `.env`. To recreate it:

1. Create a project: **PostgreSQL 18**, the chosen region. PostgreSQL 17 and
   older fail: a migration uses the built-in `uuidv7()`.
2. Copy the **direct** connection string (connection pooling off: the host has no
   `-pooler`). One API instance opens at most 10 connections; the smallest
   Neon compute accepts about 105. Prisma migrations need a direct connection.
3. Replace everything after `?` so that it reads:

   ```
   postgresql://<role>:<password>@<endpoint-host>/<database>?sslmode=verify-full&sslaccept=strict
   ```

   **Both parameters are required.** The API's driver obeys `sslmode` and ignores
   `sslaccept`. The Prisma CLI does the opposite: with `sslmode` alone it was seen
   to accept an untrusted certificate and a wrong host name.

Create no tables. The first Render deploy applies the 18 migrations. Never copy
the local database here.

### Step 2: Clerk (both existing development instances)

1. **Privileged** application: _Access mode_ → **Invite-only**; _Multi-factor_ →
   enable a method and **Require multi-factor authentication**. Do this before
   the admin app is online. **Public** application: leave it **Open**.
2. In **each** application: _Webhooks_ → _Add Endpoint_, subscribed to
   `user.created`, `user.updated` and `user.deleted`:

   | Application | Endpoint URL                     | Its signing secret goes to            |
   | ----------- | -------------------------------- | ------------------------------------- |
   | Public      | `<API>/v1/webhooks/clerk/public` | `CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET` |
   | Privileged  | `<API>/v1/webhooks/clerk/admin`  | `CLERK_ADMIN_WEBHOOK_SIGNING_SECRET`  |

   **Add** endpoints; keep the ones used for local development. Every endpoint
   has its own secret, and the API refuses to start if the two are equal.
   Deliveries fail until the API is online; Clerk retries them. If Render assigns
   another address, edit the endpoint URL: the secret stays the same.

### Step 3: Render API

1. _New → Blueprint_, select the repository and `main`. Render reads
   `render.yaml` and lists one **Free** web service. Stop if it lists anything
   else.
2. Enter the values it asks for (section 4.3), using the expected `<WEB>` and
   `<ADMIN>`. Render asks **only once**; later changes are made in the service's
   _Environment_ page.
3. Deploy. The order is build → `pnpm db:deploy` (still in the build) → start →
   health check. If the migration fails, the new version does not start.
4. Check `<API>/health/ready`: `200` means the database is reachable.

### Step 4: Supabase bucket

Create `apps/api/.env.hosted` (section 4.4), then on your computer:

```bash
pnpm hosted src/cli/storage-setup.ts   # must name the bucket message-media-dev
```

It creates the bucket as private, 5 MiB, JPEG/PNG/WebP only, and never empties or
deletes one. Do not use the local bucket `message-media` here: each database
cleans up only what it knows about, so shared files could be removed while the
other environment still shows them.

### Step 5: Two Vercel projects

Import the same repository **twice**. Set everything before the first deploy.

| Setting                  | Public app                           | Admin app                            |
| ------------------------ | ------------------------------------ | ------------------------------------ |
| Project name             | `the-fountain-dev`                   | `the-fountain-admin-dev`             |
| Root Directory           | `apps/web`                           | `apps/admin`                         |
| Files outside the root   | included (default)                   | included (default)                   |
| Framework preset         | Next.js                              | Next.js                              |
| Install command          | default (`pnpm install`)             | default                              |
| Build command            | default (`turbo run build`)          | default                              |
| Output directory         | default                              | default                              |
| Node.js version          | **24.x**                             | **24.x**                             |
| Function region          | nearest to Render                    | the same                             |
| Production branch        | `main`                               | `main`                               |
| Skip unaffected projects | on (default)                         | on (default)                         |
| Environment variables    | section 4.1, scope _Production_ only | section 4.2, scope _Production_ only |

- **Previews are off** in each app's `vercel.json`: `"**": false, "main": true`.
  It must be `**`: a single `*` does not match names such as `feature/x`. A
  preview would fail anyway, because its address is not an authorized origin.
- **Node:** Vercel reads the nearest `package.json`, which is the app's, not the
  root one. So `apps/web` and `apps/admin` repeat `"node": "24.x"`.
- No `turbo prune`, standalone output, Docker or custom build step is needed.

**What rebuilds when a package changes** (from the Turborepo graph):

| Changed                                                  | Web | Admin | API |
| -------------------------------------------------------- | --- | ----- | --- |
| `packages/types`, `packages/content`                     | yes | yes   | yes |
| `packages/ui`                                            | yes | yes   | no  |
| `packages/db`                                            | no  | no    | yes |
| `packages/config` (lint rules, frontend headers)         | yes | yes   | no  |
| `packages/tsconfig`, lockfile, root `package.json`, etc. | yes | yes   | yes |

For Render this is the `buildFilter` list in `render.yaml`. Add a path there when
the API gains a new workspace dependency.

### Step 6: Correct the URLs

Compare the real addresses with the values entered earlier. If any differs:

- `<WEB>` or `<ADMIN>`: update the origins in the Render API service (section
  4.3) and in `apps/api/.env.hosted`. Update `SITE_URL` and `CLERK_AUTHORIZED_PARTIES` in
  Vercel.
- `<API>`: update `NEXT_PUBLIC_API_URL` in both Vercel projects and both Clerk
  endpoint URLs.

**Redeploy** after changing a Vercel variable; existing deployments keep the old
value.

### Step 7: First administrator

Accounts exist in this database only after a webhook has delivered them. Clerk
does not send old users to a new endpoint.

1. In the **privileged** Clerk application, edit the owner's existing user (for
   example the first name). That sends `user.updated`, which creates the account.
   Check for a `200` under _Webhooks → Message Attempts_. If the application has
   no users at all, run `pnpm hosted src/cli/invite-root-admin.ts` instead.
2. On your computer:

   ```bash
   pnpm hosted src/cli/grant-super-admin.ts
   ```

   It shows the account and asks for the Clerk user ID again before it writes.

3. Sign in at `<ADMIN>`. Invite the Pastor and Contributors from there.

### Step 8: Run the cleanup once

```bash
pnpm hosted src/cli/engagement-cleanup.ts
pnpm hosted src/cli/storage-cleanup.ts
```

Expect `Removed 0 expired deduplication rows.`,
`Cleanup finished:` with all counts `0`, and a successful exit. Nothing
runs this for you: repeat it now and then (section 6, "Cleanup").

### Step 9: Check `TRUST_PROXY`

`TRUST_PROXY=2` counts Cloudflare's edge and Render's proxy. Render does not
document the number. With `1` (measured 2027-01-02) the API saw a handful of
rotating Cloudflare addresses instead of the visitor's.

- **Too low** fails safe: nobody can forge an address, but **all visitors share
  one limit**. Ten bad tokens from anyone then block every administrator's
  sign-in to the API for 15 minutes.
- **Too high** is unsafe: visitors can choose their own address and escape the
  limits.

The rate-limit header carries a hash of the address the API sees:

```bash
curl -si <API>/v1/content/messages | grep -i '^ratelimit-policy'
curl -si -H 'X-Forwarded-For: 9.9.9.9' <API>/v1/content/messages | grep -i '^ratelimit-policy'
```

Compare the `pk=:…:` part, several times each. A value that changes between
identical requests means too low:

| Test                                          | Correct       | If not                               |
| --------------------------------------------- | ------------- | ------------------------------------ |
| Two different networks (home and mobile data) | **different** | Raise `TRUST_PROXY` by 1, test again |
| Same network, with and without the header     | **the same**  | Too high: lower it at once           |

Run both tests after every change. When the value is settled, change it in
`render.yaml` too, or the next Blueprint sync restores the old one.

## 4. Environment variables

**Never** put values in the repository, a ticket or a chat. "Secret" values go
only into the provider's dashboard, as Vercel type _Secret_. "Public" values reach
every visitor's browser. "Build" means a change needs a new build.

Clerk values come from _API keys_ of the named application
([credential map](authentication.md#3-credentials-which-clerk-application-supplies-what)).

### 4.1 Vercel: public app (PUBLIC Clerk application only)

| Variable                                          | Kind       | When            | Value or source                                                          |
| ------------------------------------------------- | ---------- | --------------- | ------------------------------------------------------------------------ |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`               | Public     | Build           | Publishable key, `pk_test_…`                                             |
| `CLERK_SECRET_KEY`                                | **Secret** | Runtime         | Secret key, `sk_test_…`                                                  |
| `CLERK_AUTHORIZED_PARTIES`                        | Server     | Runtime         | Exactly `<WEB>`                                                          |
| `NEXT_PUBLIC_API_URL`                             | Public     | Build           | `<API>`                                                                  |
| `SITE_URL`                                        | Server     | Build + runtime | `<WEB>`; canonical links and sitemap                                     |
| `NEXT_PUBLIC_CLERK_KEYLESS_DISABLED`              | Public     | Build           | `true`                                                                   |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`                   | Public     | Build           | `/sign-in`                                                               |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL`                   | Public     | Build           | `/sign-up`                                                               |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | Public     | Build           | `/`                                                                      |
| `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | Public     | Build           | `/`                                                                      |
| `ENABLE_EXPERIMENTAL_COREPACK`                    | Setting    | Build           | `1`; makes Vercel use the pnpm version pinned in the root `package.json` |

### 4.2 Vercel: admin app (PRIVILEGED Clerk application only)

| Variable                                          | Kind       | When    | Value or source                                               |
| ------------------------------------------------- | ---------- | ------- | ------------------------------------------------------------- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`               | Public     | Build   | Publishable key, `pk_test_…`                                  |
| `CLERK_SECRET_KEY`                                | **Secret** | Runtime | Secret key, `sk_test_…`                                       |
| `CLERK_AUTHORIZED_PARTIES`                        | Server     | Runtime | Exactly `<ADMIN>`                                             |
| `NEXT_PUBLIC_API_URL`                             | Public     | Build   | `<API>`                                                       |
| `NEXT_PUBLIC_CLERK_KEYLESS_DISABLED`              | Public     | Build   | `true`                                                        |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`                   | Public     | Build   | `/sign-in`                                                    |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | Public     | Build   | `/`                                                           |
| `NEXT_PUBLIC_SUPABASE_URL`                        | Public     | Build   | Project URL, `https://<ref>.supabase.co`                      |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                   | Public     | Build   | **Publishable** key, `sb_publishable_…`. Never the secret key |
| `ENABLE_EXPERIMENTAL_COREPACK`                    | Setting    | Build   | `1`                                                           |

There is no sign-up URL: administrators only join by invitation.

### 4.3 Render: API

All are read at **runtime**; the build needs none. "Asked" means Render prompts
for it; "File" means the value is in `render.yaml`.

| Variable                               | Kind       | Set by | Value or source                                                       |
| -------------------------------------- | ---------- | ------ | --------------------------------------------------------------------- |
| `DATABASE_URL`                         | **Secret** | Asked  | Neon direct string from step 1. Also used by `pnpm db:deploy`         |
| `CORS_ALLOWED_ORIGINS`                 | Server     | Asked  | `<WEB>,<ADMIN>`                                                       |
| `ADMIN_APP_ORIGIN`                     | Server     | Asked  | `<ADMIN>`; must also be in `CLERK_ADMIN_AUTHORIZED_PARTIES`           |
| `CLERK_PUBLIC_ISSUER`                  | Server     | Asked  | Public app's Frontend API URL, `https://….clerk.accounts.dev`         |
| `CLERK_PUBLIC_SECRET_KEY`              | **Secret** | Asked  | Same key as in the public Vercel project                              |
| `CLERK_PUBLIC_AUTHORIZED_PARTIES`      | Server     | Asked  | `<WEB>` only                                                          |
| `CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET`  | **Secret** | Asked  | The new public endpoint, `whsec_…`                                    |
| `CLERK_ADMIN_ISSUER`                   | Server     | Asked  | Privileged app's Frontend API URL                                     |
| `CLERK_ADMIN_SECRET_KEY`               | **Secret** | Asked  | Same key as in the admin Vercel project                               |
| `CLERK_ADMIN_AUTHORIZED_PARTIES`       | Server     | Asked  | `<ADMIN>` only; the two lists may not overlap                         |
| `CLERK_ADMIN_WEBHOOK_SIGNING_SECRET`   | **Secret** | Asked  | The new privileged endpoint, `whsec_…`                                |
| `SUPABASE_URL`                         | Server     | Asked  | Project URL, the same project as in the admin app                     |
| `SUPABASE_SERVICE_ROLE_KEY`            | **Secret** | Asked  | **Secret** key, `sb_secret_…` (legacy keys are being retired in 2027) |
| `SUPABASE_STORAGE_BUCKET`              | Server     | File   | `message-media-dev`                                                   |
| `TRUST_PROXY`                          | Server     | File   | `2`; verify in step 9                                                 |
| `RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE` | Server     | File   | `60`; the admin overview makes about 7 requests per view              |
| `NODE_ENV`, `PORT`                     | Server     | Render | `production`, `10000`. **Do not set them yourself**                   |

`NODE_ENV=production` is right even here: it requires an `https` admin origin and
keeps logs as JSON.

Optional; leave unset unless there is a reason:

| Variable                                         | Default   | Note                                                 |
| ------------------------------------------------ | --------- | ---------------------------------------------------- |
| `HOST`                                           | `0.0.0.0` | Correct for Render                                   |
| `LOG_LEVEL`                                      | `info`    |                                                      |
| `DATABASE_POOL_MAX`                              | `10`      | The driver's default                                 |
| `SHUTDOWN_TIMEOUT_MS`                            | `10000`   | Keep below Render's 30 s                             |
| `MEDIA_SIGNED_READ_TTL_SECONDS`                  | `21600`   | Section 6, "Covers"                                  |
| `CLERK_PUBLIC_JWT_KEY`, `CLERK_ADMIN_JWT_KEY`    | unset     | Leave blank so that Clerk can rotate its keys        |
| `RATE_LIMIT_GLOBAL_PER_MINUTE`                   | `600`     | Per address                                          |
| `RATE_LIMIT_CONTENT_PER_MINUTE`                  | `600`     | Per address; Vercel's servers count as visitors      |
| `RATE_LIMIT_PUBLIC_PER_MINUTE`                   | `300`     | Per address                                          |
| `RATE_LIMIT_ADMIN_PER_MINUTE`                    | `120`     | Per address; may not exceed the public limit         |
| `RATE_LIMIT_PUBLIC_AUTH_FAILURES_PER_15_MINUTES` | `30`      | Per address                                          |
| `RATE_LIMIT_ADMIN_AUTH_FAILURES_PER_15_MINUTES`  | `10`      | Per address; may not exceed the public limit         |
| `RATE_LIMIT_PUBLIC_IDENTITY_PER_MINUTE`          | `60`      | Per account; the admin value above may not exceed it |
| `RATE_LIMIT_WEBHOOK_PER_MINUTE`                  | `300`     | Per address and endpoint                             |
| `RATE_LIMIT_MEMBER_WRITE_PER_MINUTE`             | `30`      | Per account                                          |
| `RATE_LIMIT_COMMENT_WRITE_PER_MINUTE`            | `10`      | Per account                                          |
| `RATE_LIMIT_DIRECTORY_READ_PER_MINUTE`           | `20`      | Per account                                          |
| `RATE_LIMIT_ENGAGEMENT_PER_MINUTE`               | `120`     | Per address                                          |

Never set `CLERK_WEBHOOK_SIGNING_SECRET`: the API refuses to start with it.

### 4.4 Your computer: `apps/api/.env.hosted`

Create this file yourself. Git ignores it. It holds the **same values as the
Render API service** for:

`DATABASE_URL`, `ADMIN_APP_ORIGIN`, `CLERK_PUBLIC_ISSUER`,
`CLERK_PUBLIC_SECRET_KEY`, `CLERK_PUBLIC_AUTHORIZED_PARTIES`, `CLERK_ADMIN_ISSUER`,
`CLERK_ADMIN_SECRET_KEY`, `CLERK_ADMIN_AUTHORIZED_PARTIES`, `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, plus these two lines:

```
NODE_ENV=production
SUPABASE_STORAGE_BUCKET=message-media-dev
```

`pnpm hosted <file>` runs one command from `apps/api/src/cli` with this file only;
it never reads the local `.env`. The bucket line matters: without it the command
would use the local bucket's name.

### 4.5 Node and pnpm

| Where       | Node 24 comes from                                        | pnpm 11.25.0 comes from                               |
| ----------- | --------------------------------------------------------- | ----------------------------------------------------- |
| Render      | `.nvmrc`. Do not set `NODE_VERSION`: it would override it | `packageManager`, through `corepack enable`           |
| Vercel      | `engines.node` in `apps/web` and `apps/admin`             | `packageManager`, with `ENABLE_EXPERIMENTAL_COREPACK` |
| Development | `.nvmrc`                                                  | `packageManager`                                      |

## 5. Verify the hosted application

| Check                                                | Expected                                         |
| ---------------------------------------------------- | ------------------------------------------------ |
| `<API>/health` and `<API>/health/ready`              | `200` for both                                   |
| `<API>/v1/admin/me` without a token                  | `401`                                            |
| `<WEB>`, `/sermons`, `/robots.txt`                   | Pages load; empty states, no error page          |
| Sign up at `<WEB>`, then open `/account`             | Works after the webhook arrives (`200` in Clerk) |
| Sign up with a new address at `<ADMIN>`              | Impossible                                       |
| Sign in at `<ADMIN>` as the owner                    | MFA, then the overview                           |
| Upload a cover, publish a sermon, open it at `<WEB>` | Preview, then the public page with its cover     |
| Supabase dashboard                                   | The file is in `message-media-dev`               |
| Browser console on both apps                         | No CORS errors                                   |
| Invite a test Contributor                            | The link opens `<ADMIN>/accept-invitation`       |
| Push a commit to another branch                      | No deployment at Vercel or Render                |
| Render build log; Vercel build log                   | Node 24 and pnpm 11.25.0                         |
| `TRUST_PROXY`                                        | Step 9, both tests                               |

Also run the real-Clerk checklist in [`authentication.md`](authentication.md) §8,
with `<WEB>`, `<ADMIN>` and `<API>` in place of the localhost addresses.

## 6. How it behaves

- **Deploys:** the old API instance keeps serving until the new one is healthy,
  then receives `SIGTERM` and finishes its requests within 10 s. For about a
  minute both run, with separate rate-limit counters.
- **Migrations run before the new version starts,** while the old one still
  serves. Each migration must therefore work with the previous version too:
  add first, remove in a later deploy. Rolling Render back does **not** undo a
  migration.
- **Rate limits** are kept in memory. Never raise `numInstances` without adding a
  shared store first ([`authentication.md`](authentication.md) §2).
- **Neon Free** sleeps after 5 idle minutes and wakes in under a second. It allows
  100 compute hours a month (about 400 hours awake at the smallest size), 1 GB
  of storage and 5 GB of transfer. When compute or transfer runs out, the database
  stops until the next month; no data is lost. Never point a monitor at
  `/health/ready`. Restore reaches back only 6 hours, so export anything you
  want to keep with `pg_dump`.
- **Supabase Free** pauses a project after about 7 days of low database activity.
  This app uses only Storage, so that can happen. Restore it in the dashboard.
- **Covers** use signed links that last 6 hours. After a quiet spell the first
  visitor may get a cached page with expired links; a reload fixes it. A longer
  `MEDIA_SIGNED_READ_TTL_SECONDS` avoids this, but an unpublished image also stays
  reachable for longer.
- **Cleanup** runs only when you run step 8. Until then abandoned uploads stay in
  the bucket and the anonymous counting fingerprints stay in the database, longer
  than the two days the draft privacy page states. Fine for testing, not for real
  visitors.
- **Render Free** sleeps after 15 minutes without a request and takes about a
  minute to wake. The public app waits 10 s for the API, so the first page after a
  quiet spell can show an error: open `<API>/health`, wait, then reload. Clerk
  retries webhooks that arrive meanwhile. A restart also resets the rate-limit
  counters. The plan includes 750 hours a month for the whole workspace.
- **Upgrading Render later:** set a paid `plan`, move `pnpm db:deploy` from the
  build to `preDeployCommand`, and add a daily cron job for the cleanup.
- **Shared Clerk instances:** local and hosted development use the same accounts.
  Deleting a user in Clerk deletes that person's data in **both** databases.

## 7. Troubleshooting

| Symptom                                                | Likely cause and fix                                                                                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render build: `corepack` fails or a wrong pnpm version | Use `npm install -g pnpm@11.25.0` instead of `corepack enable` in the build command                                                                     |
| Build: `function uuidv7() does not exist`              | The database is not PostgreSQL 18. Create a new Neon project                                                                                            |
| Build: `P1011`                                         | Certificate refused. Check the host name; do not remove `sslaccept=strict`                                                                              |
| Build: `P1002`, or a timeout on an advisory lock       | A `-pooler` host is configured. Use the direct one                                                                                                      |
| API stops: `Invalid environment configuration`         | The log names each wrong variable, never its value. Usual causes: a trailing slash in an origin, or equal webhook secrets                               |
| `next build` succeeds but every page is `500`          | A server variable is missing in Vercel's _Production_ scope; see the function log                                                                       |
| Browser: CORS error                                    | `CORS_ALLOWED_ORIGINS` differs from the address bar (a per-deployment Vercel address is not the project address)                                        |
| Signed in, but the API answers `401`                   | `CLERK_*_AUTHORIZED_PARTIES` or `CLERK_*_ISSUER` does not match, or MFA is not finished                                                                 |
| Everyone gets `429`                                    | `TRUST_PROXY` is too low: step 9                                                                                                                        |
| Admin app stays on "being set up"                      | The privileged webhook has not arrived: check _Message Attempts_                                                                                        |
| Webhook answers `400` / `503`                          | Wrong endpoint's secret / secret not set, or the database is unavailable                                                                                |
| Upload fails in the browser                            | Bucket missing (step 4), or the admin app and API use different Supabase projects. A CORS error is unexpected: report it, do not make the bucket public |
| Vercel does not deploy a push to `main`                | The project was not affected, or the commit author is not the Hobby account owner                                                                       |

## 8. Safe handling of secrets

- Hosted values on your computer live only in `apps/api/.env.hosted`, which Git
  ignores. Never put them into the local `.env` files, or the reverse.
- `pnpm hosted …` changes the **hosted** database and bucket. The normal
  `pnpm admin:…` and `pnpm storage:…` commands use the local ones.
- Public and privileged Clerk keys never meet in one frontend project.
- To replace a leaked secret: create the new one at its provider, update every
  service in section 4 that uses it, redeploy, then revoke the old one.

## 9. Keeping development and production apart

Production later gets its **own** Vercel projects, Render service, Neon project,
Supabase project and Clerk **production** instances (which need a domain you own).
Give everything here the suffix `-dev`, and never reuse a database, bucket, key
or webhook secret. Deploy production from its own protected branch, so that a
merge into `main` cannot reach it.
