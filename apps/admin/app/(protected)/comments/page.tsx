import { auth } from "@clerk/nextjs/server";
import type {
  MeResponse,
  ModerationComment,
  ModerationListResponse,
  ModerationView,
  RestrictionListResponse,
} from "@repo/types";
import Link from "next/link";
import {
  Badge,
  Card,
  Feedback,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";
import {
  liftAction,
  moderateAction,
  restrictAction,
  suspendAccountAction,
} from "./actions";

const VIEWS: Record<ModerationView, string> = {
  reported: "Reported",
  hidden: "Hidden",
  all: "All comments",
};

function ActionButton({
  comment,
  action,
  label,
}: {
  comment: string;
  action: string;
  label: string;
}) {
  return (
    <form action={moderateAction}>
      <input type="hidden" name="commentId" value={comment} />
      <input type="hidden" name="action" value={action} />
      <button type="submit" className={secondaryButtonClass}>
        {label}
      </button>
    </form>
  );
}

function Entry({
  item,
  canSuspend,
}: {
  item: ModerationComment;
  canSuspend: boolean;
}) {
  const open = item.status === "VISIBLE" || item.status === "HIDDEN";
  return (
    <li className="space-y-2 py-4">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{item.author.name}</span>
        <span className="text-muted-foreground">
          on {item.sermon.title}
          {item.isReply && " (reply)"} ·{" "}
          {new Date(item.createdAt).toLocaleDateString()}
        </span>
        {item.status !== "VISIBLE" && (
          <Badge>{item.status.toLowerCase()}</Badge>
        )}
        {item.openReports > 0 && (
          <Badge tone="warning">
            {item.openReports} {item.openReports === 1 ? "report" : "reports"}
          </Badge>
        )}
        {item.author.restricted && <Badge>restricted</Badge>}
      </p>
      {item.body !== "" && (
        <p className="text-sm break-words whitespace-pre-line">{item.body}</p>
      )}
      {item.reasons.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-muted-foreground">
          {item.reasons.map((reason, i) => (
            <li key={i}>{reason}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {item.status === "VISIBLE" && (
          <ActionButton comment={item.id} action="hide" label="Hide" />
        )}
        {item.status === "HIDDEN" && (
          <ActionButton comment={item.id} action="restore" label="Restore" />
        )}
        {open && (
          <details>
            <summary className={`${secondaryButtonClass} cursor-pointer`}>
              Remove…
            </summary>
            <div className="pt-2">
              <ActionButton
                comment={item.id}
                action="remove"
                label="Confirm: erase this text"
              />
            </div>
          </details>
        )}
        {item.openReports > 0 && (
          <ActionButton
            comment={item.id}
            action="dismiss"
            label="Dismiss reports"
          />
        )}
        {!item.author.restricted && (
          <form action={restrictAction}>
            <input type="hidden" name="userId" value={item.author.userId} />
            <button type="submit" className={secondaryButtonClass}>
              Stop this member commenting
            </button>
          </form>
        )}
        {canSuspend && (
          <details>
            <summary className={`${secondaryButtonClass} cursor-pointer`}>
              Suspend account…
            </summary>
            <p className="pt-2 text-xs text-muted-foreground">
              The member loses access to their account. You can reactivate them
              under Accounts.
            </p>
            <form action={suspendAccountAction} className="pt-2">
              <input type="hidden" name="userId" value={item.author.userId} />
              <button type="submit" className={secondaryButtonClass}>
                Confirm suspension
              </button>
            </form>
          </details>
        )}
      </div>
    </li>
  );
}

export default async function CommentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = await searchParams;
  const view =
    (Object.keys(VIEWS) as ModerationView[]).find((v) => v === raw["view"]) ??
    "reported";
  const page = Math.max(
    Number.parseInt(typeof raw["page"] === "string" ? raw["page"] : "1", 10) ||
      1,
    1,
  );

  const [queue, restrictions, me] = await Promise.all([
    loadAdmin<ModerationListResponse>(
      `/v1/admin/comments?view=${view}&page=${page}&pageSize=20`,
    ),
    loadAdmin<RestrictionListResponse>("/v1/admin/comments/restrictions"),
    loadAdmin<MeResponse>("/v1/admin/me"),
  ]);
  if (!queue.ok) {
    return (
      <Page title="Comments">
        <Unavailable status={queue.status} code={queue.code} />
      </Page>
    );
  }
  const canSuspend = me.ok && me.data.permissions.includes("users.manage");
  const pages = Math.max(1, Math.ceil(queue.data.total / 20));

  return (
    <Page
      title="Comments"
      intro="Comments appear immediately; moderate them here."
    >
      <Feedback searchParams={raw} />
      <nav aria-label="Views" className="flex gap-2">
        {Object.entries(VIEWS).map(([key, label]) => (
          <Link
            key={key}
            href={`/comments?view=${key}`}
            aria-current={key === view ? "page" : undefined}
            className={`${secondaryButtonClass} ${key === view ? "bg-muted" : ""}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Card title={VIEWS[view]}>
        {queue.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing here.</p>
        ) : (
          <ul className="divide-y">
            {queue.data.items.map((item) => (
              <Entry key={item.id} item={item} canSuspend={canSuspend} />
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="flex gap-2">
            {page > 1 && (
              <Link
                href={`/comments?view=${view}&page=${page - 1}`}
                className={secondaryButtonClass}
              >
                Previous
              </Link>
            )}
            {page < pages && (
              <Link
                href={`/comments?view=${view}&page=${page + 1}`}
                className={secondaryButtonClass}
              >
                Next
              </Link>
            )}
          </nav>
        )}
      </Card>
      {restrictions.ok && restrictions.data.items.length > 0 && (
        <Card title="Members who cannot comment">
          <ul className="divide-y">
            {restrictions.data.items.map((r) => (
              <li
                key={r.userId}
                className="flex flex-wrap items-center gap-3 py-2 text-sm"
              >
                <span className="flex-1">{r.name}</span>
                <form action={liftAction}>
                  <input type="hidden" name="userId" value={r.userId} />
                  <button type="submit" className={secondaryButtonClass}>
                    Allow commenting
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
