import { createClient } from "@supabase/supabase-js";
import {
  StorageUnavailableError,
  type BucketPolicy,
  type ObjectInfo,
  type ObjectStorage,
  type SignedUpload,
} from "./object-storage.js";

/**
 * The subset of the Supabase Storage client this adapter uses. The real
 * client (`createClient(...).storage`) is assignable to it, which TypeScript
 * checks in `createSupabaseObjectStorage`; tests inject a fake.
 */
interface StorageErrorLike {
  message: string;
  status?: number | undefined;
  statusCode?: string | undefined;
}
type Result<T> = Promise<{ data: T | null; error: StorageErrorLike | null }>;

export interface FileApiLike {
  createSignedUploadUrl(path: string): Result<{ token: string; path: string }>;
  exists(
    path: string,
  ): Promise<{ data: boolean; error: StorageErrorLike | null }>;
  info(
    path: string,
  ): Result<{ size?: number | undefined; contentType?: string | undefined }>;
  createSignedUrl(
    path: string,
    expiresIn: number,
  ): Result<{ signedUrl: string }>;
  createSignedUrls(
    paths: string[],
    expiresIn: number,
  ): Result<
    { path: string | null; signedUrl: string | null; error: string | null }[]
  >;
  remove(paths: string[]): Result<unknown[]>;
}

export interface StorageClientLike {
  from(bucket: string): FileApiLike;
  getBucket(id: string): Result<unknown>;
  createBucket(
    id: string,
    options: {
      public: boolean;
      fileSizeLimit: number;
      allowedMimeTypes: string[];
    },
  ): Result<unknown>;
  updateBucket(
    id: string,
    options: {
      public: boolean;
      fileSizeLimit: number;
      allowedMimeTypes: string[];
    },
  ): Result<unknown>;
}

export interface SupabaseStorageOptions {
  /** Project URL, https://<ref>.supabase.co */
  url: string;
  /** SERVER-ONLY secret. Never logged, never sent to a browser. */
  serviceRoleKey: string;
  bucket: string;
}

const HEADER_TIMEOUT_MS = 10_000;

/** Safe to log: no URL, token or key. */
const describe = (error: StorageErrorLike): string =>
  `storage error${error.status === undefined ? "" : ` (HTTP ${error.status})`}`;

const isMissing = (error: StorageErrorLike): boolean =>
  error.status === 404 || error.statusCode === "404";

export function createObjectStorage(
  client: StorageClientLike,
  settings: { bucket: string; origin: string; fetchImpl?: typeof fetch },
): ObjectStorage {
  const doFetch = settings.fetchImpl ?? fetch;

  async function signedReadUrl(bucket: string, path: string): Promise<string> {
    const { data, error } = await client.from(bucket).createSignedUrl(path, 60);
    if (error !== null || data === null) {
      throw new StorageUnavailableError(
        error === null ? "no signed URL" : describe(error),
      );
    }
    return data.signedUrl;
  }

  return {
    defaultBucket: settings.bucket,

    async createSignedUpload(bucket, path): Promise<SignedUpload> {
      // No `upsert`: an existing object at this path is never replaced.
      const { data, error } = await client
        .from(bucket)
        .createSignedUploadUrl(path);
      if (error !== null || data === null) {
        throw new StorageUnavailableError(
          error === null ? "no upload authorization" : describe(error),
        );
      }
      return { token: data.token, path: data.path };
    },

    async getObjectInfo(bucket, path): Promise<ObjectInfo | null> {
      const files = client.from(bucket);
      // `exists` is false only for a genuinely missing key; anything else
      // (auth, network, missing bucket) throws.
      let exists: boolean;
      try {
        exists = (await files.exists(path)).data;
      } catch (cause) {
        throw new StorageUnavailableError("storage lookup failed", { cause });
      }
      if (!exists) return null;
      const { data, error } = await files.info(path);
      if (error !== null) {
        if (isMissing(error)) return null;
        throw new StorageUnavailableError(describe(error));
      }
      if (
        data === null ||
        typeof data.size !== "number" ||
        typeof data.contentType !== "string"
      ) {
        throw new StorageUnavailableError("storage returned no metadata");
      }
      return { size: data.size, contentType: data.contentType };
    },

    async readHeader(bucket, path, length): Promise<Uint8Array | null> {
      if (!(await this.getObjectInfo(bucket, path))) return null;
      const url = new URL(await signedReadUrl(bucket, path));
      // The URL comes from the SDK, but never fetch anything off-project.
      if (url.origin !== settings.origin) {
        throw new StorageUnavailableError("unexpected storage URL");
      }
      let response: Response;
      try {
        response = await doFetch(url, {
          headers: { Range: `bytes=0-${length - 1}` },
          redirect: "error",
          signal: AbortSignal.timeout(HEADER_TIMEOUT_MS),
        });
      } catch (cause) {
        throw new StorageUnavailableError("header read failed", { cause });
      }
      if (response.status === 404) return null;
      if (
        (response.status !== 200 && response.status !== 206) ||
        response.body === null
      ) {
        throw new StorageUnavailableError(
          `header read failed (HTTP ${response.status})`,
        );
      }
      // A server that ignores Range returns the whole file: read only the
      // first `length` bytes of the stream, then stop.
      const reader = (response.body as ReadableStream<Uint8Array>).getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      try {
        while (received < length) {
          const result = (await reader.read()) as {
            done: boolean;
            value?: Uint8Array;
          };
          const { done, value } = result;
          if (done || value === undefined) break;
          chunks.push(value);
          received += value.length;
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      const out = new Uint8Array(Math.min(received, length));
      let offset = 0;
      for (const chunk of chunks) {
        const take = Math.min(chunk.length, out.length - offset);
        out.set(chunk.subarray(0, take), offset);
        offset += take;
        if (offset >= out.length) break;
      }
      return out;
    },

    async remove(bucket, paths): Promise<void> {
      if (paths.length === 0) return;
      const { error } = await client.from(bucket).remove([...paths]);
      if (error !== null) throw new StorageUnavailableError(describe(error));
    },

    async createSignedReadUrls(bucket, paths, ttlSeconds) {
      const urls = new Map<string, string>();
      if (paths.length === 0) return urls;
      const { data, error } = await client
        .from(bucket)
        .createSignedUrls([...paths], ttlSeconds);
      if (error !== null || data === null) {
        throw new StorageUnavailableError(
          error === null ? "no signed URLs" : describe(error),
        );
      }
      for (const entry of data) {
        if (
          entry.error === null &&
          entry.path !== null &&
          entry.signedUrl !== null
        ) {
          urls.set(entry.path, entry.signedUrl);
        }
      }
      return urls;
    },

    async ensureBucket(bucket, policy: BucketPolicy) {
      const options = {
        public: false,
        fileSizeLimit: policy.fileSizeLimit,
        allowedMimeTypes: [...policy.allowedMimeTypes],
      };
      const existing = await client.getBucket(bucket);
      if (existing.error !== null && !isMissing(existing.error)) {
        throw new StorageUnavailableError(describe(existing.error));
      }
      const missing = existing.error !== null;
      const { error } = missing
        ? await client.createBucket(bucket, options)
        : await client.updateBucket(bucket, options);
      if (error !== null) throw new StorageUnavailableError(describe(error));
      return missing ? "created" : "updated";
    },
  };
}

/** Real Supabase-backed storage. Server-side only (service-role key). */
export function createSupabaseObjectStorage(
  options: SupabaseStorageOptions,
): ObjectStorage {
  const supabase = createClient(options.url, options.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return createObjectStorage(supabase.storage, {
    bucket: options.bucket,
    origin: new URL(options.url).origin,
  });
}
