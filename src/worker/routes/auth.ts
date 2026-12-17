import { Hono } from "hono";
import {
  changePasswordSchema, forgotSchema, loginSchema, profileSchema, registerSchema, resetSchema, verifyCodeSchema,
} from "../../shared/schemas";
import type { AppEnv, Env } from "../env";
import { auditStmt } from "../lib/audit";
import { DUMMY_HASH, hashPassword, randomDigits, randomToken, sha256, verifyPassword } from "../lib/crypto";
import { userAccountStmts } from "../lib/ledger";
import { sendEmail, sendSms } from "../lib/notify";
import { rateLimit } from "../lib/ratelimit";
import { createSession, destroySession, revokeAllSessions } from "../lib/session";
import { getSetting } from "../lib/settings";
import { verifyTurnstile } from "../lib/turnstile";
import { HttpError, addSeconds, constraintName, newId, nowIso, parseJson } from "../lib/util";
import { requireUser } from "../middleware/auth";
import { bdPhone } from "../../shared/schemas";

export const authRoutes = new Hono<AppEnv>();

type UserRow = {
  id: string; full_name: string; email: string; phone: string; password_hash: string; status: string;
  failed_logins: number; locked_until: string | null; suspended_reason: string | null;
};

async function findByIdentifier(db: D1Database, identifier: string) {
  const id = identifier.trim();
  if (id.includes("@")) {
    return db.prepare("SELECT * FROM users WHERE email = ?").bind(id.toLowerCase()).first<UserRow>();
  }
  const phone = bdPhone.safeParse(id);
  if (!phone.success) return null;
  return db.prepare("SELECT * FROM users WHERE phone = ?").bind(phone.data).first<UserRow>();
}

async function authLimit(c: { env: Env; get: (k: "ip") => string }, bucket: string) {
  if (c.env.ENVIRONMENT === "test") return;
  const s = await getSetting(c.env.DB, "security");
  await rateLimit(c.env.DB, `auth:${bucket}:${c.get("ip")}`, s.rate_limit_auth_per_minute, 60);
}

/** Creates a 6-digit code (stored hashed), delivers it, and in development returns it for local testing. */
async function issueCode(env: Env, user: { id: string; email: string; phone: string }, purpose: "verify_email" | "verify_phone" | "password_reset") {
  const code = randomDigits(6);
  await env.DB.batch([
    env.DB.prepare("UPDATE verification_codes SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL").bind(nowIso(), user.id, purpose),
    env.DB.prepare("INSERT INTO verification_codes (id, user_id, purpose, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(newId("vc"), user.id, purpose, await sha256(`${user.id}:${purpose}:${code}`), addSeconds(new Date(), 15 * 60).toISOString()),
  ]);
  const text = `Your verification code is ${code}. It expires in 15 minutes. Never share this code. / আপনার যাচাই কোড ${code}। কাউকে জানাবেন না।`;
  if (purpose === "verify_phone") await sendSms(env, user.phone, text);
  else await sendEmail(env, user.email, purpose === "password_reset" ? "Password reset code" : "Verify your email", text);
  return env.ENVIRONMENT === "production" ? undefined : code;
}

async function consumeCode(db: D1Database, userId: string, purpose: string, code: string) {
  const row = await db
    .prepare(`SELECT id, code_hash, attempts FROM verification_codes
              WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1`)
    .bind(userId, purpose, nowIso())
    .first<{ id: string; code_hash: string; attempts: number }>();
  if (!row || row.attempts >= 5) throw new HttpError(400, "code_invalid", "The code is invalid or expired. Request a new one.");
  if ((await sha256(`${userId}:${purpose}:${code}`)) !== row.code_hash) {
    await db.prepare("UPDATE verification_codes SET attempts = attempts + 1 WHERE id = ?").bind(row.id).run();
    throw new HttpError(400, "code_invalid", "The code is invalid or expired. Request a new one.");
  }
  const r = await db.prepare("UPDATE verification_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL").bind(nowIso(), row.id).run();
  if (!r.meta.changes) throw new HttpError(400, "code_invalid", "The code has already been used.");
}

authRoutes.post("/register", async (c) => {
  await authLimit(c, "register");
  const body = await parseJson(c, registerSchema);
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  const reg = await getSetting(c.env.DB, "registration");
  if (!reg.enabled) throw new HttpError(403, "registration_closed", "Registration is currently closed");

  const db = c.env.DB;
  const dup = await db.prepare("SELECT email, phone FROM users WHERE email = ? OR phone = ?").bind(body.email, body.phone).first<{ email: string; phone: string }>();
  if (dup) {
    const fields: Record<string, string> = {};
    if (dup.email.toLowerCase() === body.email) fields.email = "This email is already registered";
    if (dup.phone === body.phone) fields.phone = "This phone number is already registered";
    throw new HttpError(409, "already_registered", "An account already exists", fields);
  }

  let referredBy: string | null = null;
  if (body.referral_code) {
    const referral = await getSetting(db, "referral");
    if (referral.enabled) {
      const ref = await db.prepare("SELECT id FROM users WHERE referral_code = ?").bind(body.referral_code.toUpperCase()).first<{ id: string }>();
      if (!ref) throw new HttpError(422, "validation_failed", "Invalid referral code", { referral_code: "Referral code not found" });
      referredBy = ref.id;
    }
  }

  const counter = await db.prepare("UPDATE user_counters SET value = value + 1 WHERE name = 'user_code' RETURNING value").first<{ value: number }>();
  const userId = newId("usr");
  const userCode = `U${counter!.value}`;
  const referralCode = randomToken(6).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "X");
  try {
    await db.batch([
      db.prepare(
        `INSERT INTO users (id, user_code, full_name, phone, email, password_hash, referral_code, referred_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(userId, userCode, body.full_name, body.phone, body.email, await hashPassword(body.password), referralCode, referredBy),
      ...userAccountStmts(db, userId),
      auditStmt(db, { actorType: "user", actorId: userId, action: "user.register", targetType: "user", targetId: userId, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (constraintName(e)?.startsWith("unique")) throw new HttpError(409, "already_registered", "An account already exists");
    throw e;
  }

  const login = await getSetting(db, "login");
  await createSession(c, "user", userId, login.session_hours * 3600, false);
  const dev: Record<string, string | undefined> = {};
  if (reg.require_email_verification) dev.email_code = await issueCode(c.env, { id: userId, email: body.email, phone: body.phone }, "verify_email");
  if (reg.require_phone_verification) dev.phone_code = await issueCode(c.env, { id: userId, email: body.email, phone: body.phone }, "verify_phone");
  return c.json({ ok: true, user: { id: userId, user_code: userCode }, ...(c.env.ENVIRONMENT !== "production" ? { dev } : {}) }, 201);
});

authRoutes.post("/login", async (c) => {
  await authLimit(c, "login");
  const body = await parseJson(c, loginSchema);
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  const db = c.env.DB;
  const login = await getSetting(db, "login");
  const user = await findByIdentifier(db, body.identifier);
  const invalid = new HttpError(401, "invalid_credentials", "Incorrect email/phone or password");

  if (!user) {
    await verifyPassword(body.password, DUMMY_HASH);
    throw invalid;
  }
  if (user.locked_until && user.locked_until > nowIso()) {
    throw new HttpError(423, "account_locked", "Too many failed attempts. Try again later or reset your password.");
  }
  if (!(await verifyPassword(body.password, user.password_hash))) {
    const fails = user.failed_logins + 1;
    const lock = fails >= login.max_failed_attempts ? addSeconds(new Date(), login.lockout_minutes * 60).toISOString() : null;
    await db.batch([
      db.prepare("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?").bind(lock ? 0 : fails, lock, user.id),
      auditStmt(db, { actorType: "user", actorId: user.id, action: lock ? "user.login_locked" : "user.login_failed", ip: c.get("ip") }),
    ]);
    throw invalid;
  }
  if (user.status !== "active") throw new HttpError(403, "account_suspended", "Your account is suspended. Contact support.");

  await db.batch([
    db.prepare("UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?").bind(nowIso(), user.id),
    auditStmt(db, { actorType: "user", actorId: user.id, action: "user.login", ip: c.get("ip") }),
  ]);
  const ttl = body.remember ? login.remember_days * 86400 : login.session_hours * 3600;
  await createSession(c, "user", user.id, ttl, body.remember);
  return c.json({ ok: true });
});

authRoutes.post("/logout", requireUser, async (c) => {
  await destroySession(c, "user", c.get("user")!.sessionId);
  return c.json({ ok: true });
});

authRoutes.post("/forgot-password", async (c) => {
  await authLimit(c, "forgot");
  const body = await parseJson(c, forgotSchema);
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  const user = await findByIdentifier(c.env.DB, body.identifier);
  let dev_code: string | undefined;
  if (user && user.status === "active") dev_code = await issueCode(c.env, user, "password_reset");
  // Same response whether or not the account exists.
  return c.json({ ok: true, message: "If the account exists, a reset code has been sent.", ...(dev_code ? { dev_code } : {}) });
});

authRoutes.post("/reset-password", async (c) => {
  await authLimit(c, "reset");
  const body = await parseJson(c, resetSchema);
  const user = await findByIdentifier(c.env.DB, body.identifier);
  if (!user) throw new HttpError(400, "code_invalid", "The code is invalid or expired. Request a new one.");
  await consumeCode(c.env.DB, user.id, "password_reset", body.code);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?")
      .bind(await hashPassword(body.password), nowIso(), user.id),
    auditStmt(c.env.DB, { actorType: "user", actorId: user.id, action: "user.password_reset", ip: c.get("ip") }),
  ]);
  await revokeAllSessions(c.env.DB, "user", user.id);
  return c.json({ ok: true });
});

// ── Authenticated account endpoints ──
authRoutes.get("/me", requireUser, async (c) => {
  const u = c.get("user")!;
  const row = await c.env.DB.prepare(
    `SELECT id, user_code, full_name, email, phone, status, language, referral_code, email_verified_at, phone_verified_at, created_at
     FROM users WHERE id = ?`,
  ).bind(u.id).first();
  return c.json({ user: row });
});

authRoutes.put("/me", requireUser, async (c) => {
  const body = await parseJson(c, profileSchema);
  await c.env.DB.prepare("UPDATE users SET full_name = ?, language = ?, updated_at = ? WHERE id = ?")
    .bind(body.full_name, body.language, nowIso(), c.get("user")!.id).run();
  return c.json({ ok: true });
});

authRoutes.post("/change-password", requireUser, async (c) => {
  await authLimit(c, "changepw");
  const body = await parseJson(c, changePasswordSchema);
  const u = c.get("user")!;
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(u.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(body.current_password, row.password_hash))) {
    throw new HttpError(422, "validation_failed", "Current password is incorrect", { current_password: "Incorrect password" });
  }
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").bind(await hashPassword(body.password), nowIso(), u.id),
    auditStmt(c.env.DB, { actorType: "user", actorId: u.id, action: "user.password_change", ip: c.get("ip") }),
  ]);
  await revokeAllSessions(c.env.DB, "user", u.id, u.sessionId);
  return c.json({ ok: true });
});

authRoutes.post("/send-verification", requireUser, async (c) => {
  await authLimit(c, "sendcode");
  const { channel } = await parseJson(c, verifyCodeSchema.pick({ channel: true }));
  const u = c.get("user")!;
  const code = await issueCode(c.env, u, channel === "email" ? "verify_email" : "verify_phone");
  return c.json({ ok: true, ...(code ? { dev_code: code } : {}) });
});

authRoutes.post("/verify", requireUser, async (c) => {
  await authLimit(c, "verify");
  const body = await parseJson(c, verifyCodeSchema);
  const u = c.get("user")!;
  await consumeCode(c.env.DB, u.id, body.channel === "email" ? "verify_email" : "verify_phone", body.code);
  const col = body.channel === "email" ? "email_verified_at" : "phone_verified_at";
  await c.env.DB.prepare(`UPDATE users SET ${col} = ?, updated_at = ? WHERE id = ?`).bind(nowIso(), nowIso(), u.id).run();
  return c.json({ ok: true });
});

authRoutes.get("/sessions", requireUser, async (c) => {
  const u = c.get("user")!;
  const { results } = await c.env.DB.prepare(
    `SELECT id, ip, user_agent, created_at, last_seen_at, expires_at FROM user_sessions
     WHERE subject_type = 'user' AND subject_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`,
  ).bind(u.id, nowIso()).all();
  return c.json({ sessions: results.map((s) => ({ ...s, current: s.id === u.sessionId })) });
});

authRoutes.delete("/sessions/:id", requireUser, async (c) => {
  const u = c.get("user")!;
  await c.env.DB.prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND subject_type = 'user' AND subject_id = ?")
    .bind(nowIso(), c.req.param("id"), u.id).run();
  return c.json({ ok: true });
});
