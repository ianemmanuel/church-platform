/**
 * TEST-ONLY in-memory object storage. It plays both the provider and the
 * browser: `putObject` stands for the browser uploading straight to storage
 * (the API never calls it). Failure switches let tests exercise the
 * unhappy paths without a real Supabase project.
 */
import {
  StorageUnavailableError,
  type ObjectStorage,
} from "../storage/object-storage.js";

export interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
}

export interface FakeStorage extends ObjectStorage {
  objects: Map<string, StoredObject>;
  /** Paths for which a signed upload was issued (bucket/path). */
  signedUploads: string[];
  removeCalls: number;
  failRemove: boolean;
  failSigning: boolean;
  failLookup: boolean;
  /** The browser's direct upload. Refuses to overwrite, like `upsert: false`. */
  putObject(
    bucket: string,
    path: string,
    bytes: Uint8Array,
    contentType: string,
  ): void;
  has(bucket: string, path: string): boolean;
}

const key = (bucket: string, path: string) => `${bucket}/${path}`;

export function createFakeStorage(bucket = "message-media"): FakeStorage {
  const fake: FakeStorage = {
    defaultBucket: bucket,
    objects: new Map(),
    signedUploads: [],
    removeCalls: 0,
    failRemove: false,
    failSigning: false,
    failLookup: false,

    putObject(b, path, bytes, contentType) {
      if (!fake.signedUploads.includes(key(b, path))) {
        throw new Error("no signed upload for this path");
      }
      if (fake.objects.has(key(b, path))) {
        throw new Error("object exists (upsert is off)");
      }
      fake.objects.set(key(b, path), { bytes, contentType });
    },
    has: (b, path) => fake.objects.has(key(b, path)),

    createSignedUpload(b, path) {
      if (fake.failSigning) {
        return Promise.reject(new StorageUnavailableError("signing failed"));
      }
      fake.signedUploads.push(key(b, path));
      return Promise.resolve({
        token: `token-${fake.signedUploads.length}`,
        path,
      });
    },
    getObjectInfo(b, path) {
      if (fake.failLookup) {
        return Promise.reject(new StorageUnavailableError("lookup failed"));
      }
      const object = fake.objects.get(key(b, path));
      return Promise.resolve(
        object === undefined
          ? null
          : { size: object.bytes.length, contentType: object.contentType },
      );
    },
    readHeader(b, path, length) {
      const object = fake.objects.get(key(b, path));
      return Promise.resolve(
        object === undefined ? null : object.bytes.slice(0, length),
      );
    },
    remove(b, paths) {
      fake.removeCalls += 1;
      if (fake.failRemove) {
        return Promise.reject(new StorageUnavailableError("remove failed"));
      }
      for (const path of paths) fake.objects.delete(key(b, path));
      return Promise.resolve();
    },
    createSignedReadUrls(b, paths, ttl) {
      const out = new Map<string, string>();
      for (const path of paths) {
        if (fake.objects.has(key(b, path))) {
          out.set(
            path,
            `https://storage.test/${b}/${path}?token=signed&ttl=${ttl}`,
          );
        }
      }
      return Promise.resolve(out);
    },
    ensureBucket() {
      return Promise.resolve("created");
    },
  };
  return fake;
}

/** Smallest byte sequences that the header check accepts. */
export const IMAGES = {
  jpeg: (): Uint8Array =>
    Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(60).fill(0)]),
  png: (width = 640, height = 360): Uint8Array => {
    const bytes = new Uint8Array(64);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return bytes;
  },
  webp: (): Uint8Array => {
    const bytes = new Uint8Array(64);
    bytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    bytes.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
    bytes.set([99, 0, 0], 24); // width-1 = 99
    bytes.set([49, 0, 0], 27); // height-1 = 49
    return bytes;
  },
  /** Not an image at all (a script), whatever its name says. */
  script: (): Uint8Array =>
    new TextEncoder().encode("<script>alert(1)</script>"),
};
