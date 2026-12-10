import { z } from "zod";
import { readInvitationRef } from "../clerk/privileged-clerk-api.js";

/**
 * Parses a signature-VERIFIED Clerk webhook event into the minimal shape the
 * identity projection needs. Shapes follow @clerk/backend's `UserJSON` and
 * `UserDeletedJSON` (Clerk sends the full user object on created/updated and
 * only `{ id, deleted }` on deleted). Bans arrive as `user.updated` with
 * `banned: true|false`; there is no separate ban event.
 */
export const SUPPORTED_USER_EVENTS = [
  "user.created",
  "user.updated",
  "user.deleted",
] as const;

export interface UserProfileSnapshot {
  subject: string;
  primaryEmail: string | null;
  firstName: string | null;
  lastName: string | null;
  banned: boolean;
  providerCreatedAt: Date;
  providerUpdatedAt: Date;
  /**
   * Our invitation id, if Clerk copied it from an invitation into the user's
   * public metadata (backend-writable only). An opaque lookup reference: it
   * grants nothing by itself.
   */
  invitationRef: string | undefined;
}

export type ClerkUserEvent =
  | {
      type: "user.created" | "user.updated";
      occurredAt: Date;
      subject: string;
      user: UserProfileSnapshot;
    }
  | { type: "user.deleted"; occurredAt: Date; subject: string };

export type ParsedClerkEvent =
  | { kind: "user-event"; event: ClerkUserEvent }
  | { kind: "unsupported"; type: string }
  | { kind: "invalid" };

const subject = z.string().min(1).max(128);
const optionalText = (max: number) => z.string().max(max).nullable().optional();

const envelopeSchema = z.object({
  type: z.string().min(1).max(100),
  timestamp: z.number().int().positive(),
  data: z.unknown(),
});

const userSchema = z.object({
  id: subject,
  first_name: optionalText(512),
  last_name: optionalText(512),
  primary_email_address_id: z.string().max(128).nullable().optional(),
  email_addresses: z
    .array(z.object({ id: z.string(), email_address: z.string().max(320) }))
    .max(100)
    .default([]),
  banned: z.boolean(),
  public_metadata: z.unknown().optional(),
  created_at: z.number().int().positive(),
  updated_at: z.number().int().positive(),
});

const deletedSchema = z.object({ id: subject, deleted: z.literal(true) });

export function parseClerkUserEvent(verified: unknown): ParsedClerkEvent {
  const envelope = envelopeSchema.safeParse(verified);
  if (!envelope.success) return { kind: "invalid" };
  const { type, timestamp, data } = envelope.data;
  const occurredAt = new Date(timestamp);

  if (type === "user.created" || type === "user.updated") {
    const user = userSchema.safeParse(data);
    if (!user.success) return { kind: "invalid" };
    const u = user.data;
    const primary = u.email_addresses.find(
      (email) => email.id === u.primary_email_address_id,
    );
    return {
      kind: "user-event",
      event: {
        type,
        occurredAt,
        subject: u.id,
        user: {
          subject: u.id,
          primaryEmail: primary?.email_address ?? null,
          firstName: u.first_name ?? null,
          lastName: u.last_name ?? null,
          banned: u.banned,
          providerCreatedAt: new Date(u.created_at),
          providerUpdatedAt: new Date(u.updated_at),
          invitationRef: readInvitationRef(u.public_metadata),
        },
      },
    };
  }

  if (type === "user.deleted") {
    const deleted = deletedSchema.safeParse(data);
    if (!deleted.success) return { kind: "invalid" };
    return {
      kind: "user-event",
      event: { type, occurredAt, subject: deleted.data.id },
    };
  }

  return { kind: "unsupported", type };
}
