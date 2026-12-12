import type { SuspendedMemberListResponse } from "@repo/types";
import Link from "next/link";
import { Card, secondaryButtonClass } from "@/components/admin-ui";

/**
 * Public members whose accounts are suspended, with the way back. Rendered
 * only for holders of `users.manage`; the API checks again.
 */
export function SuspendedMembers({
  list,
  action,
}: {
  list: SuspendedMemberListResponse;
  /** The account-status Server Action. */
  action: (form: FormData) => Promise<void>;
}) {
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  return (
    <Card title="Suspended members">
      {list.total === 0 ? (
        <p className="text-sm text-muted-foreground">No member is suspended.</p>
      ) : (
        <ul className="divide-y text-sm">
          {list.items.map((member) => (
            <li
              key={member.userId}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span>
                <span className="block font-medium">{member.name}</span>
                <span className="block text-muted-foreground">
                  Member since {member.memberSince.slice(0, 10)}
                </span>
              </span>
              <form action={action}>
                <input type="hidden" name="userId" value={member.userId} />
                <input type="hidden" name="status" value="ACTIVE" />
                <button type="submit" className={secondaryButtonClass}>
                  Reactivate
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Suspended member pages" className="flex gap-2">
          {list.page > 1 && (
            <Link
              href={`/users?members=${list.page - 1}`}
              className={secondaryButtonClass}
            >
              Previous
            </Link>
          )}
          {list.page < pages && (
            <Link
              href={`/users?members=${list.page + 1}`}
              className={secondaryButtonClass}
            >
              Next
            </Link>
          )}
        </nav>
      )}
    </Card>
  );
}
