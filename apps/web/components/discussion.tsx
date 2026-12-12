"use client";

import { COMMENT_LIMITS } from "@repo/content";
import type {
  MyCommentsResponse,
  PublicComment,
  PublicCommentListResponse,
} from "@repo/types";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  buttonClass,
  ErrorText,
  MemberState,
  secondaryButtonClass,
} from "@/components/member-state";
import { apiGetPublic } from "@/lib/api";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

const field =
  "w-full rounded-md border bg-background px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const link = "text-sm underline underline-offset-4";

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
    <form className="space-y-2" onSubmit={(e) => void submit(e)}>
      <label className="block text-sm font-medium">
        {label}
        <textarea
          className={`${field} mt-1 min-h-24`}
          value={body}
          required
          disabled={busy}
          maxLength={COMMENT_LIMITS.body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {action.error !== null && <ErrorText>{action.error}</ErrorText>}
      <div className="flex gap-2">
        <button type="submit" className={buttonClass} disabled={busy}>
          {busy ? "Sending…" : "Post"}
        </button>
        {onCancel && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={onCancel}
          >
            Cancel
          </button>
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
    <div className="space-y-2">
      {comment.body === null ? (
        <p className="text-sm text-muted-foreground italic">Removed</p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-medium">{comment.author}</span>{" "}
            <span className="text-muted-foreground">
              · {when.format(new Date(comment.createdAt))}
              {comment.edited && " · edited"}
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
            <p className="break-words whitespace-pre-line">{comment.body}</p>
          )}
        </>
      )}

      {mine !== null && comment.body !== null && mode === undefined && (
        <div className="flex flex-wrap gap-3">
          {canReply && mine.canComment && (
            <button
              type="button"
              className={link}
              onClick={() => open("reply")}
            >
              Reply
            </button>
          )}
          {own?.editableUntil != null && (
            <button type="button" className={link} onClick={() => open("edit")}>
              Edit
            </button>
          )}
          {own !== undefined && (
            <button
              type="button"
              className={link}
              onClick={() => open("delete")}
            >
              Delete
            </button>
          )}
          {own === undefined && !reported && (
            <button
              type="button"
              className={link}
              onClick={() => open("report")}
            >
              Report
            </button>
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
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Delete your comment permanently?</span>
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={action.pending}
            onClick={() =>
              void send("DELETE", `/v1/public/comments/${comment.id}`)
            }
          >
            Delete
          </button>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={close}
          >
            Keep it
          </button>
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
            <input
              className={`${field} mt-1`}
              value={reason}
              maxLength={COMMENT_LIMITS.reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              className={secondaryButtonClass}
              disabled={action.pending}
            >
              Send report
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={close}
            >
              Cancel
            </button>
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
    <section aria-labelledby="discussion" className="space-y-5">
      <h2 id="discussion" className="text-lg font-semibold">
        Discussion
      </h2>
      {list === undefined && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading comments…
        </p>
      )}
      {list === "failed" && (
        <div className="space-y-2">
          <ErrorText>Comments could not be loaded.</ErrorText>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => setVersion((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      )}
      {list !== undefined && list !== "failed" && (
        <>
          {list.total === 0 && (
            <p className="text-sm text-muted-foreground">No comments yet.</p>
          )}
          <ul className="divide-y">
            {list.items.map((comment) => (
              <li key={comment.id} className="space-y-3 py-4">
                <CommentItem
                  comment={comment}
                  slug={slug}
                  mine={mine}
                  canReply
                  changed={changed}
                />
                {comment.replies.length > 0 && (
                  <ul className="space-y-4 border-l-2 pl-4">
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
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Earlier
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                Later
              </button>
            </nav>
          )}
        </>
      )}

      <MemberState
        resource={me.resource}
        onRetry={me.reload}
        signedOut="Sign in to join the discussion."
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
