import type { ModerationComment } from "@repo/types";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Badge } from "@repo/ui/components/badge";
import {
  BanIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  FlagIcon,
  Trash2Icon,
  UserXIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  moderateAction,
  restrictAction,
  suspendAccountAction,
} from "@/app/(protected)/comments/actions";
import { ConfirmAction, SubmitButton } from "@/components/confirm-action";
import { ago, initials } from "@/lib/format";

function ActionButton({
  comment,
  action,
  children,
}: {
  comment: string;
  action: string;
  children: ReactNode;
}) {
  return (
    <form action={moderateAction}>
      <input type="hidden" name="commentId" value={comment} />
      <input type="hidden" name="action" value={action} />
      <SubmitButton variant="outline" size="sm">
        {children}
      </SubmitButton>
    </form>
  );
}

const STATUS_TEXT: Partial<Record<ModerationComment["status"], string>> = {
  HIDDEN: "Hidden",
  REMOVED: "Removed",
  DELETED: "Deleted by its author",
};

/** One comment with the steps its state allows. Fades while a step runs. */
export function ModerationEntry({
  item,
  canSuspend,
  brief = false,
}: {
  item: ModerationComment;
  canSuspend: boolean;
  /** On the overview: the quick decisions only. */
  brief?: boolean;
}) {
  const open = item.status === "VISIBLE" || item.status === "HIDDEN";
  const state = STATUS_TEXT[item.status];
  return (
    <li className="flex gap-3.5 py-4 transition-[opacity,translate] duration-(--duration-base) ease-calm first:pt-0 last:pb-0 has-data-[pending=true]:translate-x-1 has-data-[pending=true]:opacity-45">
      <Avatar aria-hidden className="size-9">
        <AvatarFallback className="bg-muted text-xs font-semibold">
          {initials(item.author.name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <span className="font-semibold">{item.author.name}</span>
          <time
            dateTime={item.createdAt}
            className="shrink-0 text-muted-foreground"
          >
            {ago(item.createdAt)}
          </time>
        </p>
        {item.body !== "" && (
          <p
            className={`text-sm leading-relaxed break-words whitespace-pre-line ${brief ? "line-clamp-3" : ""}`}
          >
            {item.body}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {item.isReply ? "Reply on" : "On"} {item.sermon.title}
        </p>
        {(state !== undefined ||
          item.openReports > 0 ||
          item.author.restricted) && (
          <p className="flex flex-wrap gap-1.5">
            {state !== undefined && (
              <Badge variant="muted">
                <EyeOffIcon aria-hidden />
                {state}
              </Badge>
            )}
            {item.openReports > 0 && (
              <Badge variant="warning">
                <FlagIcon aria-hidden />
                {item.openReports}{" "}
                {item.openReports === 1 ? "report" : "reports"}
              </Badge>
            )}
            {item.author.restricted && (
              <Badge variant="muted">
                <BanIcon aria-hidden />
                Cannot comment
              </Badge>
            )}
          </p>
        )}
        {item.reasons.length > 0 && !brief && (
          <ul className="space-y-1 border-l-2 border-warning/40 pl-3 text-sm text-muted-foreground">
            {item.reasons.map((reason, i) => (
              <li key={i}>“{reason}”</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          {item.openReports > 0 && (
            <ActionButton comment={item.id} action="dismiss">
              <CheckIcon aria-hidden className="text-success" />
              Keep comment
            </ActionButton>
          )}
          {item.status === "VISIBLE" && (
            <ActionButton comment={item.id} action="hide">
              <EyeOffIcon aria-hidden className="text-destructive" />
              Hide
            </ActionButton>
          )}
          {item.status === "HIDDEN" && (
            <ActionButton comment={item.id} action="restore">
              <EyeIcon aria-hidden />
              Show again
            </ActionButton>
          )}
          {open && !brief && (
            <ConfirmAction
              action={moderateAction}
              fields={{ commentId: item.id, action: "remove" }}
              size="sm"
              trigger={
                <>
                  <Trash2Icon aria-hidden />
                  Remove
                </>
              }
              title="Remove this comment for good?"
              description="Its text is erased and cannot be brought back. To take it off the site for now, hide it instead."
              confirm="Remove comment"
            />
          )}
          {!item.author.restricted && !brief && (
            <ConfirmAction
              action={restrictAction}
              fields={{ userId: item.author.userId }}
              size="sm"
              trigger={
                <>
                  <BanIcon aria-hidden />
                  Stop commenting
                </>
              }
              title={`Stop ${item.author.name} from commenting?`}
              description="They can still sign in, read and keep notes. You can allow commenting again on this page."
              confirm="Stop commenting"
            />
          )}
          {canSuspend && !brief && (
            <ConfirmAction
              action={suspendAccountAction}
              fields={{ userId: item.author.userId }}
              size="sm"
              trigger={
                <>
                  <UserXIcon aria-hidden />
                  Suspend account
                </>
              }
              title={`Suspend ${item.author.name}’s account?`}
              description="The member loses access to their account, plans and notes. You can reactivate them under Accounts."
              confirm="Suspend account"
            />
          )}
        </div>
      </div>
    </li>
  );
}
