import type { Context } from "hono";
import type { ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string, public details?: unknown) {
    super(message ?? code);
  }
}

export const nowIso = () => new Date().toISOString();
export const addSeconds = (d: Date, s: number) => new Date(d.getTime() + s * 1000);
export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;

/** Calendar date in Asia/Dhaka (UTC+6, no DST). Daily limits reset at Dhaka midnight. */
export function dhakaDate(d = new Date()): string {
  return new Date(d.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function parseJson<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be JSON");
  }
  const r = schema.safeParse(body);
  if (!r.success) {
    const fields: Record<string, string> = {};
    for (const issue of r.error.issues) fields[issue.path.join(".") || "_"] ??= issue.message;
    throw new HttpError(422, "validation_failed", "Please check the highlighted fields", fields);
  }
  return r.data;
}

export function pageParams(c: Context, maxLimit = 100) {
  const page = Math.max(1, Number(c.req.query("page") ?? 1) | 0);
  const limit = Math.min(maxLimit, Math.max(1, Number(c.req.query("limit") ?? 20) | 0));
  return { page, limit, offset: (page - 1) * limit };
}

/** D1 surfaces constraint failures as error messages; map the ones we rely on. */
export function constraintName(e: unknown): string | null {
  const msg = String((e as Error)?.message ?? e);
  if (msg.includes("guard_failed")) return "guard";
  if (msg.includes("UNIQUE constraint failed")) return "unique:" + (msg.split("UNIQUE constraint failed:")[1] ?? "").trim();
  if (msg.includes("CHECK constraint failed")) return "check:" + (msg.split("CHECK constraint failed:")[1] ?? "").trim();
  if (msg.includes("invalid") && msg.includes("transition")) return "transition";
  if (msg.includes("immutable") || msg.includes("append-only") || msg.includes("cannot be deleted")) return "immutable";
  return null;
}

export const guardStmt = (db: D1Database) => db.prepare("INSERT INTO _guard (ok) SELECT 0 WHERE changes() = 0");

export function jsonParse<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function maskPhone(p: string) {
  return p.length > 6 ? p.slice(0, 3) + "****" + p.slice(-4) : p;
}
