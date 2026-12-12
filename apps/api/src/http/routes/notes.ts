/** A member's private notes. Every response is `no-store`. */
import { isBookId } from "@repo/content";
import type { Router } from "express";
import { z } from "zod";
import { getMember } from "../../members/middleware.js";
import type { NoteService } from "../../notes/notes.js";
import { parse, respond, uuidParam } from "../handlers.js";

const slug = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const listQuery = z.object({
  q: z.string().max(100).optional(),
  book: z.string().refine(isBookId).optional(),
  tag: z.string().max(30).optional(),
  sermon: slug.optional(),
  plan: slug.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(20),
});
// Unknown keys (a user id, for one) are refused; values are validated by the
// service.
const fields = {
  title: z.unknown().optional(),
  body: z.unknown().optional(),
  tags: z.unknown().optional(),
  scripture: z.unknown().optional(),
  sermonSlug: slug.nullable().optional(),
  planSlug: slug.nullable().optional(),
  planDay: z.number().int().min(1).max(366).nullable().optional(),
};
const createBody = z.strictObject(fields);
const updateBody = z.strictObject({
  expectedVersion: z.number().int().min(1),
  ...fields,
});

export function registerMemberNoteRoutes(
  router: Router,
  notes: NoteService,
): void {
  router.get(
    "/notes",
    respond((req) => notes.list(getMember(req), parse(listQuery, req.query))),
  );
  router.post(
    "/notes",
    respond(async (req, res) => {
      const created = await notes.create(
        getMember(req),
        parse(createBody, req.body),
      );
      res.status(201);
      return created;
    }),
  );
  router.get(
    "/notes/:id",
    respond((req) => notes.get(getMember(req), uuidParam(req, "id"))),
  );
  router.patch(
    "/notes/:id",
    respond((req) => {
      const { expectedVersion, ...rest } = parse(updateBody, req.body);
      return notes.update(
        getMember(req),
        uuidParam(req, "id"),
        expectedVersion,
        rest,
      );
    }),
  );
  router.delete(
    "/notes/:id",
    respond((req) => notes.remove(getMember(req), uuidParam(req, "id"))),
  );
}
