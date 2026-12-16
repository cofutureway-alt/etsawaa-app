/**
 * Full backups (server only): the admin's password check and the 5 minute
 * download link. The backup itself runs on the host (deploy/backup/worker.sh);
 * this server only holds a READ-only R2 key for one bucket.
 */
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "~/lib/env.server";

/**
 * Checks the password with a throwaway client: the signed-in session (and its
 * cookies) stay as they are, and the extra session is closed right away.
 */
export async function passwordMatches(email: string | undefined, password: string): Promise<boolean> {
  const env = getSupabaseEnv();
  if (!env || !email || !password || password.length > 200) return false;
  const probe = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await probe.auth.signInWithPassword({ email, password });
  if (error || !data.session) return false;
  await probe.auth.signOut({ scope: "local" }).catch(() => undefined);
  return true;
}

export interface R2Read { account: string; bucket: string; keyId: string; secret: string }

export function r2ReadConfig(): R2Read | null {
  getSupabaseEnv(); // loads .env
  const { R2_BACKUP_ACCOUNT_ID: account, R2_BACKUP_BUCKET: bucket, R2_BACKUP_READ_KEY_ID: keyId, R2_BACKUP_READ_SECRET: secret } = process.env;
  return account && bucket && keyId && secret ? { account, bucket, keyId, secret } : null;
}

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key: crypto.BinaryLike, v: string) => crypto.createHmac("sha256", key).update(v).digest();

/** AWS SigV4 query-signed GET (what R2 accepts as a presigned URL). */
export function presignGet(cfg: R2Read, key: string, seconds = 300, now = new Date()): string {
  if (!/^full\/[A-Za-z0-9._-]+$/.test(key)) throw new Error("bad_key");
  const host = `${cfg.account}.r2.cloudflarestorage.com`;
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = `/${enc(cfg.bucket)}/${key.split("/").map(enc).join("/")}`;
  const file = key.split("/").pop()!;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.keyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host",
    "response-content-disposition": `attachment; filename="${file}"`,
  };
  const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k]!)}`).join("&");
  const canonical = ["GET", path, qs, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, crypto.createHash("sha256").update(canonical).digest("hex")].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${cfg.secret}`, day), "auto"), "s3"), "aws4_request");
  const signature = crypto.createHmac("sha256", signingKey).update(toSign).digest("hex");
  return `https://${host}${path}?${qs}&X-Amz-Signature=${signature}`;
}
