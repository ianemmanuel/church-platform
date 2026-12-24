# Discipleship and engagement

Phase 5: Bible reading plans, private study notes, discovery, community and
analytics. Content and publishing are in `docs/content.md`; roles and
permissions in `docs/authorization.md`.

## 1. Members

A **member** is an active account of the **public** Clerk application.
`members/principal.ts` turns a verified identity into a member on every request:

| Situation                                   | Result                 |
| ------------------------------------------- | ---------------------- |
| No token, or a privileged-application token | `401`                  |
| Webhook sync has not created the user yet   | `403 NOT_SYNCED`       |
| Suspended, banned or deleted                | `403 ACCOUNT_INACTIVE` |

No route accepts a user id from the client. Every member change goes through
`memberWrite`: one transaction, under the `member(userId)` advisory lock, which
checks again that the account is active. Account deletion takes the same lock,
so a late write cannot recreate erased data.

`users.manage` suspends and reactivates public accounts as well as privileged
ones. A member is suspended from the moderation queue; **Accounts** lists
suspended members (name and join date only) with a way to reactivate them.
Suspension deletes nothing, so reactivation gives the member everything back.

### When a public account is deleted (`user.deleted` webhook)

| Data                              | What happens                        |
| --------------------------------- | ----------------------------------- |
| Study notes and their references  | Deleted                             |
| Saved sermons                     | Deleted                             |
| Member directory listing          | Deleted                             |
| Enrollments and completed days    | Deleted                             |
| Names, including the display name | Cleared                             |
| Comments                          | Kept, attributed to "Former member" |
| Reports the member sent           | Kept, their wording erased          |
| Anonymous engagement counters     | Unchanged (they refer to nobody)    |

## 2. Permissions

Four permissions, all in the **PASTOR** pool: `plans.manage`,
`announcements.manage`, `comments.moderate`, `analytics.view`. A SUPER_ADMIN
holds them automatically. An existing Pastor gets them only when a SUPER_ADMIN
assigns them; Contributors cannot hold them. Each is checked by the route and
again by the service.

## 3. Reading plans

- Numbered days (at most 366). No calendar dates, due dates or penalties, and
  no Bible text: readers use their own Bible.
- A day has 1 to 10 Scripture references, and optionally a heading, a short
  reflection and a linked sermon (shown only while that sermon is published).
- `DRAFT → PUBLISHED ⇄ UNPUBLISHED`, and any of these `→ ARCHIVED` (final).
  Publishing needs a description, a day, and a reference on every day.
- Unpublished and archived plans leave public discovery and take no new
  readers. **Enrolled members keep access** and can finish.
- After the first publication the days are **frozen**: none can be added,
  removed or renumbered (a database trigger also refuses it). Wording and
  references can be corrected. A different structure needs a new plan.
- Enrolling, completing and undoing are idempotent. "Leave" deletes the
  member's progress; "start over" clears it and keeps access.

## 4. Study notes

- Title (1–200), plain text or the sermon Markdown subset (20,000), up to 20
  references and 10 tags, optionally linked to a published sermon and a plan
  or plan day the member can see. At most 2,000 notes per member.
- Ownership is part of **every query**. Another member's note is `404`. There
  is no staff endpoint, responses are `no-store`.
- Neither note text nor note searches are logged (see "Logging" below).
- Notes are **not end-to-end encrypted**: database operators can technically
  read them, and the app says so.
- Edits carry `expectedVersion`; deletion is permanent. After a conflict the
  editor keeps the member's draft, shows the latest saved version beside it and
  overwrites neither until the member chooses.
- The editor warns before the page is left with unsaved work, as the sermon,
  plan and announcement editors do. Like them, it covers closing and reloading,
  not navigation by a link inside the app.

## Saved sermons

- A member saves a sermon from its page and finds it at `/account/saved`.
- `sermon_bookmarks` holds (member, sermon, time). It points at the sermon,
  not a revision, so the current published version is shown.
- "Public" means `live_revision_id` is set, so a sermon with an edit awaiting
  approval stays listed. An unpublished or archived sermon is hidden, not
  deleted, and returns when republished.
- Private: every query carries the member's id, there is no staff endpoint,
  and nothing enters analytics or the audit log. Request logs show the path,
  which includes the sermon slug.

## Member directory

- **Who can browse:** any active, signed-in account of the public application,
  listed or not. Anyone can register, and church membership is not verified, so
  treat a listed name as visible to any signed-up stranger. There is no age
  restriction.
- **Who is listed:** only members who turn it on (`/account`). A row in
  `directory_listings` means listed; none means hidden.
- **What is shown:** the chosen display name and a random id. Never the Clerk
  first name, surname, email, internal ids, dates or activity. A display name is
  required; clearing it removes the listing in the same transaction.
- Suspended and banned members are hidden and cannot browse; the listing
  returns on reactivation. Account deletion removes it.
- Search is a case-insensitive substring of the name, wildcards literal.
  Sorted by name, then id. Search words are not logged.
- Reads are limited per member (`RATE_LIMIT_DIRECTORY_READ_PER_MINUTE`, 20).
  This slows copying; it does not prevent it.
- No reporting or moderation tool exists for names. Banning the account in the
  Clerk dashboard hides it; in-app suspension is reachable only from the comment
  queue.

## 5. Discovery

`GET /v1/content/messages?q&topic&book&chapter&verse&sort&page&pageSize`

- `q` is first read as a passage (`Romans 8:28`, `Rom 8:28`, `John 3`,
  `Genesis 1:1-5`, `Psalm 1-3`). A chapter range matches any reference
  overlapping those chapters; a verse range cannot cross chapters. The response
  echoes the interpretation in `reference`.
- Otherwise it is a full-text search (PostgreSQL, English; title weighted
  highest, then summary and author, then body) with a title substring fallback.
- `chapter` needs `book`; `verse` needs `chapter`.
- `sort`: `relevance` (default with words), `newest`, `oldest`, by first
  publication. Only live revisions are searched.
- Because book abbreviations are accepted, a short query such as `is 5` is read
  as Isaiah 5. The response's `reference` shows that this happened.

## 6. Community

- Plain-text comments (2,000) on published sermons, shown at once and moderated
  afterwards. Links are not clickable. One level of replies.
- The author may edit for 15 minutes and delete at any time. An identical
  comment within 10 minutes is refused, as is one with nothing visible in it.
  A top-level comment takes at most 100 replies; the next is refused
  (`REPLY_LIMIT`) rather than stored and hidden.
- A member reports a given version of a comment once. After an edit, a
  dismissed comment can be reported again; the earlier report stays on record.
  Deleting a comment closes its open reports, recording its author as the
  resolver. The reported queue is ordered by the newest open report.
- Moderators hide (reversible), restore, remove (erases the text), dismiss
  reports, and stop a member commenting. Hidden, removed and deleted text is
  never sent publicly; a removed comment with replies shows "Removed".
- Public names are the display name, else the Clerk first name, else
  "Member". Both are checked before they are shown: invisible characters are
  removed, and links and names that read as pastor, admin, administrator or
  moderator are refused (also run together, as in "PastorJohn"). Chosen display
  names are 2 to 50 characters. Look-alike letters from other alphabets and
  digit spellings are **not** detected, and a surname that begins "Pastor…" and
  is followed by three or more letters is refused when it comes first.
- Pastors do not reply publicly in this version (their privileged account is
  deliberately not linked to any member account).
- Announcements: `DRAFT → PUBLISHED → ARCHIVED`, visible from `publishAt`
  until `expiresAt`. Published ones can be corrected in place. No
  notifications are sent.
- Comments by a suspended or banned member **stay visible**: suspension stops
  the account, and moderators decide about each comment.

## 7. Analytics

Figures are **anonymous, aggregate and approximate**.

- A view is recorded when a sermon page is visible; a "meaningful read" when it
  has been visible for 40% of its reading time (at least 20 s) **and** the end
  of the text was reached.
- The browser holds a random identifier that changes daily. The API stores only
  a hash of (day, sermon, identifier), to count once per visitor, sermon, kind
  and UTC day; one visitor's rows cannot be joined across sermons. No account,
  IP address, user agent or search query is recorded or logged. The in-memory
  rate limiter sees IP addresses, as it does for every request.
- Anyone can call the recording endpoint, so the numbers can be inflated by a
  determined person. Do not treat them as audited.
- Plan enrollments and completions are counted from current enrollments, so
  leaving a plan or deleting an account lowers them.

**Cleanup:** `pnpm engagement:cleanup` deletes deduplication rows older than
yesterday and keeps the counters. **Nothing schedules it**: run it daily from
your scheduler, as with `pnpm storage:cleanup`.

## Logging

Request records hold the method, the **path without its query string**, the
`content-type`, `content-length` and `user-agent` headers, the status and the
caller's address. Credential headers appear only as `[redacted]`. Records for
the engagement route carry no address or user agent. Database errors are logged
by type, code and stack, never by message, and request bodies are never
attached.
The reverse proxy or host in front of the API keeps its own logs: configure it
to drop query strings too.

## Known limits, accepted for this version

- Public pages are cached, so an archived announcement or an unpublished plan
  can stay visible until the page revalidates.
- Deleting an account keeps the staff-written reason on any commenting
  restriction, as a moderation record.
- Public accounts deleted **before** this phase keep their stored names (there
  is no backfill). They are shown as "Former member".
- View counts can be inflated, and rate limits assume one API instance.

## 8. API

Public (`/v1/content`, no account):

- `GET /plans`, `GET /plans/:slug`
- `GET /announcements`, `GET /announcements/:slug`
- `GET /messages/:slug/comments` (`no-store`)
- `POST /messages/:slug/engagement`

Members (`/v1/public`, public-application token, `no-store`):

- `GET /me`, `PATCH /me`
- `GET /plans`, `GET /plans/:slug`; `PUT|DELETE /plans/:slug/enrollment`;
  `POST /plans/:slug/enrollment/restart`;
  `PUT|DELETE /plans/:slug/days/:day/completion`
- `GET|POST /notes`, `GET|PATCH|DELETE /notes/:id`
- `GET /bookmarks?page&pageSize` (at most 30, newest first),
  `GET|PUT|DELETE /bookmarks/:slug` (repeatable; `PUT` answers 404 for a draft
  or unknown sermon)
- `GET /sermons/:slug/comments/mine`, `POST /sermons/:slug/comments`,
  `PATCH|DELETE /comments/:id`, `POST /comments/:id/reports`
- `GET /directory?q&page&pageSize` (20, at most 30), `GET /directory/:id`,
  `GET|PUT|DELETE /directory/me`. Hidden, deleted and unknown ids are one 404

Staff (`/v1/admin`, privileged token):

- `/plans` (and `/plans/sermon-options`), `POST /plans/:id/actions/:action`
- `/announcements`, `POST /announcements/:id/actions/:action`
- `GET /users/suspended-members` (`users.manage`)
- `GET /comments`, `POST /comments/:id/actions/:action`,
  `GET|POST /comments/restrictions`, `DELETE /comments/restrictions/:userId`
- `GET /analytics?days=7|30|90`

## 9. Rate limits

In addition to the existing layers:

| Variable                               | Default | Applies to                       |
| -------------------------------------- | ------- | -------------------------------- |
| `RATE_LIMIT_MEMBER_WRITE_PER_MINUTE`   | 30      | Member changes, per identity     |
| `RATE_LIMIT_COMMENT_WRITE_PER_MINUTE`  | 10      | Post, edit, report, per identity |
| `RATE_LIMIT_ENGAGEMENT_PER_MINUTE`     | 120     | Engagement records, per IP       |
| `RATE_LIMIT_DIRECTORY_READ_PER_MINUTE` | 20      | Directory reads, per identity    |

Counters are in memory, per process. One API instance only, as before.

## 10. Migrations

`20261212200000_phase5_permissions`, `…210000_phase5_discovery` (backfills
reference rows for existing revisions), `…220000_phase5_reading_plans`,
`…230000_phase5_study_notes`, `…240000_phase5_community`,
`…250000_phase5_engagement`, `…260000_comment_report_versions` (one report per
comment version), and `20261225100000_sermon_bookmarks`, `20261225110000_directory_listings`. All keep existing
data. Apply with `pnpm db:deploy`.
