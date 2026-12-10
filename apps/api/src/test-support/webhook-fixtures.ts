/**
 * TEST-ONLY Clerk webhook fixtures. Payloads follow @clerk/backend's
 * `UserJSON` / `UserDeletedJSON` and the event envelope Clerk sends; they are
 * signed with `standardwebhooks` (the library Clerk's verifyWebhook uses), so
 * verification in tests runs the real code path. Secrets are generated per
 * run and never resemble real ones.
 */
import { randomBytes } from "node:crypto";
import { Webhook } from "standardwebhooks";

export function createWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("base64")}`;
}

export const newSubject = () => `user_${randomBytes(10).toString("hex")}`;
export const newSvixId = () => `msg_${randomBytes(12).toString("hex")}`;

export interface UserFixture {
  id: string;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  banned?: boolean;
  createdAt?: number;
  updatedAt?: number;
  publicMetadata?: Record<string, unknown>;
}

/** A Clerk `UserJSON` with the fields Clerk sends (most left at defaults). */
export function clerkUserJson(user: UserFixture): Record<string, unknown> {
  const createdAt = user.createdAt ?? Date.now() - 60_000;
  const emailId = `idn_${randomBytes(8).toString("hex")}`;
  const email =
    user.email === undefined ? `${user.id}@example.com` : user.email;
  return {
    object: "user",
    id: user.id,
    username: null,
    first_name: user.firstName === undefined ? "Test" : user.firstName,
    last_name: user.lastName === undefined ? "Member" : user.lastName,
    image_url: "https://img.clerk.com/placeholder",
    has_image: false,
    primary_email_address_id: email === null ? null : emailId,
    primary_phone_number_id: null,
    primary_web3_wallet_id: null,
    password_enabled: true,
    two_factor_enabled: false,
    totp_enabled: false,
    backup_code_enabled: false,
    email_addresses:
      email === null
        ? []
        : [
            {
              object: "email_address",
              id: emailId,
              email_address: email,
              verification: { status: "verified", strategy: "email_code" },
              linked_to: [],
            },
          ],
    phone_numbers: [],
    web3_wallets: [],
    external_accounts: [],
    saml_accounts: [],
    public_metadata: user.publicMetadata ?? {},
    private_metadata: {},
    unsafe_metadata: {},
    external_id: null,
    last_sign_in_at: null,
    banned: user.banned ?? false,
    locked: false,
    lockout_expires_in_seconds: null,
    verification_attempts_remaining: 100,
    created_at: createdAt,
    updated_at: user.updatedAt ?? createdAt,
    last_active_at: null,
    create_organization_enabled: true,
    delete_self_enabled: true,
    legal_accepted_at: null,
  };
}

export function clerkEvent(
  type: string,
  data: Record<string, unknown>,
  timestamp = Date.now(),
): Record<string, unknown> {
  return {
    data,
    object: "event",
    type,
    timestamp,
    instance_id: "ins_test_instance",
    event_attributes: { http_request: { client_ip: "", user_agent: "" } },
  };
}

export const userEvent = (
  type: "user.created" | "user.updated",
  user: UserFixture,
  timestamp?: number,
) => clerkEvent(type, clerkUserJson(user), timestamp);

export const deletedEvent = (subject: string, timestamp?: number) =>
  clerkEvent(
    "user.deleted",
    { object: "user", id: subject, deleted: true, external_id: null },
    timestamp,
  );

export interface SignedDelivery {
  svixId: string;
  body: string;
  headers: Record<string, string>;
}

/** Signs exactly like Svix: `svix-id`, `svix-timestamp` (s), `svix-signature`. */
export function signDelivery(
  secret: string,
  payload: unknown,
  options: { svixId?: string; sentAt?: Date } = {},
): SignedDelivery {
  const svixId = options.svixId ?? newSvixId();
  const sentAt = options.sentAt ?? new Date();
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const signature = new Webhook(secret).sign(svixId, sentAt, body);
  return {
    svixId,
    body,
    headers: {
      "content-type": "application/json",
      "svix-id": svixId,
      "svix-timestamp": String(Math.floor(sentAt.getTime() / 1000)),
      "svix-signature": signature,
    },
  };
}

export function postDelivery(
  url: string,
  delivery: SignedDelivery,
  headerOverrides: Record<string, string | undefined> = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...delivery.headers };
  for (const [name, value] of Object.entries(headerOverrides)) {
    if (value === undefined) Reflect.deleteProperty(headers, name);
    else headers[name] = value;
  }
  return fetch(url, { method: "POST", headers, body: delivery.body });
}
