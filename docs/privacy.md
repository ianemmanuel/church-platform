# Privacy page: sources and open approvals

The public page is `apps/web/app/privacy/page.tsx`. It is a **draft**: neither
the church nor a lawyer has approved it. Keep the draft notice until both have.

## What each statement rests on

| Statement                                                           | Source                                           |
| ------------------------------------------------------------------- | ------------------------------------------------ |
| Clerk handles sign-in; we keep name, email, status, Clerk id        | `identity-sync/`, `external_identities`, `users` |
| Notes private to the account, not end-to-end encrypted              | `notes/`, `docs/discipleship.md`                 |
| Saved sermons visible only to their member                          | `bookmarks/`                                     |
| Directory: opt-in, display name only, any signed-in public account  | `directory/`                                     |
| Comments public; deleted text erased                                | `community/comments.ts`                          |
| Anonymous daily counting, fingerprints removed after about two days | `engagement/`, `pnpm engagement:cleanup`         |
| Request logs hold IP address and user agent, except engagement      | `infrastructure/log-serializers.ts`              |
| Account deletion erases notes, saved items, listing; clears names   | `members/purge.ts`                               |

The fingerprint statement is only true once `pnpm engagement:cleanup` is
scheduled.

## Decisions the church still has to make

- A contact for privacy requests (`lib/church-details.ts`; the page says none
  is published until then).
- Retention periods for server logs, deleted accounts, comments and the audit
  log.
- The list of processors (Clerk and Supabase today; hosting is not chosen) and
  where data is held.
- Minimum age for accounts, and the law that applies. The directory has no
  age restriction: that was decided for this feature.
- Whether to require acceptance at registration. **Not implemented:** there is
  no approved text to accept. Once there is, Clerk's legal-consent setting can
  require it and records when it was given; persist that with the text version
  if the church needs its own record.

The page does not mention the audit log: it concerns staff actions. Staff
should be told about it.
