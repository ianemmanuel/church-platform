import { verifyWebhook } from "@clerk/backend/webhooks";
import type { IncomingHttpHeaders } from "node:http";
import { Router, type Request } from "express";
import type { IdentityDomain } from "../../auth/identity.js";
import type { ClerkIdentitySync } from "../../identity-sync/clerk-identity-sync.js";
import { parseClerkUserEvent } from "../../identity-sync/clerk-user-events.js";
import { AppError } from "../errors.js";

export interface ClerkWebhookRouteConfig {
  /** Fixed per route: which Clerk application this endpoint belongs to. */
  domain: IdentityDomain;
  /** Issuer of that application (identities are keyed by issuer + subject). */
  issuer: string;
  /** This endpoint's own signing secret; undefined → every delivery is rejected. */
  signingSecret: string | undefined;
  sync: ClerkIdentitySync;
  /**
   * Admin route only: confirms a claimed invitation with Clerk after the
   * event committed. Best effort: failures are left to reconciliation and
   * never change the webhook response.
   */
  confirmInvitation?: (invitationId: string) => Promise<unknown>;
}

const SVIX_HEADERS = ["svix-id", "svix-timestamp", "svix-signature"] as const;

function header(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  return typeof value === "string" ? value : undefined;
}

/**
 * Adapts the Express request (raw body from express.raw) to the Fetch
 * Request that Clerk's verifyWebhook expects. Only the Svix headers and the
 * exact received bytes are passed on.
 */
function toFetchRequest(req: Request, body: Buffer): globalThis.Request {
  const headers = new Headers({ "content-type": "application/json" });
  for (const name of SVIX_HEADERS) {
    const value = header(req.headers, name);
    if (value !== undefined) headers.set(name, value);
  }
  return new globalThis.Request("https://webhook.invalid/", {
    method: "POST",
    headers,
    body: new Uint8Array(body),
  });
}

/**
 * `POST /` for ONE Clerk application's webhook endpoint. Must be mounted
 * behind `express.raw({ type: "application/json" })`. Authentication is the
 * Svix signature, verified with Clerk's official helper and this endpoint's
 * own secret; no session token is involved.
 *
 * Responses: 200 processed/duplicate/ignored; 400 bad signature or payload;
 * 413 too large (body parser); 503 not configured or processing failed
 * (Clerk retries non-2xx deliveries).
 */
export function createClerkWebhookRouter(
  config: ClerkWebhookRouteConfig,
): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    const log = req.log.child({ webhook: `clerk-${config.domain}` });

    if (config.signingSecret === undefined) {
      log.error("Webhook signing secret not configured; delivery rejected");
      next(
        new AppError(
          503,
          "WEBHOOK_NOT_CONFIGURED",
          "This webhook endpoint is not configured.",
        ),
      );
      return;
    }

    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      log.warn({ reason: "missing-or-non-json-body" }, "Webhook rejected");
      next(new AppError(400, "INVALID_WEBHOOK", "Invalid webhook request."));
      return;
    }

    let verified: unknown;
    try {
      verified = await verifyWebhook(toFetchRequest(req, body), {
        signingSecret: config.signingSecret,
      });
    } catch {
      // Never log the signature, the body or the error text.
      log.warn({ reason: "signature-verification-failed" }, "Webhook rejected");
      next(
        new AppError(
          400,
          "INVALID_WEBHOOK_SIGNATURE",
          "Invalid webhook signature.",
        ),
      );
      return;
    }

    // Covered by the signature, so it is a trustworthy idempotency key.
    const svixId = header(req.headers, "svix-id") ?? "";
    const parsed = parseClerkUserEvent(verified);

    if (parsed.kind === "unsupported") {
      log.info(
        { svixId, eventType: parsed.type },
        "Webhook event type ignored",
      );
      res.status(200).json({ status: "ignored" });
      return;
    }
    if (parsed.kind === "invalid") {
      log.warn(
        { svixId, reason: "unexpected-payload-shape" },
        "Webhook rejected",
      );
      next(
        new AppError(
          400,
          "INVALID_WEBHOOK_PAYLOAD",
          "Unexpected webhook payload.",
        ),
      );
      return;
    }

    const { event } = parsed;
    try {
      const result = await config.sync.process({
        domain: config.domain,
        issuer: config.issuer,
        svixId,
        event,
      });
      const { claimedInvitationId, ...response } =
        result.status === "processed"
          ? result
          : { ...result, claimedInvitationId: undefined };
      log.info(
        { svixId, eventType: event.type, subject: event.subject, ...response },
        "Webhook processed",
      );
      if (
        claimedInvitationId !== undefined &&
        config.confirmInvitation !== undefined
      ) {
        try {
          await config.confirmInvitation(claimedInvitationId);
        } catch (error) {
          log.warn(
            {
              invitationId: claimedInvitationId,
              errorName: error instanceof Error ? error.name : typeof error,
            },
            "Invitation confirmation deferred to reconciliation",
          );
        }
      }
      res.status(200).json(response);
    } catch (error) {
      log.error(
        {
          svixId,
          eventType: event.type,
          errorName: error instanceof Error ? error.name : typeof error,
          errorCode:
            typeof error === "object" && error !== null && "code" in error
              ? String(error.code)
              : undefined,
        },
        "Webhook processing failed; Clerk will retry",
      );
      next(
        new AppError(
          503,
          "WEBHOOK_PROCESSING_FAILED",
          "The event could not be processed. Retry later.",
        ),
      );
    }
  });

  return router;
}
