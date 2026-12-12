# Content platform: sermons, editorial workflow, media

Phase 4. Messages (sermons) with Scripture references and topics, an editorial
workflow, cover images in Supabase Storage, and public reading. Authorization
rules are in `docs/authorization.md`; this file covers everything content.

## 1. Model

| Table                          | Purpose                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `messages`                     | The editable **working copy**, its workflow status, version, and a pointer (`live_revision_id`) to what is public.    |
| `message_revisions`            | **Immutable** snapshots created by publishing. The public site reads only these. A trigger refuses UPDATE and DELETE. |
| `message_scripture_references` | Working-copy references (book, chapter, optional verse range), CHECK-constrained.                                     |
| `topics`, `message_topics`     | Topics, created on demand from their names.                                                                           |
| `message_reviews`              | Review decisions and notes (workflow record, **not** an audit log).                                                   |
| `media_uploads`                | One row per upload intent: canonical identity (provider, bucket, object path), state, verified facts.                 |

Shared rules live in `packages/content` (`@repo/content`): the 66 Bible books
(USFM ids, chapter counts), Scripture reference validation and formatting, the
Markdown subset, slugs and topic names. The API, admin app and public app use
the same code. Wire contracts are in `packages/types/src/content.ts`.

The migration is `20261212100000_content_platform`. PostgreSQL enforces the
important invariants itself (slug format, workflow consistency such as "PUBLISHED
implies a live revision", Scripture bounds, media path/MIME/size, revision
immutability) so a bug in application code cannot store an impossible state.

## 2. Workflow

```
DRAFT ──submit──▶ SUBMITTED ──approve──▶ APPROVED ──publish──▶ PUBLISHED
  ▲                  │   ▲                                        │
  └────withdraw──────┘   └──── submit ◀──── CHANGES_REQUESTED     │ unpublish
                         requestChanges ───────▶ ┘                ▼
                                                      UNPUBLISHED ──publish──▶
any non-archived ──archive──▶ ARCHIVED ──restore──▶ DRAFT
```

| Action           | Needs                                 | From                          |
| ---------------- | ------------------------------------- | ----------------------------- |
| `submit`         | the author, `content.submit`          | DRAFT, CHANGES_REQUESTED      |
| `withdraw`       | the author, `content.submit`          | SUBMITTED                     |
| `requestChanges` | `content.review` (a note is required) | SUBMITTED                     |
| `approve`        | `content.review`                      | SUBMITTED                     |
| `publish`        | `content.publish`                     | APPROVED, UNPUBLISHED         |
| `unpublish`      | `content.publish`                     | anything with a live revision |
| `archive`        | `content.publish`                     | any non-archived status       |
| `restore`        | `content.publish`                     | ARCHIVED (returns to DRAFT)   |

The table is code in `apps/api/src/content/workflow.ts` and is the only
definition. The API returns `actions` (what the caller may do now) and `canEdit`
with every message; the admin UI draws buttons from those and decides nothing.

**Editing**

- Allowed in every status except SUBMITTED (the reviewer is reading it) and
  ARCHIVED.
- By the author with `content.edit_own`, or by an _editor_: someone holding
  **both** `content.review` and `content.publish` (the Pastor, SUPER_ADMIN).
- `content.edit_assigned` grants **nothing** yet. It needs a per-item
  assignment that does not exist, and there is no generic ACL. Treating it as
  "edit everything" would be unrestricted access, so it is deliberately inert.
- Editing APPROVED, PUBLISHED or UNPUBLISHED content **invalidates the
  approval**: the message returns to DRAFT and must be submitted and approved
  again. An edit that changes nothing does not.
- Every write carries the `expectedVersion` the caller last saw; a stale one is
  refused (`409 VERSION_CONFLICT`). All mutations run in one transaction under a
  per-message advisory lock (`LockKeys.message`).

**Visibility to staff.** An author sees their own messages. Holders of
`content.review` or `content.publish` also see others' messages, but only
after they were first submitted: another person's never-submitted draft is
private (404).

**Slugs.** Derived from the title, made unique with a numeric suffix. They follow
the title while the message was never published, and are **frozen after first
publication** so public links never change.

## 3. Revisions and public reading

Publishing copies the working copy (title, summary, body, cover, Scripture,
topics, author name, approver and publisher ids) into a new `message_revisions`
row and sets `live_revision_id`. Consequences:

- Published content is never modified in place.
- A later draft edit (even unapproved) changes only the working copy; the live
  revision stays public until a newer one is approved and published, or the
  message is unpublished or archived. The admin UI says so
  ("Edited since publishing").
- A message is public if and only if `live_revision_id IS NOT NULL`.

Public routes (`/v1/content`, **no account, no token**; rate limited per IP by
`RATE_LIMIT_CONTENT_PER_MINUTE`):

- `GET /messages?page&pageSize&q&topic&book`: newest first; `q` searches
  title, summary, text and author name (LIKE wildcards escaped); `pageSize` ≤ 30.
- `GET /messages/:slug`: 404 unless a live revision exists.
- `GET /facets`: topics and books of published messages.

Responses expose the author's display **name** only, never internal ids, and
carry `Cache-Control: public, max-age=30`. They contain signed cover URLs
(section 5).

## 4. Body format and XSS

The body is plain text in a small Markdown subset (`##`/`###` headings, bold,
italic, links, quotes, lists, rules). It is **stored as text and rendered
from a parsed tree with React**, which escapes every string; there is no
`dangerouslySetInnerHTML` anywhere and no HTML, image, embed or script syntax.
Raw HTML typed by an author is simply shown as text. Links are limited to
`http(s):`, `mailto:` and same-site paths (a `javascript:` link renders as
plain text); external links get `rel="noopener noreferrer nofollow ugc"`.
Bodies are limited to 100,000 characters and may not contain control or
bidirectional-override characters. The parser is bounded (no quadratic
backtracking).

## 5. Media: Supabase Storage

### Decisions

- **Private bucket + signed read URLs.** Unpublished content must never leak
  through a guessable public URL, and a private bucket needs **no storage RLS
  policies**: the browser's public (anon) key can neither list nor read anything.
  Draft covers are previewed with signed URLs; published covers likewise. The
  cost: image URLs expire (default 6 h) and the web app re-signs them as pages
  are re-fetched (cache 60 s, far below the lifetime). Known limitation:
  `og:image` URLs in link previews expire; a CDN or public derivative bucket
  for published covers would be the next step if social previews matter.
- **File bytes never pass through Express.** The browser uploads straight to
  Supabase with a signed upload token valid for exactly one path.
- **The service-role key exists only in `apps/api`** (`SUPABASE_SERVICE_ROLE_KEY`).
  It bypasses all access rules. It is never `NEXT_PUBLIC_*`, never in a log or a
  response (errors are reduced to fixed codes), and the browser bundles were
  checked for it. The admin app receives only the project URL and the
  publishable (anon) key.
- **Canonical identity in PostgreSQL is `(provider, bucket, object path)`**, never
  a URL. URLs are generated per request and never stored.

### One-time setup (project owner; nothing here has been run by Claude)

1. Create a Supabase project (or use an existing one) and note, from
   Project Settings → API: the **Project URL**, the **anon / publishable** key and
   the **service_role** key.
2. `apps/api/.env`: set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
   (both or neither; half a configuration stops startup).
   Optionally `SUPABASE_STORAGE_BUCKET` (default `message-media`) and
   `MEDIA_SIGNED_READ_TTL_SECONDS`.
3. `apps/admin/.env.local`: set `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (same URL, the publishable key).
   Both key styles work: the new `sb_publishable_…` / `sb_secret_…` keys, or the
   legacy `anon` / `service_role` JWTs. The API refuses a publishable key in
   `SUPABASE_SERVICE_ROLE_KEY`, and the admin app ignores (disables uploads for)
   a secret key in `NEXT_PUBLIC_SUPABASE_ANON_KEY`. **Never** put the
   service-role key here. Blank disables the upload UI.
4. Run `pnpm storage:setup`. It creates the bucket as **private** with a 5 MiB
   limit and JPEG/PNG/WebP only, or aligns an existing bucket with that policy.
   It never deletes or empties anything.
5. Apply the migration to your development database: `pnpm db:deploy`.
6. Schedule `pnpm storage:cleanup` (hourly is plenty; section 5.3).

Without these variables the API still starts; upload routes answer `503
STORAGE_NOT_CONFIGURED` and covers are simply absent.

### 5.1 Upload sequence

```
Browser (admin)            Admin server action        Express API                 Supabase Storage
     │  choose file              │                         │                              │
     │──startUpload(type,name,size)──▶ POST /uploads ────▶ validate type/size/name        │
     │                           │                         │ INSERT media_uploads         │
     │                           │                         │  (PENDING_UPLOAD, path       │
     │                           │                         │   covers/<uuid>.<ext>)       │
     │                           │                         │──createSignedUploadUrl(path)▶│
     │◀── {uploadId,bucket,path,token} ◀───────────────────│◀────────── token ────────────│
     │──uploadToSignedUrl(path, token, file)──────────────────────────────────────────────▶│  bytes go here only
     │──finishUpload(uploadId)──▶ POST /uploads/:id/finalize ▶ look up object from the row │
     │                           │                         │──exists/info, read 64 bytes─▶│
     │                           │                         │ verify size, MIME, magic bytes│
     │                           │                         │ PENDING_UPLOAD → UPLOADED     │
     │◀── {uploadId, previewUrl} ◀─────────────────────────│                              │
     │  save message with coverMediaId ─▶ create/update ──▶ UPLOADED → ATTACHED (same tx)  │
```

- The **client never chooses** bucket, path, MIME type, size limit or owner. The
  intent body is strict (`contentType`, `fileName`, `size` only); the path is a
  fresh random UUID plus an extension derived from the validated MIME type, not
  from the file name. Uploads never overwrite (`upsert` is off).
- Type (JPEG, PNG, WebP only; **no SVG**), extension/MIME agreement and size
  (≤ 5 MiB) are refused **before** any authorization is issued.
- The signed upload token lasts 2 hours (a Supabase fixed value); the intent
  row expires then too.
- A user may have at most 20 outstanding uploads (429 beyond that).

### 5.2 Finalization

`POST /v1/admin/content/uploads/:id/finalize` takes **only the id**. The API
loads the row (owner only; anyone else gets 404), then reads the object named by
that row and checks: the object exists; size ≤ the limit; stored content type
equals the authorized one; the first bytes really are that image format
(magic-byte sniffing; PNG and WebP also yield pixel dimensions, ≤ 8000 px;
JPEG dimensions are not read).

- Success → `UPLOADED`. Repeating the request just reports the state
  (idempotent, so a lost response is harmless).
- Object not there yet → `409 NOT_UPLOADED` (retry).
- Wrong type, not an image, oversize → `422`, row → `CLEANUP_PENDING`, object
  removed by cleanup.
- Intent expired → `409 UPLOAD_EXPIRED`; discarded → `409 UPLOAD_CLOSED`.
- Storage unreachable → `503` (state unchanged, retryable).

**Attaching** happens inside the message create/update transaction, after the
message lock (lock order: message → media): the upload must be `UPLOADED`,
uploaded by the caller, and not bound to any message, or already attached to
**this** message. An upload attached to one message can never be used by
another, and anything else (wrong owner, unknown id, still pending, scheduled
for removal) is refused with the same `400 COVER_NOT_AVAILABLE`.

### 5.3 Cleanup

`pnpm storage:cleanup [--dry-run] [--limit N]` is idempotent and safe to run
concurrently with normal traffic. It prints counts only.

Scheduling (phase 1), each re-checked under the media's advisory lock:

| Reason         | Condition                                                                  |
| -------------- | -------------------------------------------------------------------------- |
| `EXPIRED`      | never finalized, past expiry + 15 min grace                                |
| `UNATTACHED`   | verified but never attached, older than 24 h                               |
| `UNREFERENCED` | attached once, but no message **and no revision** uses it, older than 24 h |

Removal (phase 2): `CLEANUP_PENDING` rows are removed from storage and marked
`DELETED` **only after the provider reports success**. A failure keeps the row
`CLEANUP_PENDING` with an incremented attempt count, a fixed error code
(provider text is never stored) and an exponential backoff (5 min up to 6 h);
the next run retries. Before any removal the row is re-checked under its lock and
**refused if a message or revision still references it** (logged as an error,
reported as `skippedReferenced`). `--dry-run` writes nothing and calls no
storage method.

A cover that is replaced stays protected while any published revision still
shows it, and is removed only after nothing uses it.

### 5.4 Safe testing

Automated tests use an in-memory fake storage (`test-support/fake-storage.ts`)
and a fake of the Supabase client (`storage/supabase-storage.test.ts`); they
never contact Supabase. The adapter itself was exercised once against a real
project (signed upload, browser-style upload with the anon key, no overwrite,
object info, header read, signed read, public URL denied, anon cannot list or
read, removal: all passed). An opt-in test, `pnpm --filter api test:real-supabase`
(run with the variable `REAL_SUPABASE_TESTS=1` set, e.g. `REAL_SUPABASE_TESTS=1 pnpm --filter api test:real-supabase` in bash or `$env:REAL_SUPABASE_TESTS=1` in PowerShell; uses a throwaway database schema
and removes its own objects), runs the full service lifecycle against the real
project, including HEAD and Range reads of a signed URL, wrong-user and repeated
finalization, expiry, cleanup retries and referenced-media protection. The admin
flow (create, upload, review, publish, public page) was also driven by hand in a
browser; see `PROGRESS.md`. Paste only the project **origin** (`https://<ref>.supabase.co`)
into the URL variables; the admin app strips a pasted `/rest/v1/` path. Check by hand (use a
throwaway project or a dedicated bucket, never production data):

1. `pnpm storage:setup` prints `created`; in the Supabase dashboard the bucket is
   private, 5 MB, three MIME types.
2. In the admin app create a message, choose a PNG: preview appears; save.
3. In the bucket there is one object under `covers/` with a UUID name.
4. Try an `.svg` and a 6 MB file: both refused with a message, no new object.
5. Submit, approve and publish with a Pastor account; the public
   `/sermons/<slug>` shows the cover.
6. Replace the cover, wait past 24 h (or temporarily test with the dry run):
   `pnpm storage:cleanup --dry-run` lists it only once nothing references it.

## 6. API summary

All under `/v1/admin/content` (privileged auth + `loadPrincipal`; the route
needs any content permission and **every service method decides again from the
current state**; responses are `no-store`):

`GET /overview`, `GET /topics`, `GET|POST /messages`, `GET|PATCH /messages/:id`,
`POST /messages/:id/actions/:action`, `POST /uploads`,
`POST /uploads/:id/finalize`, `DELETE /uploads/:id`.

Request bodies are strict: unknown keys such as `status`, `slug`, `authorId` or
`liveRevisionId` are rejected (400). Field values are validated by the service.

## 7. Known limitations and next steps

- `content.edit_assigned` has no per-item assignment, so it grants nothing.
- No audit log (deferred by decision); `message_reviews` is workflow history.
- Cover image URLs expire (see 5, decisions); social previews can go stale.
- JPEG pixel dimensions are not read at finalization.
- Rate limits are per API process. Each admin page load makes several API
  calls and `RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE` defaults to 30 per identity;
  raise it (it must stay ≤ the public identity limit) if staff hit 429s.
- Public search is a case-insensitive substring match, adequate for a church's
  catalogue. Move to PostgreSQL full-text search if the catalogue grows large.
- The admin editor is exercised by unit tests of its pure helpers, lint, type
  checks and a production build; there is no automated browser test.
