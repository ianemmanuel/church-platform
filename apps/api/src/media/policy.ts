/**
 * What may be uploaded, and the limits, for the initial release: sermon cover
 * images only. Raster formats that browsers decode safely; no SVG (it can
 * carry script) and no animated or exotic formats. The same limits are set on
 * the storage bucket by `pnpm storage:setup`, so the provider enforces them
 * too; the API verifies them again after the upload.
 */
export interface ImageType {
  /** Extension of the server-generated object name. */
  extension: "jpg" | "png" | "webp";
  /** Extensions a client file name may carry for this type. */
  fileExtensions: readonly string[];
}

export const IMAGE_TYPES: Readonly<Record<string, ImageType>> = {
  "image/jpeg": { extension: "jpg", fileExtensions: ["jpg", "jpeg"] },
  "image/png": { extension: "png", fileExtensions: ["png"] },
  "image/webp": { extension: "webp", fileExtensions: ["webp"] },
};

export const COVER_IMAGE_LIMITS = {
  /** 5 MiB. */
  maxBytes: 5 * 1024 * 1024,
  /** Applied when the dimensions can be read from the file header. */
  maxDimension: 8000,
} as const;

/** How long the signed upload authorization lives (the provider fixes 2 h). */
export const SIGNED_UPLOAD_TTL_MS = 2 * 60 * 60 * 1000;

/** Extra wait after an intent expires before its object may be deleted. */
export const EXPIRY_GRACE_MS = 15 * 60 * 1000;
/** How long a verified, never-attached upload is kept. */
export const UNATTACHED_GRACE_MS = 24 * 60 * 60 * 1000;
/** Per user: outstanding (not yet attached) uploads. */
export const MAX_OUTSTANDING_UPLOADS = 20;

export const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/;

export type IntentValidation =
  | { ok: true; contentType: string; extension: ImageType["extension"] }
  | { ok: false; code: string; message: string };

/**
 * Validates what the browser CLAIMS about a file before any authorization is
 * issued. The claims are checked again against the stored object afterwards.
 */
export function validateIntent(input: {
  contentType: unknown;
  fileName: unknown;
  size: unknown;
}): IntentValidation {
  const contentType =
    typeof input.contentType === "string"
      ? input.contentType.trim().toLowerCase()
      : "";
  const type = Object.hasOwn(IMAGE_TYPES, contentType)
    ? IMAGE_TYPES[contentType]
    : undefined;
  if (type === undefined) {
    return {
      ok: false,
      code: "UNSUPPORTED_TYPE",
      message: "Only JPEG, PNG and WebP images can be uploaded.",
    };
  }
  const name = input.fileName;
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name.length > 255 ||
    // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
    /[\u0000-\u001F\u007F]/.test(name)
  ) {
    return {
      ok: false,
      code: "BAD_FILE_NAME",
      message: "The file name is not valid.",
    };
  }
  const dot = name.lastIndexOf(".");
  const extension = dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
  if (!type.fileExtensions.includes(extension)) {
    return {
      ok: false,
      code: "EXTENSION_MISMATCH",
      message: "The file extension does not match the image type.",
    };
  }
  if (
    typeof input.size !== "number" ||
    !Number.isInteger(input.size) ||
    input.size < 1
  ) {
    return {
      ok: false,
      code: "BAD_SIZE",
      message: "The file size is not valid.",
    };
  }
  if (input.size > COVER_IMAGE_LIMITS.maxBytes) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: `Images are limited to ${COVER_IMAGE_LIMITS.maxBytes / (1024 * 1024)} MB.`,
    };
  }
  return { ok: true, contentType, extension: type.extension };
}
