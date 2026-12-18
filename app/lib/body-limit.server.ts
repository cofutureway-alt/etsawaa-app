import { data } from "react-router";

/** Default cap for webhook bodies (Kashier, Rasvio and the Auth email hook send a few KB at most). */
export const WEBHOOK_BODY_LIMIT = 128 * 1024;

export class BodyTooLargeError extends Error {
  constructor() { super("body_too_large"); }
}

/**
 * Read a request body as text without ever holding more than `limit` bytes.
 * A declared Content-Length above the cap is refused before reading; otherwise
 * the stream is read chunk by chunk and cancelled as soon as the cap is passed.
 * Throws BodyTooLargeError; callers answer 413.
 */
export async function readBodyLimited(request: Request, limit = WEBHOOK_BODY_LIMIT): Promise<string> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const n = Number(declared);
    if (!Number.isFinite(n) || n < 0 || n > limit) throw new BodyTooLargeError();
  }
  if (!request.body) return "";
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
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const tooLarge = <T>(body: T = { received: false, reason: "payload_too_large" } as T) => data(body, { status: 413 });
