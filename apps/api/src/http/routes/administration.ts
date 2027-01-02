import type { DatabaseClient } from "@repo/db";
import type { MeResponse, PermissionCatalogueResponse } from "@repo/types";
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { z } from "zod";
import {
  AdministrationError,
  type AdministrationService,
} from "../../authorization/administration.js";
import { createAuditLog } from "../../audit/audit-log.js";
import {
  forbidden,
  getPrincipal,
  loadPrincipal,
  requirePermission,
} from "../../authorization/middleware.js";
import { AuthorizationError } from "../../authorization/principal.js";
import { AppError, NotFoundError } from "../errors.js";
import { createContentAdminRouter } from "./content.js";
import type { ContentService } from "../../content/messages.js";
import type { AnnouncementService } from "../../community/announcements.js";
import type { ModerationService } from "../../community/moderation.js";
import type { EngagementService } from "../../engagement/engagement.js";
import type { MediaService } from "../../media/media-service.js";
import type { PlanManagement } from "../../plans/management.js";
import {
  createAdminAnnouncementRouter,
  createModerationRouter,
} from "./community.js";
import { createAnalyticsRouter } from "./engagement.js";
import { createAdminPlanRouter } from "./plans.js";

/**
 * Privileged administration API, mounted under `/v1/admin` AFTER privileged
 * authentication. Each route: load the caller's principal from the database,
 * check the route's permission, validate the body strictly (unknown fields
 * such as a "role" or "purpose" are rejected), then call the administration
 * service, which checks the permission again.
 */
export interface AdministrationRouterDeps {
  db: DatabaseClient;
  administration: AdministrationService;
  /** Content (sermons) and cover uploads; mounted under /content. */
  content: { content: ContentService; media: MediaService };
  plans: PlanManagement;
  engagement: EngagementService;
  community: {
    announcements: AnnouncementService;
    moderation: ModerationService;
  };
}

const memberPageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
// Loose bounds only: the service applies the name rules.
const nameFields = {
  firstName: z.string().max(200),
  lastName: z.string().max(200),
};
const nameBody = z.strictObject(nameFields);
const contributorInviteBody = z.strictObject({
  ...nameFields,
  email: z.string().max(320),
});
const pastorInviteBody = z.strictObject({
  ...nameFields,
  email: z.string().max(320),
  replaceActive: z.boolean().default(false),
});
const appointBody = z.strictObject({
  userId: z.uuid(),
  replaceActive: z.boolean().default(false),
});
const permissionsBody = z.strictObject({
  permissions: z.array(z.string().max(64)).max(32),
});
const userStatusBody = z.strictObject({
  status: z.enum(["ACTIVE", "SUSPENDED"]),
});
const contributorStatusBody = z.strictObject({
  status: z.enum(["ACTIVE", "SUSPENDED", "REMOVED"]),
});
const id = z.uuid();
const auditQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
  action: z.string().max(64).optional(),
  actorId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, "INVALID_REQUEST", "The request is not valid.");
  }
  return result.data;
}

/** Path IDs that are not UUIDs cannot exist. */
function param(req: Request, name: string): string {
  const result = id.safeParse(req.params[name]);
  if (!result.success) throw new NotFoundError();
  return result.data;
}

type Handler = (req: Request, res: Response) => Promise<unknown>;

/** Runs a handler, translating service refusals into API errors. */
const handle =
  (handler: Handler) => (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).then(
      (body) => {
        res.set("Cache-Control", "no-store").json(body ?? { ok: true });
      },
      (error: unknown) => {
        if (error instanceof AuthorizationError) {
          req.log.warn(
            {
              permission: error.permission,
              userId: req.principal?.userId ?? null,
            },
            "Permission denied by service",
          );
          next(forbidden());
        } else if (error instanceof AdministrationError) {
          next(new AppError(error.status, error.code, error.message));
        } else {
          next(error);
        }
      },
    );
  };

export function createAdministrationRouter({
  db,
  administration: admin,
  content,
  plans,
  community,
  engagement,
}: AdministrationRouterDeps): Router {
  const router = Router();
  router.use(loadPrincipal(db));
  const auditLog = createAuditLog(db);

  // ---- Audit log (SUPER_ADMIN): read-only ---------------------------------
  router.get(
    "/audit-events",
    requirePermission("audit.view"),
    handle((req) =>
      auditLog.list(getPrincipal(req), parse(auditQuery, req.query)),
    ),
  );

  // ---- Any privileged account -------------------------------------------
  router.get(
    "/me",
    handle(async (req) => {
      const p = getPrincipal(req);
      const body: MeResponse = {
        access: await admin.access(p),
        userId: p.userId,
        name: p.name,
        accountStatus: p.accountStatus,
        roles: [...p.roles],
        permissions: [...p.permissions].sort(),
        contributorStatus: p.contributorStatus,
      };
      return body;
    }),
  );
  router.get(
    "/me/profile",
    handle((req) => admin.ownProfile(getPrincipal(req))),
  );
  router.get(
    "/permissions",
    handle(() => {
      const body: PermissionCatalogueResponse = {
        permissions: [...admin.permissionCatalogue()],
      };
      return Promise.resolve(body);
    }),
  );

  // ---- Pastor office (SUPER_ADMIN) ----------------------------------------
  router.get(
    "/pastor",
    requirePermission("pastor.appoint"),
    handle((req) => admin.pastorOverview(getPrincipal(req))),
  );
  router.post(
    "/pastor/invitations",
    requirePermission("pastor.appoint"),
    handle((req) =>
      admin.invitePastor(getPrincipal(req), parse(pastorInviteBody, req.body)),
    ),
  );
  router.post(
    "/pastor/appointments",
    requirePermission("pastor.appoint"),
    handle((req) =>
      admin.appointExistingPastor(
        getPrincipal(req),
        parse(appointBody, req.body),
      ),
    ),
  );
  router.post(
    "/pastor/end",
    requirePermission("pastor.appoint"),
    handle((req) => admin.endPastorAppointment(getPrincipal(req))),
  );
  router.put(
    "/pastor/permissions",
    requirePermission("permissions.manage"),
    handle((req) =>
      admin.setPastorPermissions(
        getPrincipal(req),
        parse(permissionsBody, req.body).permissions,
      ),
    ),
  );

  // ---- Privileged accounts (SUPER_ADMIN) ----------------------------------
  router.get(
    "/users",
    requirePermission("users.view"),
    handle((req) => admin.listUsers(getPrincipal(req))),
  );
  router.get(
    "/users/suspended-members",
    requirePermission("users.manage"),
    handle((req) =>
      admin.listSuspendedMembers(
        getPrincipal(req),
        parse(memberPageQuery, req.query),
      ),
    ),
  );
  router.post(
    "/users/:userId/status",
    requirePermission("users.manage"),
    handle(async (req) => {
      await admin.setUserStatus(
        getPrincipal(req),
        param(req, "userId"),
        parse(userStatusBody, req.body).status,
      );
    }),
  );
  router.post(
    "/users/:userId/contributor",
    requirePermission("users.manage"),
    handle((req) =>
      admin.addExistingContributor(getPrincipal(req), param(req, "userId")),
    ),
  );

  // ---- Contributors (Pastor, subject to permissions; SUPER_ADMIN) ---------
  router.get(
    "/contributors",
    requirePermission("contributors.view"),
    handle((req) => admin.listContributors(getPrincipal(req))),
  );
  router.post(
    "/contributors/invitations",
    requirePermission("contributors.invite"),
    handle((req) =>
      admin.inviteContributor(
        getPrincipal(req),
        parse(contributorInviteBody, req.body),
      ),
    ),
  );
  router.get(
    "/contributors/:membershipId",
    requirePermission("contributors.view"),
    handle((req) =>
      admin.contributorDetail(getPrincipal(req), param(req, "membershipId")),
    ),
  );
  router.post(
    "/contributors/:membershipId/status",
    requirePermission("contributors.manage"),
    handle(async (req) => {
      await admin.setContributorStatus(
        getPrincipal(req),
        param(req, "membershipId"),
        parse(contributorStatusBody, req.body).status,
      );
    }),
  );
  router.put(
    "/contributors/:membershipId/permissions",
    requirePermission("contributors.manage"),
    handle((req) =>
      admin.setContributorPermissions(
        getPrincipal(req),
        param(req, "membershipId"),
        parse(permissionsBody, req.body).permissions,
      ),
    ),
  );

  // ---- Official names (permission depends on the person's role) -----------
  router.put(
    "/users/:userId/name",
    handle(async (req) => {
      await admin.setOfficialName(
        getPrincipal(req),
        param(req, "userId"),
        parse(nameBody, req.body),
      );
    }),
  );

  // ---- Invitations (permission depends on the invitation's purpose) -------
  router.post(
    "/invitations/:invitationId/revoke",
    handle((req) =>
      admin.revokeInvitation(getPrincipal(req), param(req, "invitationId")),
    ),
  );

  // ---- Content (sermons, editorial workflow, cover uploads) ---------------
  router.use("/content", createContentAdminRouter(content));
  router.use("/plans", createAdminPlanRouter(plans));
  router.use(
    "/announcements",
    createAdminAnnouncementRouter(community.announcements),
  );
  router.use("/comments", createModerationRouter(community.moderation));
  router.use("/analytics", createAnalyticsRouter(engagement));

  return router;
}
