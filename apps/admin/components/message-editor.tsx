"use client";

import type { MessageAction, MessageDetail } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { ScriptureEditor } from "@repo/ui/components/scripture-editor";
import { toast } from "@repo/ui/components/sonner";
import { Spinner } from "@repo/ui/components/spinner";
import { Tabs, TabsList, TabsTrigger } from "@repo/ui/components/tabs";
import { Textarea } from "@repo/ui/components/textarea";
import { useUnsavedWarning } from "@repo/ui/hooks/use-unsaved-warning";
import {
  BoldIcon,
  CircleAlertIcon,
  EyeIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  MessageSquareTextIcon,
  PencilLineIcon,
  QuoteIcon,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  createMessageAction,
  saveMessageAction,
  transitionMessageAction,
  type ActionResult,
} from "@/app/(protected)/content/actions";
import { Card, Notice } from "@/components/admin-ui";
import { CoverUploader } from "@/components/cover-uploader";
import { SermonPreview } from "@/components/sermon-preview";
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

const TOOLBAR: { format: Format; label: string; icon: LucideIcon }[] = [
  { format: "heading", label: "Heading", icon: HeadingIcon },
  { format: "bold", label: "Bold", icon: BoldIcon },
  { format: "italic", label: "Italic", icon: ItalicIcon },
  { format: "quote", label: "Quote", icon: QuoteIcon },
  { format: "list", label: "Bulleted list", icon: ListIcon },
  { format: "numbered", label: "Numbered list", icon: ListOrderedIcon },
  { format: "link", label: "Link", icon: LinkIcon },
];

/**
 * Creates and edits one message. What the user may do (edit, which steps)
 * comes from the API's reply (`canEdit`, `actions`); this component only
 * shows it. The version the author last saw travels with every save and
 * step, so an out-of-date copy is refused instead of overwriting newer work.
 */
export function MessageEditor({
  initial,
  viewerId,
  topicSuggestions,
  uploadsEnabled,
}: {
  /** null: a new message. */
  initial: MessageDetail | null;
  /** The signed-in person, to say when they are reviewing their own work. */
  viewerId: string | null;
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
  const [tab, setTab] = useState<"write" | "preview">(
    // Someone who cannot edit came to read it.
    initial !== null && !initial.canEdit ? "preview" : "write",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);

  const canWrite = message === null || message.canEdit;
  // The page replaces this editor with the refreshed sermon. Until then
  // nothing can be typed or opened that would be lost with it.
  const [refreshing, startRefresh] = useTransition();
  const locked = busy || refreshing;
  const editable = canWrite && !locked;
  const dirty = isDirty(form, saved);
  const problems = validateForm(form);
  const hasProblems = Object.keys(problems).length > 0;

  // Unsaved text is the one thing the browser cannot get back.
  useUnsavedWarning(dirty);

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
    try {
      const result = await work();
      if (!result.ok) {
        setError(contentErrorMessage(result.code));
        return;
      }
      adopt(result.data);
      toast.success(done(result.data));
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
      () => "Sermon saved.",
    );
    if (next !== undefined && message === null) {
      router.replace(`/content/${next.id}`);
    }
  }

  async function act(action: MessageAction, note?: string) {
    if (message === null) return;
    await perform(
      () => transitionMessageAction(message.id, message.version, action, note),
      (next) => `Sermon status: ${STATUS_LABELS[next.status].toLowerCase()}.`,
    );
    startRefresh(() => router.refresh());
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

  const readOnly = message !== null && !message.canEdit;
  const label = "flex flex-col gap-2 text-sm font-medium";
  const lastReview = message?.reviews.reduce<
    MessageDetail["reviews"][number] | undefined
  >(
    (latest, review) =>
      latest === undefined || review.createdAt > latest.createdAt
        ? review
        : latest,
    undefined,
  );
  const needsAlt =
    canWrite && form.coverMediaId !== null && form.coverAlt.trim() === "";

  return (
    <div className="space-y-5">
      {error !== null && <Notice tone="destructive">{error}</Notice>}
      {message?.status === "CHANGES_REQUESTED" &&
        lastReview?.decision === "CHANGES_REQUESTED" && (
          <section
            aria-labelledby="feedback"
            className="rounded-xl border border-warning/30 bg-warning-soft p-5 sm:p-6"
          >
            <h2
              id="feedback"
              className="flex items-center gap-2.5 font-semibold text-warning"
            >
              <MessageSquareTextIcon aria-hidden className="size-5" />
              {lastReview.reviewer.name ?? "A reviewer"} asked for changes
            </h2>
            <p className="mt-2.5 max-w-3xl leading-relaxed break-words whitespace-pre-wrap">
              {lastReview.note}
            </p>
            {message.canEdit && (
              <p className="mt-3 text-sm text-muted-foreground">
                Make the changes, save, then submit the sermon for review again.
              </p>
            )}
          </section>
        )}
      {message !== null && !message.canEdit && (
        <Notice>
          {message.status === "SUBMITTED"
            ? message.actions.includes("approve")
              ? "This sermon is waiting for your review. Read it below, then approve it or request changes."
              : "This sermon is being reviewed and cannot be edited. Withdraw it from review to change it."
            : message.status === "ARCHIVED"
              ? "Archived sermons cannot be edited. Restore it as a draft first."
              : "You can read this sermon but not edit it."}
        </Notice>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="space-y-5">
          <Card
            title="Sermon"
            action={
              readOnly ? null : (
                <Tabs
                  value={tab}
                  onValueChange={(value) =>
                    setTab(value === "preview" ? "preview" : "write")
                  }
                >
                  <TabsList aria-label="Editor view">
                    <TabsTrigger value="write" aria-controls="sermon-panel">
                      <PencilLineIcon aria-hidden />
                      Write
                    </TabsTrigger>
                    <TabsTrigger value="preview" aria-controls="sermon-panel">
                      <EyeIcon aria-hidden />
                      Preview
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )
            }
          >
            <div
              id="sermon-panel"
              role="tabpanel"
              aria-label={tab === "write" ? "Write" : "Preview"}
              className="space-y-5"
            >
              {tab === "preview" ? (
                <SermonPreview
                  form={form}
                  coverUrl={coverPreview}
                  author={message?.author.name ?? null}
                />
              ) : (
                <>
                  <label className={label}>
                    Title
                    <Input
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
                    <Textarea
                      rows={2}
                      maxLength={500}
                      disabled={!editable}
                      value={form.excerpt}
                      onChange={(e) => set({ excerpt: e.target.value })}
                    />
                    <span className="flex justify-between gap-4 font-normal text-muted-foreground">
                      <span>Shown in lists and when the link is shared.</span>
                      <span className="tabular-nums">
                        {form.excerpt.length}/500
                      </span>
                    </span>
                  </label>
                  <div className="space-y-2">
                    <span className="text-sm font-medium" id="body-label">
                      Sermon text
                    </span>
                    <div className="overflow-hidden rounded-lg border border-input focus-within:ring-[3px] focus-within:ring-ring/50">
                      <div
                        className="flex gap-0.5 border-b bg-muted p-1"
                        role="toolbar"
                        aria-label="Formatting"
                      >
                        {TOOLBAR.map((item) => (
                          <Button
                            key={item.format}
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="min-w-0 flex-1 sm:flex-none"
                            title={item.label}
                            aria-label={item.label}
                            disabled={!editable}
                            onClick={() => format(item.format)}
                          >
                            <item.icon aria-hidden />
                          </Button>
                        ))}
                      </div>
                      <Textarea
                        ref={body}
                        aria-labelledby="body-label"
                        aria-describedby="body-help"
                        className="min-h-[28rem] rounded-none border-0 p-4 font-mono leading-7 shadow-none focus-visible:ring-0"
                        disabled={!editable}
                        value={form.body}
                        onChange={(e) => set({ body: e.target.value })}
                      />
                    </div>
                    <p id="body-help" className="text-sm text-muted-foreground">
                      Plain text with simple formatting: ## headings, **bold**,
                      *italic*, &gt; quotes, - lists, [links](https://…). Other
                      markup is shown as typed.
                    </p>
                  </div>
                </>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          {message !== null && (
            <WorkflowPanel
              message={message}
              own={viewerId !== null && message.author.id === viewerId}
              busy={locked}
              blocked={dirty}
              onAct={(action, note) => void act(action, note)}
            />
          )}
          {readOnly ? (
            message.cover !== null && (
              <Card title="Image description">
                <p className="text-sm">
                  {form.coverAlt.trim() === ""
                    ? "The cover image has no description. People who cannot see it will not know what it shows."
                    : form.coverAlt}
                </p>
              </Card>
            )
          ) : (
            <>
              <Card title="Cover image">
                <CoverUploader
                  enabled={uploadsEnabled}
                  disabled={!editable}
                  value={{
                    mediaId: form.coverMediaId,
                    previewUrl: coverPreview,
                  }}
                  onChange={(next) => {
                    set({ coverMediaId: next.mediaId });
                    setCoverPreview(next.previewUrl);
                  }}
                />
                {form.coverMediaId !== null && (
                  <label className={label}>
                    Describe the image
                    <Input
                      value={form.coverAlt}
                      maxLength={200}
                      disabled={!editable}
                      aria-describedby="alt-help"
                      placeholder="An open Bible on a wooden table"
                      onChange={(e) => set({ coverAlt: e.target.value })}
                    />
                    <span
                      id="alt-help"
                      className={
                        needsAlt
                          ? "flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-warning"
                          : "font-normal text-muted-foreground"
                      }
                    >
                      {needsAlt ? (
                        <>
                          <CircleAlertIcon
                            aria-hidden
                            className="mt-0.5 size-4 shrink-0"
                          />
                          Please add a description. People who cannot see the
                          image hear it read aloud.
                        </>
                      ) : (
                        "Read aloud to people who cannot see the image."
                      )}
                    </span>
                  </label>
                )}
              </Card>
              <Card title="Scripture">
                <ScriptureEditor
                  rows={form.scripture}
                  disabled={!editable}
                  onChange={(scripture) => set({ scripture })}
                />
                {problems.scripture !== undefined && (
                  <p className="text-sm text-destructive">
                    {problems.scripture}
                  </p>
                )}
              </Card>
              <Card title="Topics">
                <label className={label}>
                  Topics (comma separated, up to 5)
                  <Input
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
            </>
          )}
        </div>
      </div>

      {canWrite && (
        <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <Button
            type="button"
            disabled={locked || !dirty || hasProblems}
            onClick={() => void save()}
          >
            {locked && <Spinner aria-hidden />}
            {locked
              ? "Working…"
              : message === null
                ? "Create draft"
                : "Save changes"}
          </Button>
          <span role="status" className="text-sm text-muted-foreground">
            {dirty
              ? "Unsaved changes"
              : message === null
                ? ""
                : "All changes saved"}
          </span>
        </div>
      )}
    </div>
  );
}
