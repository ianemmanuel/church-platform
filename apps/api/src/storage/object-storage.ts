/**
 * The object-storage boundary. The API only ever AUTHORIZES uploads and
 * inspects results through this interface: file bytes travel directly from
 * the browser to the storage provider and never through Express. (The one
 * exception is a bounded header read of at most a few dozen bytes, used to
 * check that an uploaded object really is the image type it claims to be.)
 *
 * Every method takes the bucket explicitly, because the canonical identity
 * of an object in PostgreSQL is (provider, bucket, path); the configured
 * bucket only decides where NEW uploads go.
 */
export interface ObjectInfo {
  size: number;
  contentType: string;
}

export interface SignedUpload {
  /** Opaque upload token, valid for exactly this path (and short-lived). */
  token: string;
  path: string;
}

export interface BucketPolicy {
  /** Always private in this application. */
  public: false;
  fileSizeLimit: number;
  allowedMimeTypes: readonly string[];
}

/** The provider could not be reached or refused (never "object missing"). */
export class StorageUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StorageUnavailableError";
  }
}

export interface ObjectStorage {
  /** Bucket for new uploads (from configuration). */
  readonly defaultBucket: string;

  /**
   * A signed upload authorization for ONE path. Never upserts: uploading to
   * a path that already holds an object fails at the provider.
   */
  createSignedUpload(bucket: string, path: string): Promise<SignedUpload>;

  /** Object metadata, or null when the object does not exist. */
  getObjectInfo(bucket: string, path: string): Promise<ObjectInfo | null>;

  /** The first `length` bytes, or null when the object does not exist. */
  readHeader(
    bucket: string,
    path: string,
    length: number,
  ): Promise<Uint8Array | null>;

  /**
   * Removes objects. Resolves only when the provider reported success
   * (removing an object that is already gone is success); otherwise throws
   * and the caller must keep the object scheduled for cleanup.
   */
  remove(bucket: string, paths: readonly string[]): Promise<void>;

  /** Short-lived signed read URLs, keyed by path (paths that fail are absent). */
  createSignedReadUrls(
    bucket: string,
    paths: readonly string[],
    ttlSeconds: number,
  ): Promise<Map<string, string>>;

  /** Creates or aligns the private bucket with `policy` (setup CLI only). */
  ensureBucket(
    bucket: string,
    policy: BucketPolicy,
  ): Promise<"created" | "updated">;
}
