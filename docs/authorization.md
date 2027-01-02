# Authorization: roles, permission pools and administration (Phase 3B)

Authentication (`docs/authentication.md`) says _who_ is calling: a verified
token from the privileged Clerk application, mapped to an internal user.
This document covers what that user may do. The **API decides**, from its
own database, on every request. The admin app's navigation and buttons only
reflect what the API reports.

Security-sensitive actions are recorded in an append-only audit log (section 9).

## 1. Roles

There are exactly three roles. Each one is also the name of a permission
pool.

| Role          | Where it is recorded                      | How it is obtained                                                                                    | Ends when                                                 |
| ------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `SUPER_ADMIN` | `super_admin_grants` (one row per user)   | Only `pnpm admin:grant-super-admin` (terminal), keyed by privileged issuer + Clerk user ID            | Only `pnpm admin:revoke-super-admin` (terminal)           |
| `PASTOR`      | The `ACTIVE` row of `pastor_appointments` | An accepted Pastor invitation, or direct appointment of an existing account, both by `pastor.appoint` | Appointment ended, replaced, or the Clerk account deleted |
| `CONTRIBUTOR` | `contributor_memberships` (`ACTIVE`)      | An accepted Contributor invitation, or `users.manage` adding an existing account                      | Membership suspended (temporarily) or removed (finally)   |

- **SUPER_ADMIN** is the platform administrator. It holds **every registered
  permission**, independent of any Pastor appointment. It cannot be created
  or promoted through any HTTP route, UI action, invitation or Clerk
  metadata.
- **PASTOR:** at most one active appointment, enforced by PostgreSQL (Phase
  3A). The Pastor holds only the permissions assigned to **that
  appointment**. A re-appointment is a new appointment and starts with none.
- **CONTRIBUTOR:** any number. Each holds only the permissions assigned to
  **their membership**, from the Contributor pool.

A user may hold more than one role; the effective permissions are the union.

## 2. Permission catalogue and pools

The catalogue lives in `apps/api/src/authorization/permissions.ts`. Every
permission belongs to exactly one pool.

| Permission             | Pool        | Authorizes                                                                                                                                 |
| ---------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `content.submit`       | CONTRIBUTOR | Create drafts and submit them for review (content module)                                                                                  |
| `content.edit_own`     | CONTRIBUTOR | Edit drafts they created                                                                                                                   |
| `content.review`       | PASTOR      | Review submissions: request changes, approve or reject (review and approval are one permission)                                            |
| `content.publish`      | PASTOR      | Publish approved content, or unpublish it                                                                                                  |
| `contributors.view`    | PASTOR      | See Contributors, their status and permissions, and pending Contributor invitations                                                        |
| `contributors.invite`  | PASTOR      | Invite Contributors; revoke pending Contributor invitations                                                                                |
| `contributors.manage`  | PASTOR      | Name, suspend, reactivate or remove Contributors; assign their permissions                                                                 |
| `plans.manage`         | PASTOR      | Create, edit, publish and archive reading plans                                                                                            |
| `announcements.manage` | PASTOR      | Create, edit, publish and archive announcements                                                                                            |
| `comments.moderate`    | PASTOR      | Moderate comments; stop or allow a member commenting                                                                                       |
| `analytics.view`       | PASTOR      | See anonymous, aggregate engagement                                                                                                        |
| `pastor.appoint`       | SUPER_ADMIN | Invite, appoint, name, replace and end the Pastor; revoke Pastor invitations                                                               |
| `audit.view`           | SUPER_ADMIN | Read the audit log                                                                                                                         |
| `users.view`           | SUPER_ADMIN | See all privileged accounts, their status and roles                                                                                        |
| `users.manage`         | SUPER_ADMIN | Suspend or reactivate privileged accounts and public members; make an existing privileged account a Contributor. Never creates SUPER_ADMIN |
| `permissions.manage`   | SUPER_ADMIN | Assign the active Pastor's permissions                                                                                                     |

**Consolidated from the proposed list:**

- `content.approve` is folded into `content.review`.
- `platform.manage` is not registered, because no platform-settings feature
  exists yet. It is added when one does, and SUPER_ADMIN gets it
  automatically.

The `content.*` permissions drive the editorial workflow (`docs/content.md`):

- `content.submit`: create messages and submit or withdraw one's own.
- `content.edit_own`: edit one's own messages.
- `content.review`: request changes or approve submitted messages.
- `content.publish`: publish, unpublish, archive and restore.
- An **editor** (holds both `content.review` and `content.publish`) may edit any
  message they can see.
- There is no per-item editing assignment. `content.edit_assigned`, which
  never granted anything, was removed in migration `20261224100000`.

Every content route and service method checks these against the message's
current state, from the database, on every request.

**Adding a permission:**

1. Add it to `permissions.ts` and to the `PermissionKey` union in
   `packages/types/src/admin.ts`. The compiler enforces that the two match.
2. If it is assignable (PASTOR or CONTRIBUTOR pool), add a migration that
   updates the pool CHECK constraints. A test inserts every catalogue entry
   and fails if the constraints and the catalogue disagree.

## 3. Individual assignments

Assignments live in `permission_assignments`. Each row is attached to
exactly one grant:

| Grant                  | May receive                 | Managed by                                              |
| ---------------------- | --------------------------- | ------------------------------------------------------- |
| Pastor appointment     | PASTOR + CONTRIBUTOR pools  | `permissions.manage` (SUPER_ADMIN)                      |
| Contributor membership | CONTRIBUTOR pool            | `contributors.manage` (Pastor if assigned; SUPER_ADMIN) |
| SUPER_ADMIN            | nothing (it has everything) | n/a                                                     |

Rules, enforced by the administration service on every write:

- Permissions are validated against the catalogue: an unknown key is `400
UNKNOWN_PERMISSION`, and a key outside the grant's pools is `400
PERMISSION_OUTSIDE_POOL`.
- **Nobody changes their own grants.** That covers permissions, status,
  appointment, account status and official name (`403`).
- **No delegation beyond your own authority.** A manager can newly grant
  only permissions they hold themselves. A Pastor without
  `content.edit_own` cannot give it to a Contributor. Keeping or
  removing an existing assignment is always allowed.
- **Whole-set writes.** A write replaces the grant's whole set
  (`PUT …/permissions`) in one transaction under a lock.

PostgreSQL enforces the same pools independently, with CHECK constraints in
migration `20261210300000`:

- exactly one target per row;
- Contributor rows only from the CONTRIBUTOR pool;
- Pastor rows only from the PASTOR and CONTRIBUTOR pools;
- no SUPER_ADMIN-pool permission is ever storable.

Client-supplied arrays are requests, never authority.

## 4. Effective permissions

`resolvePrincipal` (`authorization/principal.ts`) runs on every
`/v1/admin/...` request after token verification. It loads the following by
(issuer, subject):

1. **Identity and user.** The identity must be ADMIN-domain, not banned or
   deleted, and its user ACTIVE (not SUSPENDED or DEACTIVATED). Otherwise
   the caller has **no roles and no permissions**. An account that is not
   synchronised yet is reported as `NOT_SYNCED` and has none either.
2. **SUPER_ADMIN grant.** If present, the caller has every catalogue
   permission.
3. **The user's ACTIVE Pastor appointment.** Its assignments are kept if
   they fall in the PASTOR or CONTRIBUTOR pool.
4. **The user's ACTIVE Contributor membership.** Its assignments are kept if
   they fall in the CONTRIBUTOR pool.

The pure function `computeEffectiveAuthority` combines these, and is unit
tested. Old assignments of an ended appointment or a removed membership stay
in the database but are never consulted. Nothing comes from Clerk metadata,
token claims or the client.

### Caching and revocation

There is **no cache**: roles and permissions are reloaded on every request.
A revoked permission, suspension, ended appointment or removed membership
applies on the caller's next request. A Clerk ban or deletion applies as
soon as its webhook is processed. Tests assert that the next request
already sees the change.

If load ever requires a cache, it must be short-lived and invalidated on
every write described here.

## 5. Enforcement

There are two layers, and both check **permissions**, not role names:

1. **Route middleware.**
   `requireAuthentication(privileged)` → `loadPrincipal` →
   `requirePermission("…")` gives `401` without a valid privileged token
   and `403 FORBIDDEN` without the permission.
2. **Service layer.** Every method of `authorization/administration.ts`
   takes the caller's Principal and asserts the permission again. It also
   applies the self-change, pool and delegation rules, and fixes the role an
   operation confers. For example, `inviteContributor` always creates a
   CONTRIBUTOR invitation.

Request bodies are strict schemas: an extra field such as `role`,
`purpose` or `permissions` is rejected with `400`. Lint forbids
`src/http/**` from importing the raw Pastor, invitation, membership or
SUPER_ADMIN modules, so routes cannot bypass the service.

The Phase 3A building blocks (`pastor-appointments.ts`, `invitations.ts`,
`contributor-memberships.ts`) carry no authorization of their own. Only the
administration service and the verified invitation-acceptance path call
them.

### API (`/v1/admin`, privileged token required)

| Method and path                     | Permission                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /me`                           | any (reports the caller's own authority)                                               |
| `GET /me/profile`                   | any (the caller's own details)                                                         |
| `GET /permissions`                  | any (the catalogue)                                                                    |
| `GET /pastor`                       | `pastor.appoint`                                                                       |
| `POST /pastor/invitations`          | `pastor.appoint`                                                                       |
| `POST /pastor/appointments`         | `pastor.appoint`                                                                       |
| `POST /pastor/end`                  | `pastor.appoint`                                                                       |
| `PUT /pastor/permissions`           | `permissions.manage`                                                                   |
| `GET /users`                        | `users.view`                                                                           |
| `GET /users/suspended-members`      | `users.manage`                                                                         |
| `POST /users/:id/status`            | `users.manage`                                                                         |
| `POST /users/:id/contributor`       | `users.manage`                                                                         |
| `PUT /users/:id/name`               | `pastor.appoint` (the active Pastor) or `contributors.manage` (a current Contributor)  |
| `GET /contributors/:id`             | `contributors.view`                                                                    |
| `GET /contributors`                 | `contributors.view`                                                                    |
| `POST /contributors/invitations`    | `contributors.invite`                                                                  |
| `POST /contributors/:id/status`     | `contributors.manage`                                                                  |
| `PUT /contributors/:id/permissions` | `contributors.manage`                                                                  |
| `POST /invitations/:id/revoke`      | `pastor.appoint` (Pastor invitation) or `contributors.invite` (Contributor invitation) |

There is no route that creates or promotes SUPER_ADMIN.

## 6. Workflows

### SUPER_ADMIN bootstrap

```bash
pnpm admin:grant-super-admin user_2abc…          # first SUPER_ADMIN
pnpm admin:grant-super-admin                     # prompts for the ID
pnpm admin:grant-super-admin user_2xyz… --additional   # a further one, deliberately
```

1. **Find the Clerk user ID.** Open the Clerk dashboard, switch to the
   **privileged (admin) application** (not the public one), go to
   **Users**, open the account and copy its **User ID** (`user_…`).
2. **Run the command from the repository root.** It needs `apps/api/.env`
   with `DATABASE_URL` and `CLERK_ADMIN_ISSUER`. It calls no Clerk API.
3. **Checks.** The command looks the account up by the configured privileged
   issuer plus that ID; email is never used. It refuses:
   - a malformed ID;
   - an account that is unknown or not synchronised (wait for the
     `user.created` webhook);
   - an account from the public application;
   - a banned or deleted Clerk account;
   - a suspended or deactivated user.
4. **Confirmation.** It shows the account's name, email and internal ID.
   You confirm by typing the user ID again.
5. **The grant.**
   - **Bootstrap** succeeds only when no SUPER_ADMIN exists. PostgreSQL
     allows a single bootstrap grant ever.
   - **`--additional`** is the separate, explicit operation for another
     SUPER_ADMIN, with the same checks.
   - An account that is already SUPER_ADMIN is reported, and nothing
     changes.
   - Every check is repeated in the transaction, under advisory locks, so
     concurrent runs cannot both succeed.

**Exit codes:** `0` granted or already granted, `2` refused or not
confirmed, `1` configuration error.

### SUPER_ADMIN revocation

```bash
pnpm admin:revoke-super-admin user_2abc…
```

Terminal only, keyed by the privileged issuer plus the Clerk user ID, with
the same confirmation (retype the ID) and the same advisory locks as the
grant. The `super_admin_grants` row is deleted, so authority ends on the
account's next request.

- **The last operational SUPER_ADMIN cannot be revoked.** At least one
  other grant must belong to an account that is ACTIVE, privileged, not
  banned and not deleted; the check is repeated inside the transaction, so
  two concurrent revocations cannot remove both.
- **Idempotent:** an account without the role is reported, nothing changes
  and nothing is asked.
- **Bootstrap stays closed.** Because a grant always remains, bootstrap is
  still refused (`SUPER_ADMIN_EXISTS`) even if the bootstrap row itself was
  the one revoked; `--additional` remains the way to add administrators,
  including recovery when every holder is banned or deleted.
- **Recorded** as `super_admin.revoked` in the audit log. A banned or deleted Clerk
  account already has no authority without any revocation.

Exit codes: `0` revoked or not a SUPER_ADMIN, `2` refused, `1` error.

### Pastor appointment (SUPER_ADMIN, `pastor.appoint`)

- **Invite**, from the admin app's Pastor page or
  `POST /pastor/invitations`. While a Pastor is active, this requires
  explicit replacement. The pending invitation confers nothing. On verified
  acceptance (Phase 3A correlation), the appointment becomes ACTIVE with
  **no permissions**, and the SUPER_ADMIN then assigns them.
- **Appoint an existing account** directly; replacement is explicit here
  too. This is refused while a Pastor invitation is pending, and nobody can
  appoint themselves.
- **End** the appointment. The history row stays, and its permissions stop
  applying immediately.
- Pastors and Contributors get `403` on all of these, whatever they send.

### Contributor invitation and management

- **Invite.** The active Pastor with `contributors.invite`, or a
  SUPER_ADMIN, invites by first name, last name and email. The backend fixes the purpose as
  CONTRIBUTOR.
- **Acceptance.** Verified acceptance creates an ACTIVE membership **with
  no permissions**, so acceptance can never escalate. It never reactivates
  a suspended membership and never creates SUPER_ADMIN.
- **Management** (`contributors.manage`): assign Contributor-pool
  permissions, suspend or reactivate, or remove the Contributor. Removal is
  final for that membership.
- **Returning Contributors.** For an address that already has a privileged
  account (the invitation reports `account-exists`), a SUPER_ADMIN uses
  _Make Contributor_ on the Accounts page.
- **Contributors** cannot invite, manage or appoint anyone.

- **A new Pastor cannot manage Contributors** until a SUPER_ADMIN assigns
  `contributors.view`, `contributors.invite` and `contributors.manage` on the
  Pastor page, which warns while any of them is missing.

### Official names

A person may use any name on their own sign-in account, so the Pastor and
Contributors are shown under a name the church sets.

- **Set on the invitation.** First and last name are required with the email.
  They become the account's official name when the invitation is accepted, and
  are never sent to Clerk.
- **Edited** with `PUT /users/:id/name`: the active Pastor's by
  `pastor.appoint`, a current Contributor's by `contributors.manage`. If the
  Pastor is also a Contributor, `pastor.appoint` is needed. Nobody sets their own.
- **SUPER_ADMIN** names come from Clerk (`409 NAME_FROM_SIGN_IN`).
- **Fallback.** An account without an official name (appointed or added
  directly, or accepted before this existed) shows its Clerk name, and the
  admin app says that no official name is set.
- **Published sermons** keep the author name stored in their revision; a new
  name appears there when the sermon is next published.
- **Recorded** as `account.name_changed`, without the names.

### Account status (SUPER_ADMIN, `users.manage`)

`SUSPENDED` removes every permission until the account is reactivated. A
SUPER_ADMIN cannot suspend themselves or another SUPER_ADMIN (`409
PROTECTED_ACCOUNT`). Clerk-deleted accounts (`DEACTIVATED`) cannot be
changed. Suspending the Pastor does not end the appointment; it only removes
their authority.

## 7. Admin UI (`apps/admin`)

| Page                | Shown when          | Offers                                                                                                                                                      |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/` Overview        | always              | Account status, roles, effective permissions with descriptions; the Contributor boundary for future content work                                            |
| `/pastor`           | `pastor.appoint`    | Current Pastor with details and official name, permissions, pending invitation (revoke), invite (with explicit replacement), appoint existing, end, history |
| `/contributors`     | `contributors.view` | Contributors with status; invite and revoke when held                                                                                                       |
| `/contributors/:id` | `contributors.view` | One Contributor's details; official name, status and permissions when held                                                                                  |
| `/account`          | always              | The caller's own details, role and permissions                                                                                                              |
| `/users`            | `users.view`        | Privileged accounts, status and roles; suspend or reactivate, make Contributor. No SUPER_ADMIN action                                                       |

How the UI relates to the API:

- Pages load data with the session token, and show "Not authorized" when
  the API answers 403.
- Forms are Server Actions that require a signed-in session and forward the
  request to the API. The API decides.
- Result messages come from fixed codes; no text from the URL is rendered.

## 8. Locks

The order is identity → invitation → pastor office → roles(user) →
super-admin. Code holding a later lock never takes an earlier one.

## 9. Audit log

Table `audit_events`: id, time, source, actor (internal user id), action,
target type and id, metadata, request id.

- **Atomic.** `recordAudit` (`apps/api/src/audit/audit.ts`) is called with the
  action's own transaction. A failed or refused action leaves no record; if
  the record cannot be written, the action rolls back.
- **Append-only.** Triggers refuse UPDATE, DELETE and TRUNCATE; no route or
  service changes a record. A database owner can still drop the triggers: this
  protects against the application, not against the database administrator.
- **Who.** `ADMIN_APP` events name the signed-in user. `CLI` events have no
  actor (no application identity exists in a terminal); they record the
  command and the operating-system account. `CLERK_WEBHOOK` events have no
  actor.
- **Never stored:** tokens, secrets, invitation links, email addresses, names,
  note, comment, review or restriction text.
- **Read access:** `GET /v1/admin/audit-events` with `audit.view`, checked on
  the route and again in the service. SUPER_ADMIN only. Filters: `action`,
  `actorId`, `from`, `to` (UTC days); paginated. Names and titles are looked
  up when the log is read.
- **Screen:** `/audit` in the admin app.
- **Not recorded:** reading, drafts and ordinary edits, member sign-ups and
  members' own activity.
- **`pnpm admin:invite-root`** records `root_invitation.requested` before it
  calls Clerk, so it needs the database. It records the request, not the
  outcome at Clerk.
- **Retention:** records are kept indefinitely; no retention period has been
  decided.
- **History starts** when migration `20261224100000` is applied.

| Area        | Actions                                                                                                                                                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invitations | `invitation.created / accepted / revoked / expired / failed`, `root_invitation.requested`                                                                             |
| Accounts    | `account.created` (staff) `/ banned / unbanned / deleted / suspended / reactivated / name_changed`                                                                    |
| Roles       | `super_admin.granted / revoked`, `pastor.appointed / removed / appointment_cancelled`, `contributor.added / suspended / reactivated / removed`, `permissions.changed` |
| Sermons     | `sermon.submitted / withdrawn / changes_requested / approved / approval_discarded / published / unpublished / archived / restored`                                    |
| Plans, news | `plan.published / unpublished / archived / updated`, `announcement.published / archived / updated`                                                                    |
| Comments    | `comment.hidden / restored / removed / reports_dismissed`, `member.restricted / restriction_lifted`                                                                   |
