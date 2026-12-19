import net from "node:net";
import { DEFAULT_MEDIA_SETTINGS } from "./media.shared";

/**
 * Upload pipeline shared by every server-side upload path (media library,
 * /api/upload, Google avatar import, contact attachments):
 *
 *   1. scanForViruses — the bytes are streamed to ClamAV (clamd INSTREAM on the
 *      `etsawaa-clamav` container). FAIL-CLOSED: if the scanner is down the
 *      upload is refused ("scan_unavailable"), never stored unscanned.
 *   2. toWebp — raster images (jpeg/png/gif/avif/tiff/bmp) are re-encoded to
 *      WebP (EXIF orientation applied, metadata stripped, longest side capped).
 *      Re-encoding also neutralises image/script polyglots. Animated GIFs stay
 *      animated. WebP input is kept as is; SVG/PDF/video are never touched.
 *
 * Env: CLAMAV_HOST (default etsawaa-clamav), CLAMAV_PORT (3310),
 *      MEDIA_SCAN=off disables scanning (local dev without clamd only).
 */

export class UploadRejected extends Error {
  constructor(public reason: "infected" | "scan_unavailable" | "bad_image", public detail?: string) {
    super(reason);
  }
}

const CHUNK = 64 * 1024;
const SCAN_TIMEOUT_MS = 120_000;

/** Stream bytes to clamd; resolves when clean, throws UploadRejected otherwise. */
export async function scanForViruses(bytes: Uint8Array): Promise<void> {
  if (process.env.MEDIA_SCAN === "off") return;
  const host = process.env.CLAMAV_HOST || "etsawaa-clamav";
  const port = Number(process.env.CLAMAV_PORT || 3310);
  const reply = await new Promise<string>((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    let out = "";
    const timer = setTimeout(() => { sock.destroy(); reject(new Error("timeout")); }, SCAN_TIMEOUT_MS);
    sock.on("error", (e) => { clearTimeout(timer); reject(e); });
    sock.on("data", (d) => { out += d.toString("utf8"); });
    sock.on("end", () => { clearTimeout(timer); resolve(out); });
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length, 0);
        sock.write(len);
        sock.write(part);
      }
      sock.write(Buffer.alloc(4)); // zero-length chunk = end of stream
    });
  }).catch((e: unknown) => {
    console.error("[media-scan] clamd unreachable:", e instanceof Error ? e.message : e);
    throw new UploadRejected("scan_unavailable");
  });
  const text = reply.replace(/\0/g, "").trim();
  if (/\bOK$/.test(text)) return;
  if (/FOUND$/.test(text)) {
    const name = text.replace(/^stream:\s*/, "").replace(/\s*FOUND$/, "");
    console.warn("[media-scan] infected upload refused:", name);
    throw new UploadRejected("infected", name);
  }
  // "INSTREAM size limit exceeded" and other clamd errors: refuse, never store unscanned
  console.error("[media-scan] clamd error:", text);
  throw new UploadRejected("scan_unavailable", text);
}

const CONVERTIBLE = new Set([
  "image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/gif", "image/avif",
  "image/tiff", "image/heic", "image/heif", "image/bmp",
]);
// HEIC uses a bundled libheif decoder: sharp's prebuilt binaries lack HEVC.
const MAX_SIDE = 2560;

export interface ProcessedFile {
  bytes: Uint8Array;
  mime: string;
  /** extension for the object path (without dot) */
  ext: string;
  width: number | null;
  height: number | null;
}

const MAX_PIXELS = 80_000_000;
/** Upper bound accepted for settings.max_dimensions_px (matches the admin schema). */
const MAX_DIMENSIONS_PX_LIMIT = 8000;

/**
 * Parse a urlencoded/multipart form without buffering more than `limit` bytes:
 * a declared Content-Length above the cap is refused before reading, otherwise
 * the stream is read chunk by chunk and cancelled once past it. Returns a null
 * form for a missing/malformed body; tooLarge marks a 413.
 */
export async function boundedFormData(
  request: Request,
  limit: number,
): Promise<{ form: FormData | null; tooLarge: boolean }> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const n = Number(declared);
    if (!Number.isFinite(n) || n < 0 || n > limit) return { form: null, tooLarge: true };
  }
  if (!request.body) return { form: null, tooLarge: false };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return { form: null, tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return { form: null, tooLarge: false };
  const headers = new Headers();
  const type = request.headers.get("content-type");
  if (type) headers.set("content-type", type);
  try {
    const form = await new Request(request.url, {
      method: "POST",
      headers,
      body: new Uint8Array(Buffer.concat(chunks)),
    }).formData();
    return { form, tooLarge: false };
  } catch {
    return { form: null, tooLarge: false };
  }
}

/**
 * Largest width*height declared by the HEIF `ispe` (image spatial extents)
 * boxes, read from the container WITHOUT decoding pixels. null when none found.
 */
export function heifDeclaredPixels(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let max: number | null = null;
  // box layout: size(4) 'ispe'(4) version+flags(4) width(4) height(4)
  for (let i = 4; i + 16 <= bytes.length; i++) {
    if (bytes[i] === 0x69 && bytes[i + 1] === 0x73 && bytes[i + 2] === 0x70 && bytes[i + 3] === 0x65) {
      const px = view.getUint32(i + 8) * view.getUint32(i + 12);
      if (max === null || px > max) max = px;
    }
  }
  return max;
}

/**
 * Re-encode a raster image to WebP; other types pass through unchanged.
 * Stored-as-is raster images (WebP and any other non-converted image/*) are
 * bounded by `maxDimensionsPx` (L6/L11): oversized ones are downscaled and
 * re-encoded to WebP before storage, mirroring the converted-image path.
 */
export async function toWebp(
  bytes: Uint8Array,
  mime: string,
  fallbackExt: string,
  maxDimensionsPx: number = DEFAULT_MEDIA_SETTINGS.max_dimensions_px,
): Promise<ProcessedFile> {
  const storedAsIs = !CONVERTIBLE.has(mime) && mime !== "image/webp";
  if (storedAsIs && !(mime.startsWith("image/") && mime !== "image/svg+xml")) {
    return { bytes, mime, ext: fallbackExt, width: null, height: null };
  }
  const requested = Math.floor(Number(maxDimensionsPx));
  const maxPx = Number.isFinite(requested)
    ? Math.max(100, Math.min(requested, MAX_DIMENSIONS_PX_LIMIT))
    : DEFAULT_MEDIA_SETTINGS.max_dimensions_px;
  const sharp = (await import("sharp")).default;
  try {
    let animated = mime === "image/gif";
    if (mime === "image/webp" || storedAsIs) {
      let meta;
      try {
        meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
      } catch (e) {
        if (mime === "image/webp") throw e;
        // unknown stored-as-is image sharp cannot read: keep the previous pass-through
        return { bytes, mime, ext: fallbackExt, width: null, height: null };
      }
      const w = meta.width ?? null;
      const h = meta.height ?? null;
      if (mime === "image/webp" && (w === null || h === null || w * h > MAX_PIXELS)) throw new UploadRejected("bad_image");
      if (w === null || h === null || (w <= maxPx && h <= maxPx && w * h <= MAX_PIXELS)) {
        return { bytes, mime, ext: mime === "image/webp" ? "webp" : fallbackExt, width: w, height: h };
      }
      animated = (meta.pages ?? 1) > 1;
    }
    let image = sharp(bytes, { animated, limitInputPixels: 80_000_000 });
    if (mime === "image/heic" || mime === "image/heif") {
      // bound the declared size BEFORE libheif allocates the pixel buffer
      const declared = heifDeclaredPixels(bytes);
      if (declared === null || declared <= 0 || declared > MAX_PIXELS) throw new UploadRejected("bad_image");
      const decode = (await import("heic-decode")).default;
      const decoded = await decode({ buffer: bytes });
      if (decoded.width * decoded.height > MAX_PIXELS) throw new UploadRejected("bad_image");
      image = sharp(new Uint8Array(decoded.data), { raw: { width: decoded.width, height: decoded.height, channels: 4 } });
    }
    const sideCap = storedAsIs || mime === "image/webp" ? maxPx : Math.min(MAX_SIDE, maxPx);
    const { data, info } = await image
      .rotate()
      .resize({ width: sideCap, height: sideCap, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: new Uint8Array(data), mime: "image/webp", ext: "webp", width: info.width, height: animated ? (info.pageHeight ?? info.height) : info.height };
  } catch (e) {
    if (e instanceof UploadRejected) throw e;
    console.warn("[media-webp] not a decodable image:", e instanceof Error ? e.message : e);
    throw new UploadRejected("bad_image");
  }
}

/** Scan, then convert. Use for every new upload. */
export async function processUpload(
  bytes: Uint8Array,
  mime: string,
  fileName: string,
  maxDimensionsPx?: number,
): Promise<ProcessedFile> {
  await scanForViruses(bytes);
  const dot = fileName.lastIndexOf(".");
  const ext = (dot >= 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "") || "bin";
  return toWebp(bytes, mime, ext, maxDimensionsPx);
}

/** u/{uid}/{uuid}.{ext} — same shape as buildObjectPath, with the processed extension. */
export function processedObjectPath(uid: string, ext: string): string {
  return `u/${uid}/${crypto.randomUUID()}.${ext}`;
}
