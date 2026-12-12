/**
 * Recognises JPEG, PNG and WebP from the first bytes of a file and, where the
 * header holds them, reads the pixel dimensions (PNG and WebP; JPEG
 * dimensions need a scan of the whole file, so they stay null). This is what
 * catches a file whose name or declared MIME type lies about its content.
 */
export interface ImageHeader {
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  width: number | null;
  height: number | null;
}

/** Bytes the verifier reads: enough for every header layout above. */
export const IMAGE_HEADER_BYTES = 64;

const ascii = (bytes: Uint8Array, start: number, end: number): string =>
  String.fromCharCode(...bytes.subarray(start, end));

const u32be = (b: Uint8Array, o: number): number =>
  (b[o] ?? 0) * 0x1000000 +
  ((b[o + 1] ?? 0) << 16) +
  ((b[o + 2] ?? 0) << 8) +
  (b[o + 3] ?? 0);

export function sniffImage(bytes: Uint8Array): ImageHeader | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return { mimeType: "image/jpeg", width: null, height: null };
  }

  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    ascii(bytes, 1, 4) === "PNG" &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    ascii(bytes, 12, 16) === "IHDR"
  ) {
    return {
      mimeType: "image/png",
      width: u32be(bytes, 16),
      height: u32be(bytes, 20),
    };
  }

  if (
    bytes.length >= 30 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 12) === "WEBP"
  ) {
    const chunk = ascii(bytes, 12, 16);
    const b = (i: number) => bytes[i] ?? 0;
    if (
      chunk === "VP8 " &&
      b(23) === 0x9d &&
      b(24) === 0x01 &&
      b(25) === 0x2a
    ) {
      return {
        mimeType: "image/webp",
        width: (b(26) | (b(27) << 8)) & 0x3fff,
        height: (b(28) | (b(29) << 8)) & 0x3fff,
      };
    }
    if (chunk === "VP8L" && b(20) === 0x2f) {
      return {
        mimeType: "image/webp",
        width: 1 + (b(21) | ((b(22) & 0x3f) << 8)),
        height: 1 + ((b(22) >> 6) | (b(23) << 2) | ((b(24) & 0x0f) << 10)),
      };
    }
    if (chunk === "VP8X") {
      return {
        mimeType: "image/webp",
        width: 1 + (b(24) | (b(25) << 8) | (b(26) << 16)),
        height: 1 + (b(27) | (b(28) << 8) | (b(29) << 16)),
      };
    }
  }
  return null;
}
