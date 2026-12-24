/**
 * Messages (sermons): drafting, the editorial workflow, publication into
 * immutable revisions, and the public read model.
 *
 * Model in one paragraph: `messages` holds the editable WORKING COPY and its
 * workflow status. Publishing copies the approved working copy into a new
 * immutable `message_revisions` row and points `live_revision_id` at it. The
 * public site reads ONLY that revision. Editing a message that was approved or
 * published discards the approval (back to DRAFT) and leaves the live revision
 * untouched until a new revision is approved and published, or it is
 * unpublished/archived.
 *
 * Every mutation runs in one transaction under the message's advisory lock,
 * re-reads the row, checks the version the caller last saw (optimistic
 * concurrency) and the caller's permissions against the CURRENT state.
 */
import type {
  AuditAction,
  RevisionDetail,
  RevisionListResponse,
  RevisionSummary,
} from "@repo/types";
import { recordAudit, staffAudit } from "../audit/audit.js";
import {
  compareScriptureReferences,
  countWords,
  estimateReadingMinutes,
  plainText,
  slugify,
  type ScriptureReference,
} from "@repo/content";
import {
  MediaUploadStatus,
  MessageReviewDecision,
  MessageStatus as DbStatus,
  type DatabaseClient,
  type MediaUpload,
  type Prisma,
} from "@repo/db";
import type {
  ContentOverviewResponse,
  CoverImageDto,
  MessageAction,
  MessageDetail,
  MessageListItem,
  MessageListResponse,
  MessageStatus,
  PublicFacetsResponse,
  PublicMessage,
  PublicMessageListItem,
  PublicMessageListResponse,
  ReviewDto,
  ScriptureReferenceDto,
  TopicDto,
  TopicListResponse,
} from "@repo/types";
import {
  AuthorizationError,
  displayName,
  type Principal,
} from "../authorization/principal.js";
import { AppError, NotFoundError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { attachCover } from "../media/attach.js";
import type { MediaService } from "../media/media-service.js";
import {
  assertContentAccess,
  assertContentAuthor,
  canPublish,
  canReview,
  isEditor,
} from "./access.js";
import {
  normalizeFields,
  type MessageFields,
  type RawFields,
} from "./fields.js";
import { searchRevisions, type PublicListParams } from "./search.js";
import { escapeLike } from "./search.js";
import {
  allowedActions,
  APPROVAL_INVALIDATED_BY_EDIT,
  canEdit,
  isMessageAction,
  transitionFor,
  type WorkflowFacts,
} from "./workflow.js";

type Tx = Prisma.TransactionClient;

const messageInclude = {
  author: true,
  scripture: { orderBy: { position: "asc" } },
  topics: { include: { topic: true } },
  coverMedia: true,
  liveRevision: { select: { number: true, publishedAt: true } },
  reviews: {
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { reviewer: true },
  },
} satisfies Prisma.MessageInclude;

type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

const listInclude = {
  author: true,
  liveRevision: { select: { number: true, publishedAt: true } },
} satisfies Prisma.MessageInclude;
type ListRow = Prisma.MessageGetPayload<{ include: typeof listInclude }>;

export const publicInclude = {
  coverMedia: true,
  message: { select: { slug: true, firstPublishedAt: true } },
} satisfies Prisma.MessageRevisionInclude;
type RevisionRow = Prisma.MessageRevisionGetPayload<{
  include: typeof publicInclude;
}>;

export interface ListParams {
  q?: string | undefined;
  status?: MessageStatus | undefined;
  /** Only messages the caller authored. */
  mine?: boolean | undefined;
  page: number;
  pageSize: number;
}

export interface ContentService {
  overview(actor: Principal): Promise<ContentOverviewResponse>;
  list(actor: Principal, params: ListParams): Promise<MessageListResponse>;
  get(actor: Principal, id: string): Promise<MessageDetail>;
  /** Published snapshots, newest first. Read-only: history is immutable. */
  revisions(actor: Principal, id: string): Promise<RevisionListResponse>;
  revision(
    actor: Principal,
    id: string,
    number: number,
  ): Promise<RevisionDetail>;
  create(actor: Principal, input: RawFields): Promise<MessageDetail>;
  update(
    actor: Principal,
    id: string,
    input: { expectedVersion: number; fields: RawFields },
  ): Promise<MessageDetail>;
  transition(
    actor: Principal,
    id: string,
    action: string,
    input: { expectedVersion: number; note?: unknown },
  ): Promise<MessageDetail>;
  topics(actor: Principal): Promise<TopicListResponse>;

  publicList(params: PublicListParams): Promise<PublicMessageListResponse>;
  publicGet(slug: string): Promise<PublicMessage>;
  publicFacets(): Promise<PublicFacetsResponse>;
}

export interface ContentServiceDeps {
  db: DatabaseClient;
  media: MediaService;
  now?: () => Date;
}

// ---- helpers -----------------------------------------------------------------

const NOTE_MAX = 2000;

const conflict = () =>
  new AppError(
    409,
    "VERSION_CONFLICT",
    "This message was changed by someone else. Reload it and try again.",
  );

function factsFor(actor: Principal, row: MessageRow): WorkflowFacts {
  return {
    status: row.status,
    isAuthor: actor.userId !== null && row.authorId === actor.userId,
    canSubmit: actor.permissions.has("content.submit"),
    canEditOwn: actor.permissions.has("content.edit_own"),
    canReview: canReview(actor),
    canPublish: canPublish(actor),
    isEditor: isEditor(actor),
    hasLive: row.liveRevisionId !== null,
  };
}

/** Authors see their own messages; reviewers and publishers see submitted ones. */
function canView(actor: Principal, row: MessageRow): boolean {
  if (actor.userId === null) return false;
  if (row.authorId === actor.userId) return true;
  return (canReview(actor) || canPublish(actor)) && row.submittedAt !== null;
}

function visibleWhere(actor: Principal): Prisma.MessageWhereInput {
  const own: Prisma.MessageWhereInput = { authorId: actor.userId ?? "" };
  return canReview(actor) || canPublish(actor)
    ? { OR: [own, { submittedAt: { not: null } }] }
    : own;
}

const scriptureDtos = (
  rows: readonly {
    book: string;
    chapter: number;
    verseStart: number | null;
    verseEnd: number | null;
  }[],
): ScriptureReferenceDto[] =>
  rows.map((r) => ({
    book: r.book,
    chapter: r.chapter,
    verseStart: r.verseStart,
    verseEnd: r.verseEnd,
  }));

/** Reads a Json column defensively (snapshots are ours, but never assume). */
function jsonScripture(value: Prisma.JsonValue): ScriptureReferenceDto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return [];
    }
    const { book, chapter, verseStart, verseEnd } = item as Record<
      string,
      unknown
    >;
    if (typeof book !== "string" || typeof chapter !== "number") return [];
    return [
      {
        book,
        chapter,
        verseStart: typeof verseStart === "number" ? verseStart : null,
        verseEnd: typeof verseEnd === "number" ? verseEnd : null,
      },
    ];
  });
}

function jsonTopics(value: Prisma.JsonValue): TopicDto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return [];
    }
    const { slug, name } = item as Record<string, unknown>;
    return typeof slug === "string" && typeof name === "string"
      ? [{ slug, name }]
      : [];
  });
}

function coverDto(
  media: Pick<MediaUpload, "id" | "verifiedWidth" | "verifiedHeight"> | null,
  urls: Map<string, string>,
  alt: string | null,
  fallbackAlt: string,
): CoverImageDto | null {
  if (media === null) return null;
  const url = urls.get(media.id);
  if (url === undefined) return null;
  return {
    url,
    width: media.verifiedWidth,
    height: media.verifiedHeight,
    alt: alt ?? fallbackAlt,
  };
}

function reviewDto(row: MessageRow["reviews"][number]): ReviewDto {
  return {
    id: row.id,
    decision: row.decision,
    note: row.note,
    reviewer: { id: row.reviewerId, name: displayName(row.reviewer) },
    messageVersion: row.messageVersion,
    createdAt: row.createdAt.toISOString(),
  };
}

const revisionInclude = {
  approvedBy: true,
  publishedBy: true,
} satisfies Prisma.MessageRevisionInclude;
type HistoryRow = Prisma.MessageRevisionGetPayload<{
  include: typeof revisionInclude;
}>;

const revisionSummary = (
  row: HistoryRow,
  liveRevisionId: string | null,
): RevisionSummary => ({
  number: row.number,
  title: row.title,
  authorName: row.authorName,
  approvedByName: displayName(row.approvedBy),
  publishedByName: displayName(row.publishedBy),
  approvedAt: row.approvedAt.toISOString(),
  publishedAt: row.publishedAt.toISOString(),
  isLive: row.id === liveRevisionId,
});

function listItem(row: MessageRow | ListRow): MessageListItem {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    status: row.status,
    author: { id: row.authorId, name: displayName(row.author) },
    updatedAt: row.updatedAt.toISOString(),
    submittedAt: row.submittedAt?.toISOString() ?? null,
    publishedAt: row.liveRevision?.publishedAt.toISOString() ?? null,
    isLive: row.liveRevisionId !== null,
    hasUnpublishedChanges:
      row.liveRevisionId !== null && row.status !== "PUBLISHED",
  };
}

async function uniqueSlug(
  tx: Tx,
  title: string,
  ownId?: string,
): Promise<string> {
  const base = slugify(title) || "message";
  for (let n = 1; n < 1000; n += 1) {
    const candidate = n === 1 ? base : `${base.slice(0, 90)}-${n}`;
    const taken = await tx.message.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (taken === null || taken.id === ownId) return candidate;
  }
  throw new AppError(409, "SLUG_UNAVAILABLE", "Choose a different title.");
}

/** Creates missing topics (race-safe) and returns their ids. */
async function topicIds(
  tx: Tx,
  topics: readonly { name: string; slug: string }[],
): Promise<string[]> {
  if (topics.length === 0) return [];
  await tx.topic.createMany({
    data: topics.map((t) => ({ slug: t.slug, name: t.name })),
    skipDuplicates: true,
  });
  const rows = await tx.topic.findMany({
    where: { slug: { in: topics.map((t) => t.slug) } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

const sameRefs = (a: ScriptureReference[], b: ScriptureReference[]): boolean =>
  a.length === b.length &&
  a.every(
    (x, i) => compareScriptureReferences(x, b[i] as ScriptureReference) === 0,
  );

const topicKey = (topics: readonly { slug: string }[]): string =>
  topics
    .map((t) => t.slug)
    .sort()
    .join("|");

/** The working-copy fields of a loaded row, canonical form. */
function currentFields(row: MessageRow): MessageFields {
  return {
    title: row.title,
    excerpt: row.excerpt,
    body: row.body,
    coverAlt: row.coverAlt,
    coverMediaId: row.coverMediaId,
    scripture: row.scripture.map((s) => ({
      book: s.book,
      chapter: s.chapter,
      verseStart: s.verseStart,
      verseEnd: s.verseEnd,
    })),
    topics: row.topics
      .map((t) => ({ name: t.topic.name, slug: t.topic.slug }))
      .sort((a, b) => a.slug.localeCompare(b.slug)),
  };
}

function incomplete(
  fields: Pick<MessageFields, "title" | "excerpt" | "body">,
): string | null {
  if (fields.title.trim() === "") return "A title is required.";
  if (fields.excerpt.trim() === "") return "A short summary is required.";
  if (countWords(plainText(fields.body)) < 1) {
    return "The message text is empty.";
  }
  return null;
}

// ---- wording for refusals ---------------------------------------------------------

function requiredPermission(action: MessageAction) {
  switch (action) {
    case "submit":
    case "withdraw":
      return "content.submit" as const;
    case "requestChanges":
    case "approve":
      return "content.review" as const;
    default:
      return "content.publish" as const;
  }
}

/** A status in which `action` would be allowed (to tell 403 from 409). */
function statusWhereAllowed(action: MessageAction): MessageStatus {
  switch (action) {
    case "submit":
      return "DRAFT";
    case "withdraw":
    case "requestChanges":
    case "approve":
      return "SUBMITTED";
    case "publish":
      return "APPROVED";
    case "restore":
      return "ARCHIVED";
    default:
      return "PUBLISHED";
  }
}

const pastTense = (action: MessageAction): string =>
  ({
    submit: "submitted",
    withdraw: "withdrawn",
    requestChanges: "sent back for changes",
    approve: "approved",
    publish: "published",
    unpublish: "unpublished",
    archive: "archived",
    restore: "restored",
  })[action];

function publicItem(
  r: RevisionRow,
  urls: Map<string, string>,
): PublicMessageListItem {
  return {
    slug: r.message.slug,
    title: r.title,
    excerpt: r.excerpt,
    // The ORIGINAL publication date: republishing a correction must not make
    // an old sermon look new or move it in the archive.
    publishedAt: (r.message.firstPublishedAt ?? r.publishedAt).toISOString(),
    readingMinutes: r.readingMinutes,
    authorName: r.authorName,
    cover: coverDto(r.coverMedia, urls, r.coverAlt, r.title),
    scripture: jsonScripture(r.scripture),
    topics: jsonTopics(r.topics),
  };
}

/** Live revisions as public list items, in the order given. */
export async function publicItems(
  media: ContentServiceDeps["media"],
  rows: readonly RevisionRow[],
): Promise<PublicMessageListItem[]> {
  const urls = await media.readUrls(
    rows.flatMap((r) => (r.coverMedia === null ? [] : [r.coverMedia])),
  );
  return rows.map((r) => publicItem(r, urls));
}

// ---- service ------------------------------------------------------------------

const TRANSITION_EVENT = {
  submit: "sermon.submitted",
  withdraw: "sermon.withdrawn",
  requestChanges: "sermon.changes_requested",
  approve: "sermon.approved",
  publish: "sermon.published",
  unpublish: "sermon.unpublished",
  archive: "sermon.archived",
  restore: "sermon.restored",
} as const satisfies Record<MessageAction, AuditAction>;

export function createContentService(deps: ContentServiceDeps): ContentService {
  const { db, media } = deps;
  const now = deps.now ?? (() => new Date());

  async function detail(
    actor: Principal,
    row: MessageRow,
  ): Promise<MessageDetail> {
    const urls = await media.readUrls(
      row.coverMedia === null ? [] : [row.coverMedia],
    );
    const facts = factsFor(actor, row);
    return {
      ...listItem(row),
      body: row.body,
      readingMinutes: row.readingMinutes,
      version: row.version,
      scripture: scriptureDtos(row.scripture),
      topics: row.topics
        .map((t) => ({ slug: t.topic.slug, name: t.topic.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      coverMediaId: row.coverMediaId,
      cover: coverDto(row.coverMedia, urls, row.coverAlt, row.title),
      coverAlt: row.coverAlt,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      liveRevisionNumber: row.liveRevision?.number ?? null,
      reviews: row.reviews.map(reviewDto),
      actions: allowedActions(facts),
      canEdit: canEdit(facts),
    };
  }

  async function load(
    tx: Tx | DatabaseClient,
    id: string,
  ): Promise<MessageRow | null> {
    return tx.message.findUnique({ where: { id }, include: messageInclude });
  }

  /** Locked load for a mutation: hides what the caller may not see, checks the version. */
  async function loadForUpdate(
    tx: Tx,
    actor: Principal,
    id: string,
    expectedVersion: number,
  ): Promise<MessageRow> {
    await lock(tx, LockKeys.message(id));
    const row = await load(tx, id);
    if (row === null || !canView(actor, row)) throw new NotFoundError();
    if (row.version !== expectedVersion) throw conflict();
    return row;
  }

  async function replaceScriptureAndTopics(
    tx: Tx,
    messageId: string,
    fields: Pick<MessageFields, "scripture" | "topics">,
    what: { scripture: boolean; topics: boolean },
  ): Promise<void> {
    if (what.scripture) {
      await tx.messageScriptureReference.deleteMany({ where: { messageId } });
      await tx.messageScriptureReference.createMany({
        data: fields.scripture.map((s, position) => ({
          messageId,
          position,
          book: s.book,
          chapter: s.chapter,
          verseStart: s.verseStart,
          verseEnd: s.verseEnd,
        })),
      });
    }
    if (what.topics) {
      const ids = await topicIds(tx, fields.topics);
      await tx.messageTopic.deleteMany({ where: { messageId } });
      await tx.messageTopic.createMany({
        data: ids.map((topicId) => ({ messageId, topicId })),
      });
    }
  }

  /** A sermon's history is visible to exactly those who may see the sermon. */
  async function viewable(actor: Principal, id: string) {
    assertContentAccess(actor);
    const row = await load(db, id);
    if (row === null || !canView(actor, row)) throw new NotFoundError();
    return row;
  }

  return {
    // ---- privileged: revision history (read-only) ------------------------------
    async revisions(actor, id) {
      const message = await viewable(actor, id);
      const rows = await db.messageRevision.findMany({
        where: { messageId: id },
        include: revisionInclude,
        orderBy: { number: "desc" },
      });
      return {
        messageId: id,
        currentTitle: message.title,
        currentStatus: message.status,
        items: rows.map((r) => revisionSummary(r, message.liveRevisionId)),
      };
    },

    async revision(actor, id, number) {
      const message = await viewable(actor, id);
      const row = await db.messageRevision.findUnique({
        where: { messageId_number: { messageId: id, number } },
        include: { ...revisionInclude, coverMedia: true },
      });
      if (row === null) throw new NotFoundError();
      const urls = await media.readUrls(
        row.coverMedia === null ? [] : [row.coverMedia],
      );
      return {
        ...revisionSummary(row, message.liveRevisionId),
        messageId: id,
        currentTitle: message.title,
        excerpt: row.excerpt,
        body: row.body,
        readingMinutes: row.readingMinutes,
        scripture: jsonScripture(row.scripture),
        topics: jsonTopics(row.topics),
        cover: coverDto(row.coverMedia, urls, row.coverAlt, row.title),
      };
    },

    // ---- privileged: reading ---------------------------------------------------
    async overview(actor) {
      assertContentAccess(actor);
      const where = visibleWhere(actor);
      const [groups, recent] = await Promise.all([
        db.message.groupBy({ by: ["status"], where, _count: { _all: true } }),
        db.message.findMany({
          where,
          include: listInclude,
          orderBy: { updatedAt: "desc" },
          take: 6,
        }),
      ]);
      const count = (status: DbStatus) =>
        groups.find((g) => g.status === status)?._count._all ?? 0;
      return {
        counts: {
          total: groups.reduce((sum, g) => sum + g._count._all, 0),
          drafts: count("DRAFT"),
          pendingReview: count("SUBMITTED"),
          changesRequested: count("CHANGES_REQUESTED"),
          approved: count("APPROVED"),
          published: count("PUBLISHED"),
          archived: count("ARCHIVED"),
        },
        recent: recent.map(listItem),
      };
    },

    async list(actor, params) {
      assertContentAccess(actor);
      const filters: Prisma.MessageWhereInput[] = [visibleWhere(actor)];
      if (params.mine === true) filters.push({ authorId: actor.userId });
      if (params.status !== undefined) filters.push({ status: params.status });
      const q = params.q?.trim();
      if (q !== undefined && q !== "") {
        const contains = {
          contains: escapeLike(q.slice(0, 100)),
          mode: "insensitive",
        } as const;
        filters.push({ OR: [{ title: contains }, { excerpt: contains }] });
      }
      const where: Prisma.MessageWhereInput = { AND: filters };
      const [total, rows] = await Promise.all([
        db.message.count({ where }),
        db.message.findMany({
          where,
          include: listInclude,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (params.page - 1) * params.pageSize,
          take: params.pageSize,
        }),
      ]);
      return {
        items: rows.map(listItem),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    async get(actor, id) {
      assertContentAccess(actor);
      const row = await load(db, id);
      if (row === null || !canView(actor, row)) throw new NotFoundError();
      return detail(actor, row);
    },

    async topics(actor) {
      assertContentAccess(actor);
      const rows = await db.topic.findMany({
        orderBy: { name: "asc" },
        take: 500,
      });
      return { topics: rows.map((t) => ({ slug: t.slug, name: t.name })) };
    },

    // ---- privileged: writing ---------------------------------------------------
    async create(actor, input) {
      assertContentAuthor(actor);
      if (!actor.permissions.has("content.submit")) {
        throw new AuthorizationError("content.submit");
      }
      const fields = normalizeFields(input);
      if (fields.title === undefined) {
        throw new AppError(400, "INVALID_FIELD", "A title is required.", {
          details: { field: "title" },
        });
      }
      const title = fields.title;

      const id = await db.$transaction(async (tx) => {
        const slug = await uniqueSlug(tx, title);
        const created = await tx.message.create({
          data: {
            slug,
            title,
            excerpt: fields.excerpt ?? "",
            body: fields.body ?? "",
            readingMinutes: estimateReadingMinutes(fields.body ?? ""),
            coverAlt: fields.coverAlt ?? null,
            authorId: actor.userId,
          },
        });
        await lock(tx, LockKeys.message(created.id));
        await replaceScriptureAndTopics(
          tx,
          created.id,
          { scripture: fields.scripture ?? [], topics: fields.topics ?? [] },
          { scripture: true, topics: true },
        );
        if (fields.coverMediaId !== undefined && fields.coverMediaId !== null) {
          await attachCover(tx, {
            actorUserId: actor.userId,
            messageId: created.id,
            mediaId: fields.coverMediaId,
          });
          await tx.message.update({
            where: { id: created.id },
            data: { coverMediaId: fields.coverMediaId },
          });
        }
        return created.id;
      });
      const row = await load(db, id);
      if (row === null) throw new NotFoundError();
      return detail(actor, row);
    },

    async update(actor, id, { expectedVersion, fields: rawFields }) {
      assertContentAccess(actor);
      const patch = normalizeFields(rawFields);
      const result = await db.$transaction(async (tx) => {
        const row = await loadForUpdate(tx, actor, id, expectedVersion);
        const facts = factsFor(actor, row);
        if (!canEdit(facts)) {
          if (row.status === "SUBMITTED" || row.status === "ARCHIVED") {
            throw new AppError(
              409,
              "NOT_EDITABLE",
              row.status === "SUBMITTED"
                ? "This message is under review. Withdraw it or wait for the review."
                : "Archived messages cannot be edited. Restore it first.",
            );
          }
          throw new AuthorizationError("content.edit_own");
        }

        const before = currentFields(row);
        const next: MessageFields = { ...before, ...patch };
        const scriptureChanged = !sameRefs(before.scripture, next.scripture);
        const topicsChanged = topicKey(before.topics) !== topicKey(next.topics);
        const changed =
          before.title !== next.title ||
          before.excerpt !== next.excerpt ||
          before.body !== next.body ||
          before.coverAlt !== next.coverAlt ||
          before.coverMediaId !== next.coverMediaId ||
          scriptureChanged ||
          topicsChanged;
        // Saving without changes must not discard an approval.
        if (!changed) return row;

        await replaceScriptureAndTopics(tx, id, next, {
          scripture: scriptureChanged,
          topics: topicsChanged,
        });
        if (
          next.coverMediaId !== null &&
          next.coverMediaId !== before.coverMediaId
        ) {
          await attachCover(tx, {
            actorUserId: actor.userId,
            messageId: id,
            mediaId: next.coverMediaId,
          });
        }
        const invalidates = APPROVAL_INVALIDATED_BY_EDIT.includes(row.status);
        const data: Prisma.MessageUncheckedUpdateInput = {
          title: next.title,
          excerpt: next.excerpt,
          body: next.body,
          readingMinutes: estimateReadingMinutes(next.body),
          coverAlt: next.coverAlt,
          coverMediaId: next.coverMediaId,
          version: { increment: 1 },
          // The URL follows the title until the first publication.
          ...(row.firstPublishedAt === null && before.title !== next.title
            ? { slug: await uniqueSlug(tx, next.title, id) }
            : {}),
          ...(invalidates
            ? { status: DbStatus.DRAFT, approvedAt: null, approvedById: null }
            : {}),
        };
        await tx.message.update({ where: { id }, data });
        if (invalidates && row.approvedAt !== null) {
          await recordAudit(tx, staffAudit(actor), {
            action: "sermon.approval_discarded",
            targetType: "sermon",
            targetId: id,
            metadata: { from: row.status },
          });
        }
        return load(tx, id);
      });
      if (result === null) throw new NotFoundError();
      return detail(actor, result);
    },

    async transition(actor, id, actionName, input) {
      assertContentAccess(actor);
      if (!isMessageAction(actionName)) throw new NotFoundError();
      const action: MessageAction = actionName;
      if (input.note !== undefined && typeof input.note !== "string") {
        throw new AppError(400, "INVALID_FIELD", "The note must be text.");
      }
      const note =
        typeof input.note === "string" ? input.note.trim() : undefined;
      if (note !== undefined && note.length > NOTE_MAX) {
        throw new AppError(
          400,
          "INVALID_FIELD",
          `Notes are limited to ${NOTE_MAX} characters.`,
        );
      }
      if (action === "requestChanges" && (note === undefined || note === "")) {
        throw new AppError(
          400,
          "NOTE_REQUIRED",
          "Say what the author should change.",
        );
      }

      const row = await db.$transaction(async (tx) => {
        const row = await loadForUpdate(tx, actor, id, input.expectedVersion);
        const facts = factsFor(actor, row);
        const transition = transitionFor(action, facts);
        if (transition === null) {
          // Lacking the permission is a 403; a wrong state is a 409.
          const permitted = transitionFor(action, {
            ...facts,
            status: statusWhereAllowed(action),
            hasLive: true,
          });
          throw permitted === null
            ? new AuthorizationError(requiredPermission(action))
            : new AppError(
                409,
                "INVALID_TRANSITION",
                `This message cannot be ${pastTense(action)} while it is ${row.status.toLowerCase().replace("_", " ")}.`,
              );
        }
        const at = now();
        const actorId = actor.userId;
        const base = { version: { increment: 1 } } as const;

        switch (action) {
          case "submit": {
            const problem = incomplete(currentFields(row));
            if (problem !== null)
              throw new AppError(422, "INCOMPLETE", problem);
            await tx.message.update({
              where: { id },
              data: { ...base, status: DbStatus.SUBMITTED, submittedAt: at },
            });
            break;
          }
          case "withdraw":
            await tx.message.update({
              where: { id },
              data: { ...base, status: DbStatus.DRAFT },
            });
            break;
          case "requestChanges":
          case "approve": {
            const approving = action === "approve";
            await tx.messageReview.create({
              data: {
                messageId: id,
                reviewerId: actorId,
                decision: approving
                  ? MessageReviewDecision.APPROVED
                  : MessageReviewDecision.CHANGES_REQUESTED,
                note: note === undefined || note === "" ? null : note,
                messageVersion: row.version,
              },
            });
            await tx.message.update({
              where: { id },
              data: approving
                ? {
                    ...base,
                    status: DbStatus.APPROVED,
                    approvedAt: at,
                    approvedById: actorId,
                  }
                : { ...base, status: DbStatus.CHANGES_REQUESTED },
            });
            break;
          }
          case "publish": {
            const problem = incomplete(currentFields(row));
            if (problem !== null)
              throw new AppError(422, "INCOMPLETE", problem);
            if (row.approvedAt === null || row.approvedById === null) {
              throw new AppError(
                409,
                "NOT_APPROVED",
                "This message is not approved.",
              );
            }
            if (
              row.coverMedia !== null &&
              row.coverMedia.status !== MediaUploadStatus.ATTACHED
            ) {
              throw new AppError(
                409,
                "COVER_UNAVAILABLE",
                "The cover image is no longer available. Choose it again.",
              );
            }
            const fields = currentFields(row);
            const last = await tx.messageRevision.aggregate({
              where: { messageId: id },
              _max: { number: true },
            });
            const revision = await tx.messageRevision.create({
              data: {
                messageId: id,
                number: (last._max.number ?? 0) + 1,
                title: row.title,
                excerpt: row.excerpt,
                body: row.body,
                readingMinutes: row.readingMinutes,
                coverMediaId: row.coverMediaId,
                coverAlt: row.coverAlt,
                scripture: fields.scripture.map((s) => ({ ...s })),
                scriptureBooks: [
                  ...new Set(fields.scripture.map((s) => s.book)),
                ],
                topics: fields.topics.map((t) => ({
                  slug: t.slug,
                  name: t.name,
                })),
                topicSlugs: fields.topics.map((t) => t.slug),
                authorName: displayName(row.author) ?? "Church",
                authorId: row.authorId,
                approvedById: row.approvedById,
                approvedAt: row.approvedAt,
                publishedById: actorId,
                publishedAt: at,
              },
            });
            await tx.messageRevisionReference.createMany({
              data: fields.scripture.map((s, position) => ({
                revisionId: revision.id,
                position,
                ...s,
              })),
            });
            await tx.message.update({
              where: { id },
              data: {
                ...base,
                status: DbStatus.PUBLISHED,
                liveRevisionId: revision.id,
                firstPublishedAt: row.firstPublishedAt ?? at,
              },
            });
            break;
          }
          case "unpublish":
            await tx.message.update({
              where: { id },
              data: {
                ...base,
                liveRevisionId: null,
                ...(row.status === "PUBLISHED"
                  ? { status: DbStatus.UNPUBLISHED }
                  : {}),
              },
            });
            break;
          case "archive":
            await tx.message.update({
              where: { id },
              data: {
                ...base,
                status: DbStatus.ARCHIVED,
                liveRevisionId: null,
                archivedAt: at,
              },
            });
            break;
          case "restore":
            // Back to DRAFT; the earlier approval no longer stands.
            await tx.message.update({
              where: { id },
              data: {
                ...base,
                status: DbStatus.DRAFT,
                archivedAt: null,
                approvedAt: null,
                approvedById: null,
              },
            });
            break;
        }
        const next = await load(tx, id);
        await recordAudit(tx, staffAudit(actor), {
          action: TRANSITION_EVENT[action],
          targetType: "sermon",
          targetId: id,
          metadata: { from: row.status, to: next?.status ?? null },
        });
        return next;
      });
      if (row === null) throw new NotFoundError();
      return detail(actor, row);
    },

    // ---- public ------------------------------------------------------------------
    async publicList(params) {
      const { ids, total, sort, reference } = await searchRevisions(db, params);
      const found = await db.messageRevision.findMany({
        where: { id: { in: ids } },
        include: publicInclude,
      });
      const byId = new Map(found.map((r) => [r.id, r]));
      const rows = ids.flatMap((id) => byId.get(id) ?? []);
      return {
        items: await publicItems(media, rows),
        page: params.page,
        pageSize: params.pageSize,
        total,
        sort,
        reference,
      };
    },

    async publicGet(slug) {
      const message = await db.message.findUnique({
        where: { slug },
        select: {
          liveRevision: { include: publicInclude },
        },
      });
      const revision = message?.liveRevision;
      if (revision === null || revision === undefined) {
        throw new NotFoundError();
      }
      const urls = await media.readUrls(
        revision.coverMedia === null ? [] : [revision.coverMedia],
      );
      return { ...publicItem(revision, urls), body: revision.body };
    },

    async publicFacets() {
      const rows = await db.messageRevision.findMany({
        where: { liveFor: { isNot: null } },
        select: { topics: true, scriptureBooks: true },
      });
      const topics = new Map<string, TopicDto & { count: number }>();
      const books = new Map<string, number>();
      for (const row of rows) {
        for (const topic of jsonTopics(row.topics)) {
          const entry = topics.get(topic.slug);
          if (entry === undefined) {
            topics.set(topic.slug, { ...topic, count: 1 });
          } else entry.count += 1;
        }
        for (const book of row.scriptureBooks) {
          books.set(book, (books.get(book) ?? 0) + 1);
        }
      }
      return {
        topics: [...topics.values()].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
        books: [...books.entries()].map(([book, count]) => ({ book, count })),
      };
    },
  };
}
