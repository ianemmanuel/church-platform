import type { MessageStatus } from "@repo/types";
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { z } from "zod";
import {
  forbidden,
  getPrincipal,
  requireAnyPermission,
} from "../../authorization/middleware.js";
import { AuthorizationError } from "../../authorization/principal.js";
import type { ContentService } from "../../content/messages.js";
import type { MediaService } from "../../media/media-service.js";
import { AppError, NotFoundError } from "../errors.js";

const STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "CHANGES_REQUESTED",
  "APPROVED",
  "PUBLISHED",
  "UNPUBLISHED",
  "ARCHIVED",
] as const satisfies readonly MessageStatus[];

const uuid = z.uuid();

// Field VALUES are validated by the service (content/fields.ts); these
// schemas only shape the request and reject unknown keys.
const fieldsShape = {
  title: z.unknown().optional(),
  excerpt: z.unknown().optional(),
  body: z.unknown().optional(),
  coverAlt: z.unknown().optional(),
  coverMediaId: z.unknown().optional(),
  scripture: z.unknown().optional(),
  topics: z.unknown().optional(),
};
const createBody = z.strictObject(fieldsShape);
const updateBody = z.strictObject({
  expectedVersion: z.number().int().min(1),
  ...fieldsShape,
});
const transitionBody = z.strictObject({
  expectedVersion: z.number().int().min(1),
  note: z.unknown().optional(),
});
const intentBody = z.strictObject({
  contentType: z.unknown(),
  fileName: z.unknown(),
  size: z.unknown(),
});

const adminListQuery = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  mine: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

const publicListQuery = z.object({
  q: z.string().max(100).optional(),
  topic: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(80)
    .optional(),
  book: z
    .string()
    .regex(/^[0-9A-Z]{3}$/)
    .optional(),
  chapter: z.coerce.number().int().min(1).max(150).optional(),
  verse: z.coerce.number().int().min(1).max(176).optional(),
  sort: z.enum(["relevance", "newest", "oldest"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(12),
});

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, "INVALID_REQUEST", "The request is not valid.");
  }
  return result.data;
}

function uuidParam(req: Request, name: string): string {
  const result = uuid.safeParse(req.params[name]);
  if (!result.success) throw new NotFoundError();
  return result.data;
}

type Handler = (req: Request, res: Response) => Promise<unknown>;

const wrap =
  (handler: Handler, cache: string) =>
  (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).then(
      (body) => {
        res.set("Cache-Control", cache).json(body ?? { ok: true });
      },
      (error: unknown) => {
        if (error instanceof AuthorizationError) {
          req.log.warn(
            { permission: error.permission },
            "Permission denied by service",
          );
          next(forbidden());
        } else next(error);
      },
    );
  };

const admin = (handler: Handler) => wrap(handler, "no-store");

export interface ContentRoutesDeps {
  content: ContentService;
  media: MediaService;
}

/**
 * Privileged content routes, mounted inside the administration router (after
 * authentication and loadPrincipal). The route-level check is the coarse
 * gate; every service method decides again from the message's current state.
 */
export function createContentAdminRouter({
  content,
  media,
}: ContentRoutesDeps): Router {
  const router = Router();
  router.use(
    requireAnyPermission(
      "content.submit",
      "content.edit_own",
      "content.review",
      "content.publish",
    ),
  );

  router.get(
    "/overview",
    admin((req) => content.overview(getPrincipal(req))),
  );
  router.get(
    "/topics",
    admin((req) => content.topics(getPrincipal(req))),
  );
  router.get(
    "/messages",
    admin((req) => {
      const q = parse(adminListQuery, req.query);
      return content.list(getPrincipal(req), {
        q: q.q,
        status: q.status,
        mine: q.mine === "true",
        page: q.page,
        pageSize: q.pageSize,
      });
    }),
  );
  router.post(
    "/messages",
    admin(async (req, res) => {
      const created = await content.create(
        getPrincipal(req),
        parse(createBody, req.body),
      );
      res.status(201);
      return created;
    }),
  );
  router.get(
    "/messages/:id",
    admin((req) => content.get(getPrincipal(req), uuidParam(req, "id"))),
  );
  router.patch(
    "/messages/:id",
    admin((req) => {
      const { expectedVersion, ...fields } = parse(updateBody, req.body);
      return content.update(getPrincipal(req), uuidParam(req, "id"), {
        expectedVersion,
        fields,
      });
    }),
  );
  router.get(
    "/messages/:id/revisions",
    admin((req) => content.revisions(getPrincipal(req), uuidParam(req, "id"))),
  );
  router.get(
    "/messages/:id/revisions/:number",
    admin((req) => {
      // Numbers that are not small positive integers cannot exist.
      const number = z.coerce
        .number()
        .int()
        .min(1)
        .max(1_000_000)
        .safeParse(req.params["number"]);
      if (!number.success) throw new NotFoundError();
      return content.revision(
        getPrincipal(req),
        uuidParam(req, "id"),
        number.data,
      );
    }),
  );
  router.post(
    "/messages/:id/actions/:action",
    admin((req) => {
      const body = parse(transitionBody, req.body);
      return content.transition(
        getPrincipal(req),
        uuidParam(req, "id"),
        String(req.params["action"]),
        body,
      );
    }),
  );

  // ---- Cover-image uploads (bytes go straight to object storage) ------------
  router.post(
    "/uploads",
    admin(async (req, res) => {
      const intent = await media.createUploadIntent(
        getPrincipal(req),
        parse(intentBody, req.body) as Parameters<
          MediaService["createUploadIntent"]
        >[1],
      );
      res.status(201);
      return intent;
    }),
  );
  router.post(
    "/uploads/:uploadId/finalize",
    admin((req) =>
      media.finalizeUpload(getPrincipal(req), uuidParam(req, "uploadId")),
    ),
  );
  router.delete(
    "/uploads/:uploadId",
    admin((req) =>
      media.discardUpload(getPrincipal(req), uuidParam(req, "uploadId")),
    ),
  );

  return router;
}

/**
 * Unauthenticated public reading routes (`/v1/content`). Only live revisions
 * are readable; nothing here can see a draft. Cacheable for a short time
 * (signed cover URLs live much longer than this).
 */
export function createPublicContentRouter(content: ContentService): Router {
  const router = Router();
  const cache = "public, max-age=30, stale-while-revalidate=60";
  router.get(
    "/messages",
    wrap((req) => {
      const query = parse(publicListQuery, req.query);
      // A chapter needs its book, and a verse its chapter.
      if (
        (query.chapter !== undefined && query.book === undefined) ||
        (query.verse !== undefined && query.chapter === undefined)
      ) {
        throw new AppError(400, "INVALID_REQUEST", "The request is not valid.");
      }
      return content.publicList(query);
    }, cache),
  );
  router.get(
    "/messages/:slug",
    wrap((req) => {
      const slug = z
        .string()
        .max(100)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .safeParse(req.params["slug"]);
      if (!slug.success) throw new NotFoundError();
      return content.publicGet(slug.data);
    }, cache),
  );
  router.get(
    "/facets",
    wrap(() => content.publicFacets(), cache),
  );
  return router;
}
