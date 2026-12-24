"use client";

import { COMMENT_LIMITS } from "@repo/content";
import type {
  MyCommentsResponse,
  PublicComment,
  PublicCommentListResponse,
} from "@repo/types";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { Skeleton } from "@repo/ui/components/skeleton";
import { Textarea } from "@repo/ui/components/textarea";
import { MessagesSquareIcon } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ErrorText, MemberState } from "@/components/member-state";
import { apiGetPublic } from "@/lib/api";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

type Action = ReturnType<typeof useMemberAction>;
type Mine = MyCommentsResponse | null;

function Composer({
  label,
  initial = "",
  action,
  onSubmit,
  onCancel,
}: {
  label: string;
  initial?: string;
  action: Action;
  onSubmit: (body: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(initial);
  // Longer than the request itself: a new comment's page is loaded afterwards.
  const [sending, setSending] = useState(false);
  const busy = sending || action.pending;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    try {
      if (await onSubmit(body)) setBody("");
    } finally {
      setSending(false);
    }
  }
  return (
    <form className="space-y-3" onSubmit={(e) => void submit(e)}>
      <label className="block text-sm font-medium">
        {label}
        <Textarea
          className="mt-2 min-h-28"
          value={body}
          required
          disabled={busy}
          maxLength={COMMENT_LIMITS.body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {action.error !== null && <ErrorText>{action.error}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : "Post"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function CommentItem({
  comment,
  slug,
  mine,
  canReply,
  changed,
}: {
  comment: PublicComment;
  slug: string;
  mine: Mine;
  canReply: boolean;
  changed: () => void;
}) {
  const [mode, setMode] = useState<"reply" | "edit" | "delete" | "report">();
  const [reported, setReported] = useState(false);
  const [reason, setReason] = useState("");
  const action = useMemberAction();
  const own = mine?.comments.find((c) => c.id === comment.id);
  const close = () => {
    setMode(undefined);
    action.setError(null);
  };
  const open = (next: typeof mode) => {
    action.setError(null);
    setMode(next);
  };

  async function send(
    method: "POST" | "PATCH" | "DELETE",
    path: `/v1/public/${string}`,
    body?: unknown,
  ) {
    const result = await action.run(method, path, body);
    if (result === null) return false;
    close();
    changed();
    return true;
  }

  return (
    <div className="space-y-3">
      {comment.body === null ? (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground italic">
          Removed
        </p>
      ) : (
        <>
          <p className="flex items-center gap-3 text-sm">
            <Avatar aria-hidden className="size-9">
              <AvatarFallback className="bg-ivory-deep font-semibold text-gold-strong">
                {(comment.author ?? "M").slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="leading-snug">
              <span className="block font-semibold">{comment.author}</span>
              <span className="text-muted-foreground">
                {when.format(new Date(comment.createdAt))}
                {comment.edited && ", edited"}
              </span>
            </span>
          </p>
          {mode === "edit" ? (
            <Composer
              label="Edit your comment"
              initial={comment.body}
              action={action}
              onCancel={close}
              onSubmit={(body) =>
                send("PATCH", `/v1/public/comments/${comment.id}`, { body })
              }
            />
          ) : (
            // Plain text only: rendered as text, never as markup or links.
            <p className="leading-relaxed break-words whitespace-pre-line">
              {comment.body}
            </p>
          )}
        </>
      )}

      {mine !== null && comment.body !== null && mode === undefined && (
        <div className="flex flex-wrap items-center gap-1">
          {canReply && mine.canComment && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 text-muted-foreground not-first:ml-0"
              onClick={() => open("reply")}
            >
              Reply
            </Button>
          )}
          {own?.editableUntil != null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 text-muted-foreground not-first:ml-0"
              onClick={() => open("edit")}
            >
              Edit
            </Button>
          )}
          {own !== undefined && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 text-muted-foreground not-first:ml-0"
              onClick={() => open("delete")}
            >
              Delete
            </Button>
          )}
          {own === undefined && !reported && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 text-muted-foreground not-first:ml-0"
              onClick={() => open("report")}
            >
              Report
            </Button>
          )}
          {reported && (
            <span role="status" className="text-sm text-muted-foreground">
              Thank you. A moderator will look at it.
            </span>
          )}
        </div>
      )}

      {mode === "reply" && (
        <Composer
          label={`Reply to ${comment.author ?? "this comment"}`}
          action={action}
          onCancel={close}
          onSubmit={(body) =>
            send("POST", `/v1/public/sermons/${slug}/comments`, {
              body,
              replyTo: comment.id,
            })
          }
        />
      )}
      {mode === "delete" && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3.5 text-sm">
          <span className="mr-auto font-medium">
            Delete your comment permanently?
          </span>
          <Button
            type="button"
            variant="destructive"
            disabled={action.pending}
            onClick={() =>
              void send("DELETE", `/v1/public/comments/${comment.id}`)
            }
          >
            Delete
          </Button>
          <Button type="button" variant="outline" onClick={close}>
            Keep it
          </Button>
        </div>
      )}
      {mode === "report" && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send("POST", `/v1/public/comments/${comment.id}/reports`, {
              reason,
            }).then((sent) => sent && setReported(true));
          }}
        >
          <label className="block text-sm font-medium">
            Why are you reporting this? (optional)
            <Input
              className="mt-2"
              value={reason}
              maxLength={COMMENT_LIMITS.reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button type="submit" variant="outline" disabled={action.pending}>
              Send report
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {mode !== "edit" && mode !== "reply" && action.error !== null && (
        <ErrorText>{action.error}</ErrorText>
      )}
    </div>
  );
}

/** A sermon's discussion, loaded after the (cacheable) sermon itself. */
export function Discussion({ slug }: { slug: string }) {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [list, setList] = useState<PublicCommentListResponse | "failed">();
  const me = useMemberResource<MyCommentsResponse>(
    `/v1/public/sermons/${slug}/comments/mine`,
  );
  const post = useMemberAction();
  const { refresh } = me;

  useEffect(() => {
    let stale = false;
    apiGetPublic<PublicCommentListResponse>(
      `/v1/content/messages/${slug}/comments?page=${page}`,
    ).then(
      (data) => !stale && setList(data),
      // Keep the comments (and any reply being written) if a refresh fails.
      () =>
        !stale &&
        setList((previous) =>
          previous && previous !== "failed" && previous.page === page
            ? previous
            : "failed",
        ),
    );
    return () => {
      stale = true;
    };
  }, [slug, page, version]);

  const changed = useCallback(() => {
    setVersion((n) => n + 1);
    refresh();
  }, [refresh]);

  /** New comments go last: show the page that now ends the discussion. */
  async function showNewest() {
    try {
      const fresh = await apiGetPublic<PublicCommentListResponse>(
        `/v1/content/messages/${slug}/comments?page=1`,
      );
      setPage(Math.max(1, Math.ceil(fresh.total / fresh.pageSize)));
    } catch {
      // The comment is posted; stay on this page.
    }
    changed();
  }

  const mine = me.resource.status === "ready" ? me.resource.data : null;
  const pages =
    list && list !== "failed"
      ? Math.max(1, Math.ceil(list.total / list.pageSize))
      : 1;

  return (
    <section aria-labelledby="discussion" className="space-y-6">
      <h2
        id="discussion"
        className="flex items-baseline gap-3 font-serif text-3xl font-medium tracking-tight"
      >
        Discussion
        {list !== undefined && list !== "failed" && list.total > 0 && (
          <span className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
            {list.total} {list.total === 1 ? "comment" : "comments"}
          </span>
        )}
      </h2>
      {list === undefined && (
        <div className="space-y-6">
          <span role="status" className="sr-only">
            Loading comments…
          </span>
          {[0, 1].map((i) => (
            <div key={i} className="space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="size-9 rounded-full" />
                <Skeleton className="h-4 w-32" />
              </div>
              <Skeleton className="h-4 w-11/12" />
            </div>
          ))}
        </div>
      )}
      {list === "failed" && (
        <div className="space-y-3">
          <ErrorText>Comments could not be loaded.</ErrorText>
          <Button
            type="button"
            variant="outline"
            onClick={() => setVersion((n) => n + 1)}
          >
            Try again
          </Button>
        </div>
      )}
      {list !== undefined && list !== "failed" && (
        <>
          {list.total === 0 && (
            <div className="flex items-center gap-4 rounded-lg border border-dashed border-border-strong px-5 py-6">
              <MessagesSquareIcon
                aria-hidden
                strokeWidth={1.5}
                className="size-7 shrink-0 text-gold"
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                <span className="block font-semibold text-foreground">
                  No comments yet.
                </span>
                Share what stood out to you.
              </p>
            </div>
          )}
          <ul className="divide-y">
            {list.items.map((comment) => (
              <li
                key={comment.id}
                className="space-y-5 py-6 first:pt-0 last:pb-0"
              >
                <CommentItem
                  comment={comment}
                  slug={slug}
                  mine={mine}
                  canReply
                  changed={changed}
                />
                {comment.replies.length > 0 && (
                  <ul className="ml-4 space-y-5 border-l-2 border-ivory-deep pl-5 sm:ml-12">
                    {comment.replies.map((reply) => (
                      <li key={reply.id}>
                        <CommentItem
                          comment={reply}
                          slug={slug}
                          mine={mine}
                          canReply={false}
                          changed={changed}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label="Comment pages" className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Earlier
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                Later
              </Button>
            </nav>
          )}
        </>
      )}

      <MemberState
        resource={me.resource}
        onRetry={me.reload}
        signedOut="Sign in to join the discussion."
        skeleton={<Skeleton className="h-28 rounded-lg" />}
      >
        {(data) =>
          data.canComment ? (
            <Composer
              label={`Comment as ${data.displayName}`}
              action={post}
              onSubmit={async (body) => {
                const result = await post.run(
                  "POST",
                  `/v1/public/sermons/${slug}/comments`,
                  { body },
                );
                if (result !== null) await showNewest();
                return result !== null;
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Commenting is turned off for your account.
            </p>
          )
        }
      </MemberState>
    </section>
  );
}
