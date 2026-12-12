"use client";

import type { MessageAction, MessageDetail } from "@repo/types";
import { MessageBody } from "@repo/ui/components/message-body";
import { ScriptureEditor } from "@repo/ui/components/scripture-editor";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  createMessageAction,
  saveMessageAction,
  transitionMessageAction,
  type ActionResult,
} from "@/app/(protected)/content/actions";
import {
  buttonClass,
  Card,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import { CoverUploader } from "@/components/cover-uploader";
import { WorkflowPanel } from "@/components/workflow-panel";
import { contentErrorMessage, STATUS_LABELS } from "@/lib/content-messages";
import { applyFormat, type Format } from "@/lib/markdown-toolbar";
import {
  emptyForm,
  fromDetail,
  isDirty,
  parseTopicInput,
  toFields,
  validateForm,
  type FormState,
} from "@/lib/message-form";

const TOOLBAR: { format: Format; label: string }[] = [
  { format: "heading", label: "Heading" },
  { format: "bold", label: "Bold" },
  { format: "italic", label: "Italic" },
  { format: "quote", label: "Quote" },
  { format: "list", label: "Bulleted list" },
  { format: "numbered", label: "Numbered list" },
  { format: "link", label: "Link" },
];

/**
 * Creates and edits one message. What the user may do (edit, which steps)
 * comes from the API's reply (`canEdit`, `actions`); this component only
 * shows it. The version the author last saw travels with every save and
 * step, so an out-of-date copy is refused instead of overwriting newer work.
 */
export function MessageEditor({
  initial,
  topicSuggestions,
  uploadsEnabled,
}: {
  /** null: a new message. */
  initial: MessageDetail | null;
  topicSuggestions: string[];
  uploadsEnabled: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<MessageDetail | null>(initial);
  const [saved, setSaved] = useState<FormState>(
    initial === null ? emptyForm() : fromDetail(initial),
  );
  const [form, setForm] = useState<FormState>(saved);
  const [topicText, setTopicText] = useState(saved.topics.join(", "));
  const [coverPreview, setCoverPreview] = useState<string | null>(
    initial?.cover?.url ?? null,
  );
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);

  const editable = message === null || message.canEdit;
  const dirty = isDirty(form, saved);
  const problems = validateForm(form);
  const hasProblems = Object.keys(problems).length > 0;

  // Unsaved text is the one thing the browser cannot get back.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<FormState>) =>
    setForm((current) => ({ ...current, ...patch }));

  function adopt(next: MessageDetail) {
    const state = fromDetail(next);
    setMessage(next);
    setSaved(state);
    setForm(state);
    setTopicText(state.topics.join(", "));
    setCoverPreview(next.cover?.url ?? null);
  }

  async function perform(
    work: () => Promise<ActionResult<MessageDetail>>,
    done: (next: MessageDetail) => string,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await work();
      if (!result.ok) {
        setError(contentErrorMessage(result.code));
        return;
      }
      adopt(result.data);
      setNotice(done(result.data));
      return result.data;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (hasProblems) return;
    const next = await perform(
      () =>
        message === null
          ? createMessageAction(toFields(form))
          : saveMessageAction(message.id, message.version, toFields(form)),
      () => "Saved.",
    );
    if (next !== undefined && message === null) {
      router.replace(`/content/${next.id}`);
    }
  }

  async function act(action: MessageAction, note?: string) {
    if (message === null) return;
    await perform(
      () => transitionMessageAction(message.id, message.version, action, note),
      (next) => `Now: ${STATUS_LABELS[next.status]}.`,
    );
    router.refresh();
  }

  function format(kind: Format) {
    const el = body.current;
    if (el === null) return;
    const edit = applyFormat(
      form.body,
      el.selectionStart,
      el.selectionEnd,
      kind,
    );
    set({ body: edit.text });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(edit.selectionStart, edit.selectionEnd);
    });
  }

  const label = "block space-y-1 text-sm font-medium";

  return (
    <div className="space-y-6">
      <div role="status" aria-live="polite" className="min-h-6 text-sm">
        {notice}
      </div>
      {error !== null && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {message !== null && !message.canEdit && (
        <p className="rounded-md border bg-muted p-3 text-sm">
          {message.status === "SUBMITTED"
            ? "This message is under review and cannot be edited. Withdraw it from review to change it."
            : message.status === "ARCHIVED"
              ? "Archived messages cannot be edited. Restore it as a draft first."
              : "You can read this message but not edit it."}
        </p>
      )}

      <Card title="Message">
        <label className={label}>
          Title
          <input
            className={`${inputClass} block w-full`}
            value={form.title}
            maxLength={200}
            disabled={!editable}
            aria-invalid={problems.title !== undefined && dirty}
            onChange={(e) => set({ title: e.target.value })}
          />
          {problems.title !== undefined && dirty && (
            <span className="text-destructive">{problems.title}</span>
          )}
        </label>
        <label className={label}>
          Short summary
          <textarea
            className={`${inputClass} block w-full`}
            rows={2}
            maxLength={500}
            disabled={!editable}
            value={form.excerpt}
            onChange={(e) => set({ excerpt: e.target.value })}
          />
          <span className="font-normal text-muted-foreground">
            Shown in lists and when the link is shared. {form.excerpt.length}
            /500
          </span>
        </label>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium" id="body-label">
              Message text
            </span>
            <div role="tablist" aria-label="Editor view" className="flex gap-1">
              {(["write", "preview"] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  aria-selected={tab === name}
                  className={tab === name ? buttonClass : secondaryButtonClass}
                  onClick={() => setTab(name)}
                >
                  {name === "write" ? "Write" : "Preview"}
                </button>
              ))}
            </div>
          </div>
          {tab === "write" ? (
            <>
              <div
                className="flex flex-wrap gap-1"
                role="toolbar"
                aria-label="Formatting"
              >
                {TOOLBAR.map((item) => (
                  <button
                    key={item.format}
                    type="button"
                    className={secondaryButtonClass}
                    disabled={!editable}
                    onClick={() => format(item.format)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <textarea
                ref={body}
                aria-labelledby="body-label"
                className={`${inputClass} block min-h-96 w-full font-mono leading-6`}
                disabled={!editable}
                value={form.body}
                onChange={(e) => set({ body: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Plain text with simple formatting: ## headings, **bold**,
                *italic*, &gt; quotes, - lists, [links](https://…). Other markup
                is shown as typed.
              </p>
            </>
          ) : (
            <div className="min-h-96 rounded-md border bg-background p-6">
              {form.body.trim() === "" ? (
                <p className="text-muted-foreground">Nothing to preview yet.</p>
              ) : (
                <MessageBody body={form.body} />
              )}
            </div>
          )}
        </div>
      </Card>

      <Card title="Scripture">
        <ScriptureEditor
          rows={form.scripture}
          disabled={!editable}
          onChange={(scripture) => set({ scripture })}
        />
        {problems.scripture !== undefined && (
          <p className="text-sm text-destructive">{problems.scripture}</p>
        )}
      </Card>

      <Card title="Topics">
        <label className={label}>
          Topics (comma separated, up to 5)
          <input
            className={`${inputClass} block w-full`}
            list="topic-suggestions"
            value={topicText}
            disabled={!editable}
            onChange={(e) => {
              setTopicText(e.target.value);
              set({ topics: parseTopicInput(e.target.value) });
            }}
            onBlur={() => setTopicText(form.topics.join(", "))}
          />
        </label>
        <datalist id="topic-suggestions">
          {topicSuggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {problems.topics !== undefined && (
          <p className="text-sm text-destructive">{problems.topics}</p>
        )}
      </Card>

      <Card title="Cover image">
        <CoverUploader
          enabled={uploadsEnabled}
          disabled={!editable}
          value={{ mediaId: form.coverMediaId, previewUrl: coverPreview }}
          onChange={(next) => {
            set({ coverMediaId: next.mediaId });
            setCoverPreview(next.previewUrl);
          }}
        />
        {form.coverMediaId !== null && (
          <label className={label}>
            Describe the image (alt text, for screen readers)
            <input
              className={`${inputClass} block w-full`}
              value={form.coverAlt}
              maxLength={200}
              disabled={!editable}
              onChange={(e) => set({ coverAlt: e.target.value })}
            />
          </label>
        )}
      </Card>

      <div className="sticky bottom-0 -mx-6 flex flex-wrap items-center gap-3 border-t bg-background/95 px-6 py-3 backdrop-blur">
        <button
          type="button"
          className={buttonClass}
          disabled={busy || !editable || !dirty || hasProblems}
          onClick={() => void save()}
        >
          {busy
            ? "Working…"
            : message === null
              ? "Create draft"
              : "Save changes"}
        </button>
        <span className="text-sm text-muted-foreground">
          {dirty
            ? "Unsaved changes"
            : message === null
              ? ""
              : "All changes saved"}
        </span>
        {message !== null && (
          <span className="ml-auto text-sm text-muted-foreground">
            {STATUS_LABELS[message.status]}
          </span>
        )}
      </div>

      {message !== null && (
        <WorkflowPanel
          message={message}
          busy={busy}
          blocked={dirty}
          onAct={(action, note) => void act(action, note)}
        />
      )}
    </div>
  );
}
