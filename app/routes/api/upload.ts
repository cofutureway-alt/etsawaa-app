import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { databaseError } from "~/lib/error-log.server";
import { recordAppAudit } from "~/lib/audit-log.server";
import { data, type ActionFunctionArgs } from "react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getViewer } from "~/lib/auth/guards";
import { clientSwitch } from "~/lib/supabase/request-scope";
import { DOCUMENTS_BUCKET_MAX_MB, normalizeMime, publicMediaUrl, VIDEO_MIMES } from "~/lib/media.shared";
import { boundedFormData, processUpload, processedObjectPath, UploadRejected } from "~/lib/media-pipeline.server";
import { isRateLimited, rateLimit, recordHit } from "~/lib/rate-limit.server";
import { loadMediaSettings } from "~/features/media/server-api";
import { DOCUMENT_TYPES, type DocumentType } from "~/features/vendor/config";
import { fetchVendorConfig, fetchVendorRow } from "~/features/vendor/api";
import { ID_SIDE_POSITION } from "~/features/vendor/id-sides";
import { documentMime, PHONE_DOCUMENT_MAX_BYTES } from "~/features/vendor/documents";

/**
 * POST /api/upload — uploads that are NOT part of the media library.
 *
 * The request cookie identifies the caller. After a clean scan the server
 * stores bytes with its service-role client; client INSERT/UPDATE on final
 * storage objects is revoked, including for authenticated callers.
 *
 *   op=image          {bucket: media|documents, file}  → {path, url}
 *       Customer images (owner rule: customers have no media library) — the
 *       profile avatar (media) and refund evidence (documents, private).
 *   op=reviewMedia    {file}                           → {path, kind}
 *       Buyer review photos / videos into the public media bucket under the
 *       caller's own u/{uid}/ prefix.
 *   op=vendorDocument {docType, file, replaceId?}     → {path, id}
 *   op=vendorDocumentDelete {id}                      → {ok}
 *       Vendor KYC document into the private documents bucket + its
 *       vendor_documents row. The vendor is resolved from the session, never
 *       taken from the form.
 *
 * Every limit is re-checked here; the browser checks are advisory.
 */

// every raster type the pipeline turns into WebP (avatars, refund evidence)
const IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Aggregate body cap: one allowed video (settings max 50 MB) plus multipart overhead. */
const MAX_UPLOAD_BODY_BYTES = 51 * 1024 * 1024;
const UPLOAD_RATE_LIMIT = 60;
const REVIEW_MEDIA_RATE_LIMIT = 30;
const UPLOAD_RATE_WINDOW_MS = 10 * 60_000;
const DAILY_QUOTA_MB = 300;
const DAILY_QUOTA_WINDOW_MS = 24 * 60 * 60_000;
const uploadQuotaKey = (uid: string) => `upload-bytes:${uid}`;

/** In-memory per-user stored-bytes budget (L18/L20); the DB quota is an owner decision. */
function quotaAllows(uid: string, bytes: number): boolean {
  const mb = Math.max(1, Math.ceil(bytes / (1024 * 1024)));
  if (mb > DAILY_QUOTA_MB) return false;
  return !isRateLimited(uploadQuotaKey(uid), DAILY_QUOTA_MB - mb + 1);
}

function chargeQuota(uid: string, bytes: number): void {
  const mb = Math.max(1, Math.ceil(bytes / (1024 * 1024)));
  for (let i = 0; i < mb && i < DAILY_QUOTA_MB; i++) recordHit(uploadQuotaKey(uid), DAILY_QUOTA_WINDOW_MS);
}

export async function action({ request }: ActionFunctionArgs) {
  const { client, headers } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false, reason: "db_unavailable" }, { status: 503 });
  const { viewer } = (await getViewer(client)) ?? { viewer: null };
  if (!viewer) return data({ ok: false, reason: "unauthorized" }, { status: 401, headers });
  const uid = viewer.user.id;
  // L20: per-user request budget before the body is read/parsed.
  if (!rateLimit(`upload:user:${uid}`, UPLOAD_RATE_LIMIT, UPLOAD_RATE_WINDOW_MS)) {
    return data({ ok: false, reason: "rate_limited" }, { status: 429, headers });
  }

  // L19: bound the aggregate multipart body while reading, before parsing.
  const parsedForm = await boundedFormData(request, MAX_UPLOAD_BODY_BYTES);
  if (parsedForm.tooLarge) return data({ ok: false, reason: "too_large" }, { status: 413, headers });
  const form = parsedForm.form;
  // switched into a merchant account: identity documents and private files stay closed
  if (clientSwitch(client) && (String(form?.get("op") ?? "").startsWith("vendorDocument") || form?.get("bucket") === "documents")) {
    return data({ ok: false, reason: "switch_blocked" }, { status: 403, headers });
  }
  if (form && String(form.get("op") ?? "") === "vendorDocumentDelete") {
    const vendor = await fetchVendorRow(client, uid);
    if (!vendor) return data({ ok: false, reason: "no_vendor" }, { status: 403, headers });
    if (vendor.status === "declined") return data({ ok: false, reason: "onboarding_locked" }, { status: 403, headers });
    const removed = await removeDocument(client, vendor.id, String(form.get("id") ?? ""));
    return removed ? data({ ok: true }, { headers }) : data({ ok: false, reason: "not_removable" }, { status: 400, headers });
  }
  const file = form?.get("file");
  if (!form || !(file instanceof File) || file.size === 0) {
    return data({ ok: false, reason: "no_file" }, { status: 400, headers });
  }
  const op = String(form.get("op") ?? "");

  if (op === "reviewMedia") {
    if (!rateLimit(`review-media:${uid}`, REVIEW_MEDIA_RATE_LIMIT, UPLOAD_RATE_WINDOW_MS)) {
      return data({ ok: false, reason: "rate_limited" }, { status: 429, headers });
    }
    // buyer review attachments: everything is virus-scanned by store();
    // images become WebP, videos are kept as is and only when the media policy allows them
    const settings = await loadMediaSettings(client);
    const mime = normalizeMime(file.type, file.name);
    const image = IMAGE_MIMES.includes(mime);
    const video = VIDEO_MIMES.includes(mime);
    if (!image && !video) return data({ ok: false, reason: "invalid_file" }, { status: 400, headers });
    if (image && file.size > IMAGE_MAX_BYTES) {
      return data({ ok: false, reason: "too_large", max: 5 }, { status: 400, headers });
    }
    if (video) {
      if (!settings.allow_video) return data({ ok: false, reason: "video_off" }, { status: 400, headers });
      if (file.size > settings.max_video_mb * 1024 * 1024) {
        return data({ ok: false, reason: "too_large", max: settings.max_video_mb }, { status: 400, headers });
      }
    }
    if (!quotaAllows(uid, file.size)) return data({ ok: false, reason: "quota_exceeded" }, { status: 429, headers });
    const stored = await store("media", uid, file, settings.max_dimensions_px);
    if (typeof stored !== "string") return data({ ok: false, reason: stored.reason }, { status: stored.status, headers });
    return data({ ok: true, path: stored, kind: image ? "image" : "video" }, { headers });
  }

  if (op === "image") {
    const bucket = String(form.get("bucket") ?? "");
    if (bucket !== "media" && bucket !== "documents") {
      return data({ ok: false, reason: "bad_bucket" }, { status: 400, headers });
    }
    if (!IMAGE_MIMES.includes(normalizeMime(file.type, file.name)) || file.size > IMAGE_MAX_BYTES) {
      return data({ ok: false, reason: "invalid_file" }, { status: 400, headers });
    }
    if (!quotaAllows(uid, file.size)) return data({ ok: false, reason: "quota_exceeded" }, { status: 429, headers });
    const settings = await loadMediaSettings(client);
    const stored = await store(bucket, uid, file, settings.max_dimensions_px);
    if (typeof stored !== "string") return data({ ok: false, reason: stored.reason }, { status: stored.status, headers });
    const path = stored;
    const switched = clientSwitch(client);
    if (switched) {
      // written with the service role, so the database cannot attribute it
      await recordAppAudit(switched.staff, {
        action: "switch.upload", entity: "storage", entity_id: path, before: null, after: { bucket },
        acting_as: switched.merchant, switch_id: switched.id,
      });
    }
    // public bucket only: the rich-text editor inserts this URL into the HTML
    const url = bucket === "media" ? publicMediaUrl(process.env.SUPABASE_URL ?? "", path) : null;
    return data({ ok: true, path, url }, { headers });
  }

  if (op === "vendorDocument") {
    const docType = String(form.get("docType") ?? "");
    if (!(DOCUMENT_TYPES as readonly string[]).includes(docType)) {
      return data({ ok: false, reason: "bad_type" }, { status: 400, headers });
    }
    const [vendor, config, settings] = await Promise.all([
      fetchVendorRow(client, uid),
      fetchVendorConfig(client),
      loadMediaSettings(client),
    ]);
    if (!vendor) return data({ ok: false, reason: "no_vendor" }, { status: 403, headers });
    if (vendor.status === "suspended") return data({ ok: false, reason: "store_suspended" }, { status: 403, headers });
    const maxMb = Math.min(config.max_document_mb, DOCUMENTS_BUCKET_MAX_MB);
    const mime = documentMime(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
    if (!mime) {
      return data({ ok: false, reason: "bad_mime" }, { status: 400, headers });
    }
    if (file.size > (mime === "application/pdf" ? maxMb * 1024 * 1024 : PHONE_DOCUMENT_MAX_BYTES)) {
      return data({ ok: false, reason: "too_large", max: maxMb }, { status: 400, headers });
    }
    if (!quotaAllows(uid, file.size)) return data({ ok: false, reason: "quota_exceeded" }, { status: 429, headers });
    let out;
    try {
      out = await processUpload(
        new Uint8Array(await file.arrayBuffer()),
        mime,
        mime === "application/pdf" ? "document.pdf" : file.name,
        settings.max_dimensions_px,
      );
    } catch (error) {
      const reason = error instanceof UploadRejected ? error.reason : "upload_failed";
      return data({ ok: false, reason }, { status: reason === "scan_unavailable" ? 503 : 422, headers });
    }
    if (out.bytes.length > maxMb * 1024 * 1024) return data({ ok: false, reason: "too_large", max: maxMb }, { status: 400, headers });
    if (!quotaAllows(uid, out.bytes.length)) return data({ ok: false, reason: "quota_exceeded" }, { status: 429, headers });
    const path = processedObjectPath(uid, out.ext);
    const storage = getSupabaseAdminClient();
    if (!storage) return data({ ok: false, reason: "db_unavailable" }, { status: 503, headers });
    const stored = await storage.storage.from("documents").upload(path, out.bytes, { contentType: out.mime, upsert: false });
    if (stored.error) return data({ ok: false, reason: "upload_failed" }, { status: 502, headers });
    chargeQuota(uid, out.bytes.length);
    // every image is its own row (a document type may have several pages);
    // `replaceId` swaps out one rejected/pending image of this store
    // the national ID is two images, front and back (position 1 / 2)
    const side = docType === "national_id" ? String(form.get("side") ?? "") : "";
    const position = side === "front" || side === "back" ? ID_SIDE_POSITION[side] : 0;
    const { data: row, error } = await client.from("vendor_documents").insert({
      vendor_id: vendor.id,
      type: docType as DocumentType,
      bucket: "documents",
      path, original_name: file.name, mime: out.mime, size_bytes: out.bytes.length,
      position,
    }).select("id").single();
    if (error || !row) {
      // no row points at the object — don't leave it orphaned
      await client.storage.from("documents").remove([path]);
      return data({ ok: false, reason: await databaseError(error, { request, status: 500 }, error?.message.includes("row-level security") ? "store_suspended" : "save_failed") }, { status: 500, headers });
    }
    const replaceId = String(form.get("replaceId") ?? "");
    if (replaceId) await removeDocument(client, vendor.id, replaceId);
    // a new image of an ID side replaces the earlier one of that side (verified ones stay)
    if (position) {
      const { data: same } = await client.from("vendor_documents").select("id")
        .eq("vendor_id", vendor.id).eq("type", "national_id").eq("position", position)
        .neq("status", "verified").neq("id", (row as { id: string }).id);
      for (const old of (same ?? []) as Array<{ id: string }>) await removeDocument(client, vendor.id, old.id);
    }
    return data({ ok: true, path, id: (row as { id: string }).id }, { headers });
  }

  return data({ ok: false, reason: "bad_op" }, { status: 400, headers });
}

/** Delete one not-yet-verified document of this store (RLS refuses verified ones). */
async function removeDocument(client: SupabaseClient, vendorId: string, id: string): Promise<boolean> {
  const { data: rows } = await client.from("vendor_documents").delete()
    .eq("id", id).eq("vendor_id", vendorId).neq("status", "verified").select("path");
  const paths = ((rows ?? []) as Array<{ path: string }>).map((r) => r.path);
  if (paths.length) await client.storage.from("documents").remove(paths);
  return paths.length > 0;
}

/**
 * Virus-scan, convert images to WebP, then upload under the caller's own
 * u/{uid}/ prefix, derived from the authenticated viewer. Returns the path, or why not.
 */
async function store(
  bucket: string,
  uid: string,
  file: File,
  maxDimensionsPx?: number,
): Promise<string | { reason: string; status: number }> {
  let out;
  try {
    out = await processUpload(
      new Uint8Array(await file.arrayBuffer()),
      normalizeMime(file.type, file.name),
      file.name,
      maxDimensionsPx,
    );
  } catch (e) {
    if (e instanceof UploadRejected) return { reason: e.reason, status: e.reason === "scan_unavailable" ? 503 : 422 };
    throw e;
  }
  if (!quotaAllows(uid, out.bytes.length)) return { reason: "quota_exceeded", status: 429 };
  const path = processedObjectPath(uid, out.ext);
  const storage = getSupabaseAdminClient();
  if (!storage) return { reason: "db_unavailable", status: 503 };
  const { error } = await storage.storage.from(bucket).upload(path, out.bytes, {
    contentType: out.mime,
    upsert: false,
  });
  if (error) return { reason: "upload_failed", status: 502 };
  chargeQuota(uid, out.bytes.length);
  return path;
}
