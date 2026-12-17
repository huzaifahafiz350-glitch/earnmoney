import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../env";
import { randomToken, sha256 } from "./crypto";
import { addSeconds, newId, nowIso } from "./util";

export const USER_COOKIE = "sid";
export const ADMIN_COOKIE = "asid";

type Subject = "user" | "admin";

const cookieName = (s: Subject) => (s === "user" ? USER_COOKIE : ADMIN_COOKIE);
const cookiePath = (s: Subject) => (s === "user" ? "/" : "/api/admin");

export async function createSession(c: Context<AppEnv>, subject: Subject, subjectId: string, ttlSeconds: number, remember: boolean) {
  const token = randomToken(32);
  const expires = addSeconds(new Date(), ttlSeconds);
  await c.env.DB.prepare(
    `INSERT INTO user_sessions (id, token_hash, subject_type, subject_id, ip, user_agent, remember, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(newId("ses"), await sha256(token), subject, subjectId, c.get("ip"), (c.req.header("user-agent") ?? "").slice(0, 300),
      remember ? 1 : 0, expires.toISOString())
    .run();
  setCookie(c, cookieName(subject), token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: subject === "admin" ? "Strict" : "Lax",
    path: cookiePath(subject),
    // Without "remember", the cookie is a browser-session cookie (server expiry still applies).
    ...(remember || subject === "admin" ? { expires } : {}),
  });
}

export async function loadSession(c: Context<AppEnv>, subject: Subject) {
  const token = getCookie(c, cookieName(subject));
  if (!token) return null;
  const row = await c.env.DB.prepare(
    `SELECT id, subject_id, last_seen_at FROM user_sessions
     WHERE token_hash = ? AND subject_type = ? AND revoked_at IS NULL AND expires_at > ?`,
  )
    .bind(await sha256(token), subject, nowIso())
    .first<{ id: string; subject_id: string; last_seen_at: string }>();
  if (!row) return null;
  // Touch at most once every 5 minutes to keep writes low.
  if (Date.now() - Date.parse(row.last_seen_at) > 300_000) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE id = ?").bind(nowIso(), row.id).run(),
    );
  }
  return row;
}

export async function destroySession(c: Context<AppEnv>, subject: Subject, sessionId?: string) {
  if (sessionId) await c.env.DB.prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ?").bind(nowIso(), sessionId).run();
  deleteCookie(c, cookieName(subject), { path: cookiePath(subject) });
}

export async function revokeAllSessions(db: D1Database, subject: Subject, subjectId: string, exceptId?: string) {
  await db
    .prepare(`UPDATE user_sessions SET revoked_at = ? WHERE subject_type = ? AND subject_id = ? AND revoked_at IS NULL AND id <> ?`)
    .bind(nowIso(), subject, subjectId, exceptId ?? "")
    .run();
}
