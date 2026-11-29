import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const requestIds = new WeakMap<Request, string>();
function requestId(request?: Request): string {
  if (!request) return randomUUID();
  let id = requestIds.get(request);
  if (!id) { id = randomUUID(); requestIds.set(request, id); }
  return id;
}

export interface ErrorContext { request?: Request; route?: string; status?: number; userId?: string | null }
export interface ErrorLogRow {
  route: string; method: string; status: number; code: string; message: string;
  user_id: string | null; request_id: string;
}

/** Never capture headers, cookies, body, stack or error details. */
export function safeErrorMessage(error: unknown): string {
  const message = typeof error === "object" && error !== null && "message" in error
    ? String(error.message) : typeof error === "string" ? error : "Unexpected server error";
  return message
    .replace(/https?:\/\/[^\s]+/gi, "[url]")
    .replace(/(?:bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]+/gi, "[token]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "[token]")
    .replace(/'(?:''|[^'])*'|"(?:\\.|[^"\\])*"/g, "[value]")
    .replace(/\b(?:password|passwd|token|secret|cookie|authorization|api[_-]?key)\b\s*[:=]\s*[^\s,;]+/gi, "[redacted]")
    .replace(/\([^)]*\)=\([^)]*\)/g, "([fields])=([values])")
    .slice(0, 500);
}

export function databaseErrorCode(error: unknown): "duplicate" | "in_use" | "invalid_value" | "forbidden" | "failed" {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code === "23505") return "duplicate";
  if (code === "23503") return "in_use";
  if (code === "23514") return "invalid_value";
  if (["42501", "PGRST301", "PGRST302"].includes(code) || /row.level security|permission denied/i.test(safeErrorMessage(error))) return "forbidden";
  return "failed";
}

export async function logServerError(error: unknown, context: ErrorContext = {}, client?: SupabaseClient | null): Promise<void> {
  const row: ErrorLogRow = {
    route: (context.request ? new URL(context.request.url).pathname : context.route ?? "server").slice(0, 200),
    method: context.request?.method ?? "SERVER", status: context.status ?? 500,
    code: databaseErrorCode(error), message: safeErrorMessage(error),
    user_id: context.userId ?? null, request_id: requestId(context.request),
  };
  console.error("app_error", row);
  try {
    const db = client === undefined ? (await import("./supabase/admin")).getSupabaseAdminClient() : client;
    if (db) {
      const { error: writeError } = await db.from("app_error_logs").insert(row);
      if (writeError) console.error("app_error_log_write_failed", row.request_id);
    }
  } catch { console.error("app_error_log_unavailable", row.request_id); }
}

/** Preserve explicit domain translations while removing database text. */
export async function databaseError(error: unknown, context: ErrorContext = {}, knownCode?: string): Promise<string> {
  await logServerError(error, context);
  return knownCode ?? databaseErrorCode(error);
}
