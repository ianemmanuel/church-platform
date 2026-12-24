import type { SuspendedMemberListResponse } from "@repo/types";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import { UserRoundCheckIcon } from "lucide-react";
import { Card } from "@/components/admin-ui";
import { SubmitButton } from "@/components/confirm-action";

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
        <EmptyState
          icon={<UserRoundCheckIcon />}
          title="No member is suspended"
        >
          Members you suspend can be reactivated here.
        </EmptyState>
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
                <SubmitButton variant="outline" size="sm">
                  Reactivate
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={list.page}
        pages={pages}
        label="Suspended member pages"
        href={(target) => `/users?members=${target}`}
      />
    </Card>
  );
}
