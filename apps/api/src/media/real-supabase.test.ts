/**
 * OPT-IN integration test against a REAL Supabase project. Skipped unless
 * REAL_SUPABASE_TESTS=1 (and the Supabase variables are set), because it
 * uploads small objects to the configured bucket. Run it with
 * `pnpm --filter api test:real-supabase`. It uses a throwaway PostgreSQL schema
 * (never the development database), only touches `covers/<uuid>.*` objects it
 * created itself, and removes every one of them at the end.
 *
 * The "browser" is simulated with the PUBLISHABLE/anon key and the signed
 * upload token, exactly as the admin app does it.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { MediaUploadStatus, type DatabaseClient } from "@repo/db";
import type { Principal } from "../authorization/principal.js";
import {
  createContentService,
  type ContentService,
} from "../content/messages.js";
import { createLogger } from "../infrastructure/logger.js";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import { createTestAccount } from "../test-support/privileged-accounts.js";
import { IMAGES } from "../test-support/fake-storage.js";
import { createSupabaseObjectStorage } from "../storage/supabase-storage.js";
import type { ObjectStorage } from "../storage/object-storage.js";
import { runMediaCleanup } from "./cleanup.js";
import { createMediaService, type MediaService } from "./media-service.js";

const URL_ = process.env["SUPABASE_URL"];
const SECRET = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const ANON = process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"];
const BUCKET = process.env["SUPABASE_STORAGE_BUCKET"] || "message-media";
const databaseUrl = process.env["DATABASE_URL"];
const skip =
  process.env["REAL_SUPABASE_TESTS"] !== "1"
    ? "set REAL_SUPABASE_TESTS=1 to run against real Supabase"
    : URL_ === undefined ||
        SECRET === undefined ||
        ANON === undefined ||
        databaseUrl === undefined
      ? "Supabase/database variables are not set"
      : false;

const logger = createLogger({ NODE_ENV: "test", LOG_LEVEL: "silent" });

let isolated: IsolatedDatabase;
let db: DatabaseClient;
let storage: ObjectStorage;
let failRemove = false;
let media: MediaService;
let content: ContentService;
const paths: string[] = [];

const principal = (userId: string, ...permissions: string[]) =>
  ({
    userId,
    permissions: new Set(permissions),
    roles: new Set(),
  }) as unknown as Principal;

const AUTHOR = ["content.submit", "content.edit_own"];
const EDITOR = [...AUTHOR, "content.review", "content.publish"];

/** What the browser does: upload with the anon key and the one-time token. */
async function browserUpload(
  intent: { bucket: string; path: string; token: string },
  bytes: Uint8Array,
  contentType: string,
) {
  const anon = createClient(URL_ as string, ANON as string, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  paths.push(intent.path);
  return anon.storage
    .from(intent.bucket)
    .uploadToSignedUrl(intent.path, intent.token, bytes, { contentType });
}

async function users() {
  const issuer = "https://real-supabase-test.invalid";
  const a = await createTestAccount(db, { issuer, name: "Ann" });
  const b = await createTestAccount(db, { issuer, name: "Bob" });
  return { a, b };
}

const intentFor = (
  p: Principal,
  bytes: Uint8Array,
  type = "image/png",
  name = "c.png",
) =>
  media.createUploadIntent(p, {
    contentType: type,
    fileName: name,
    size: bytes.length,
  });

describe("REAL Supabase integration", { skip }, () => {
  before(async () => {
    isolated = await createIsolatedDatabase(databaseUrl as string);
    db = isolated.db;
    const real = createSupabaseObjectStorage({
      url: URL_ as string,
      serviceRoleKey: SECRET as string,
      bucket: BUCKET,
    });
    // The real storage, except removal can be made to fail on demand.
    storage = {
      ...real,
      defaultBucket: real.defaultBucket,
      createSignedUpload: (b, p) => real.createSignedUpload(b, p),
      getObjectInfo: (b, p) => real.getObjectInfo(b, p),
      readHeader: (b, p, n) => real.readHeader(b, p, n),
      createSignedReadUrls: (b, p, t) => real.createSignedReadUrls(b, p, t),
      ensureBucket: (b, p) => real.ensureBucket(b, p),
      remove: (b, p) =>
        failRemove
          ? Promise.reject(new Error("injected failure"))
          : real.remove(b, p),
    };
    media = createMediaService({ db, storage, logger, readTtlSeconds: 600 });
    content = createContentService({ db, media });
  });

  after(async () => {
    // Leave the bucket exactly as found: remove everything this run created.
    const rows = await db.mediaUpload.findMany({
      select: { objectPath: true },
    });
    const all = [...new Set([...paths, ...rows.map((r) => r.objectPath)])];
    if (all.length > 0) await storage.remove(BUCKET, all);
    for (const path of all) {
      assert.equal(
        await storage.getObjectInfo(BUCKET, path),
        null,
        "leftover object",
      );
    }
    await isolated.drop();
  });

  it("full lifecycle: intent, direct upload, finalize, canonical reference, HEAD and Range", async () => {
    const { a } = await users();
    const author = principal(a.userId, ...AUTHOR);
    const bytes = IMAGES.png(640, 360);
    const intent = await intentFor(author, bytes);
    assert.match(intent.path, /^covers\/[0-9a-f-]{36}\.png$/);

    const sent = await browserUpload(intent, bytes, "image/png");
    assert.equal(sent.error, null, "browser upload with the anon key + token");

    const status = await media.finalizeUpload(author, intent.uploadId);
    assert.equal(status.status, "UPLOADED");
    assert.deepEqual(
      [status.width, status.height, status.size],
      [640, 360, 64],
    );

    const row = await db.mediaUpload.findUniqueOrThrow({
      where: { id: intent.uploadId },
    });
    assert.deepEqual(
      [row.bucket, row.objectPath, row.verifiedMimeType, row.verifiedSize],
      [BUCKET, intent.path, "image/png", 64],
    );
    assert.doesNotMatch(
      JSON.stringify(row),
      /https?:|token/i,
      "no URL or token stored",
    );

    const url = status.previewUrl;
    assert.ok(url, "signed read URL");
    const head = await fetch(url, { method: "HEAD" });
    const range = await fetch(url, { headers: { Range: "bytes=0-15" } });
    const body = new Uint8Array(await range.arrayBuffer());
    const pick = (r: Response) =>
      Object.fromEntries(
        [
          "content-type",
          "content-length",
          "content-range",
          "accept-ranges",
          "cache-control",
          "etag",
        ].map((h) => [h, r.headers.get(h)]),
      );
    console.log("HEAD", head.status, JSON.stringify(pick(head)));
    console.log(
      "RANGE bytes=0-15",
      range.status,
      `${body.length} bytes`,
      JSON.stringify(pick(range)),
    );
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), "image/png");
    assert.equal(head.headers.get("content-length"), "64");
    assert.ok([200, 206].includes(range.status));
    assert.equal(body[0], 0x89, "PNG signature byte");
  });

  it("unpublished media is not public; published media is readable through the signed URL", async () => {
    const { a } = await users();
    const author = principal(a.userId, ...EDITOR);
    const bytes = IMAGES.png();
    const intent = await intentFor(author, bytes);
    await browserUpload(intent, bytes, "image/png");
    await media.finalizeUpload(author, intent.uploadId);
    let m = await content.create(author, {
      title: "Cover test",
      excerpt: "s",
      body: "Text.",
      coverMediaId: intent.uploadId,
    });

    // The bucket is private: the unsigned public URL never serves it.
    const unsigned = await fetch(
      `${URL_}/storage/v1/object/public/${BUCKET}/${intent.path}`,
    );
    assert.ok(
      !unsigned.ok,
      `unsigned URL must be denied (got ${unsigned.status})`,
    );
    // A draft is not on the public API.
    await assert.rejects(content.publicGet(m.slug));

    for (const action of ["submit", "approve", "publish"]) {
      m = await content.transition(author, m.id, action, {
        expectedVersion: m.version,
      });
    }
    const pub = await content.publicGet(m.slug);
    assert.ok(pub.cover?.url, "published cover has a signed URL");
    const res = await fetch(pub.cover.url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");

    // Unpublishing removes it from the public API again.
    m = await content.transition(author, m.id, "unpublish", {
      expectedVersion: m.version,
    });
    await assert.rejects(content.publicGet(m.slug));
  });

  it("wrong user, repeated finalization, early finalization and retry", async () => {
    const { a, b } = await users();
    const ann = principal(a.userId, ...AUTHOR);
    const bob = principal(b.userId, ...AUTHOR);
    const bytes = IMAGES.jpeg();
    const intent = await intentFor(ann, bytes, "image/jpeg", "c.jpg");

    // Not uploaded yet: retryable, nothing is lost.
    await assert.rejects(media.finalizeUpload(ann, intent.uploadId), {
      code: "NOT_UPLOADED",
    });
    await browserUpload(intent, bytes, "image/jpeg");
    // Someone else cannot finalize it (404, as if it did not exist).
    await assert.rejects(media.finalizeUpload(bob, intent.uploadId), {
      statusCode: 404,
    });
    assert.equal(
      (await media.finalizeUpload(ann, intent.uploadId)).status,
      "UPLOADED",
    );
    assert.equal(
      (await media.finalizeUpload(ann, intent.uploadId)).status,
      "UPLOADED",
      "idempotent",
    );
    // And cannot use it as their own cover.
    await assert.rejects(
      content.create(bob, { title: "Steal", coverMediaId: intent.uploadId }),
      { code: "COVER_NOT_AVAILABLE" },
    );
  });

  it("rejects non-images and removes them; a second upload to the same path is refused", async () => {
    const { a } = await users();
    const ann = principal(a.userId, ...AUTHOR);
    const script = IMAGES.script();
    const intent = await intentFor(ann, script);
    assert.equal(
      (await browserUpload(intent, script, "image/png")).error,
      null,
    );
    await assert.rejects(media.finalizeUpload(ann, intent.uploadId), {
      code: "NOT_AN_IMAGE",
    });
    const row = await db.mediaUpload.findUniqueOrThrow({
      where: { id: intent.uploadId },
    });
    assert.equal(row.status, MediaUploadStatus.CLEANUP_PENDING);
    const report = await runMediaCleanup(
      { db, storage, logger },
      { dryRun: false, limit: 50 },
    );
    assert.ok(report.removed >= 1);
    assert.equal(await storage.getObjectInfo(BUCKET, intent.path), null);

    const ok = IMAGES.png();
    const second = await intentFor(ann, ok);
    assert.equal((await browserUpload(second, ok, "image/png")).error, null);
    const again = await browserUpload(second, ok, "image/png");
    assert.ok(again.error, "overwrite must be refused (no upsert)");
  });

  it("provider enforces its own limits: a type outside the bucket policy is refused by Supabase", async () => {
    const { a } = await users();
    const ann = principal(a.userId, ...AUTHOR);
    const bytes = IMAGES.png();
    const intent = await intentFor(ann, bytes);
    const r = await browserUpload(
      intent,
      new TextEncoder().encode("<svg/>"),
      "image/svg+xml",
    );
    assert.ok(r.error, "bucket allowed_mime_types must refuse svg");
    await assert.rejects(media.finalizeUpload(ann, intent.uploadId), {
      code: "NOT_UPLOADED",
    });
  });

  it("expired and abandoned uploads are cleaned up, with retries after a failed removal", async () => {
    const { a } = await users();
    const ann = principal(a.userId, ...AUTHOR);
    const bytes = IMAGES.png();

    // Expired: object arrived but was never finalized in time.
    const expired = await intentFor(ann, bytes);
    await browserUpload(expired, bytes, "image/png");
    await db.mediaUpload.update({
      where: { id: expired.uploadId },
      data: { expiresAt: new Date(Date.now() - 3 * 3600_000) },
    });
    await assert.rejects(media.finalizeUpload(ann, expired.uploadId), {
      code: "UPLOAD_EXPIRED",
    });

    // Abandoned: verified, never attached.
    const abandoned = await intentFor(ann, bytes);
    await browserUpload(abandoned, bytes, "image/png");
    await media.finalizeUpload(ann, abandoned.uploadId);

    const later = () => new Date(Date.now() + 2 * 86_400_000);
    const dry = await runMediaCleanup(
      { db, storage, logger, now: later },
      { dryRun: true, limit: 50 },
    );
    assert.ok(dry.scheduledExpired >= 1 && dry.scheduledUnattached >= 1);
    assert.ok(
      await storage.getObjectInfo(BUCKET, expired.path),
      "dry run deletes nothing",
    );

    // First attempt fails at the provider: stays pending, retried later.
    failRemove = true;
    const first = await runMediaCleanup(
      { db, storage, logger, now: later },
      { dryRun: false, limit: 50 },
    );
    failRemove = false;
    assert.ok(first.failed >= 2);
    const stuck = await db.mediaUpload.findUniqueOrThrow({
      where: { id: expired.uploadId },
    });
    assert.equal(stuck.status, MediaUploadStatus.CLEANUP_PENDING);
    assert.ok(stuck.cleanupAttempts >= 1);
    assert.ok(
      await storage.getObjectInfo(BUCKET, expired.path),
      "still there after the failure",
    );

    const retry = await runMediaCleanup(
      { db, storage, logger, now: () => new Date(Date.now() + 3 * 86_400_000) },
      { dryRun: false, limit: 50 },
    );
    assert.ok(retry.removed >= 2);
    assert.equal(await storage.getObjectInfo(BUCKET, expired.path), null);
    assert.equal(await storage.getObjectInfo(BUCKET, abandoned.path), null);
    assert.equal(
      (
        await db.mediaUpload.findUniqueOrThrow({
          where: { id: abandoned.uploadId },
        })
      ).status,
      "DELETED",
    );
  });

  it("cleanup never deletes referenced media, even if the row was wrongly scheduled", async () => {
    const { a } = await users();
    const ann = principal(a.userId, ...AUTHOR);
    const bytes = IMAGES.png();
    const intent = await intentFor(ann, bytes);
    await browserUpload(intent, bytes, "image/png");
    await media.finalizeUpload(ann, intent.uploadId);
    await content.create(ann, {
      title: "Keeper",
      coverMediaId: intent.uploadId,
    });
    await db.mediaUpload.update({
      where: { id: intent.uploadId },
      data: {
        status: MediaUploadStatus.CLEANUP_PENDING,
        cleanupReason: "TEST",
      },
    });
    const report = await runMediaCleanup(
      { db, storage, logger },
      { dryRun: false, limit: 50 },
    );
    assert.equal(report.skippedReferenced, 1);
    assert.ok(
      await storage.getObjectInfo(BUCKET, intent.path),
      "referenced object survives",
    );
  });
});
