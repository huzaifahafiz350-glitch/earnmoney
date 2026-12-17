import { Hono } from "hono";
import { z } from "zod";
import { password } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { auditStmt } from "../../lib/audit";
import { DUMMY_HASH, hashPassword, timingSafeEqual, verifyPassword } from "../../lib/crypto";
import { rateLimit } from "../../lib/ratelimit";
import { createSession, destroySession } from "../../lib/session";
import { getSetting } from "../../lib/settings";
import { verifyTurnstile } from "../../lib/turnstile";
import { HttpError, addSeconds, newId, nowIso, parseJson } from "../../lib/util";
import { requireAdmin } from "../../middleware/auth";

export const adminAuthRoutes = new Hono<AppEnv>();

/** One-time bootstrap of the first Super Admin. Requires the ADMIN_SETUP_TOKEN secret and only works while no admin exists. */
adminAuthRoutes.post("/setup", async (c) => {
  if (c.env.ENVIRONMENT !== "test") await rateLimit(c.env.DB, `adminsetup:${c.get("ip")}`, 5, 600);
  const body = await parseJson(c, z.object({ setup_token: z.string(), email: z.string().email(), full_name: z.string().min(2).max(80), password }));
  if (!c.env.ADMIN_SETUP_TOKEN || !timingSafeEqual(body.setup_token, c.env.ADMIN_SETUP_TOKEN)) throw new HttpError(403, "forbidden", "Invalid setup token");
  const id = newId("adm");
  const db = c.env.DB;
  const r = await db.prepare(
    `INSERT INTO admin_users (id, email, full_name, password_hash, role_id)
     SELECT ?, ?, ?, ?, 'super_admin' WHERE NOT EXISTS (SELECT 1 FROM admin_users)`,
  ).bind(id, body.email.toLowerCase(), body.full_name, await hashPassword(body.password)).run();
  if (!r.meta.changes) throw new HttpError(409, "already_setup", "An admin already exists");
  await db.batch([auditStmt(db, { actorType: "admin", actorId: id, action: "admin.bootstrap", targetType: "admin", targetId: id, ip: c.get("ip") })]);
  return c.json({ ok: true }, 201);
});

adminAuthRoutes.post("/login", async (c) => {
  if (c.env.ENVIRONMENT !== "test") await rateLimit(c.env.DB, `adminlogin:${c.get("ip")}`, 10, 60);
  const body = await parseJson(c, z.object({ email: z.string().email(), password: z.string().min(1).max(128), turnstile_token: z.string().optional() }));
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  const db = c.env.DB;
  const login = await getSetting(db, "login");
  const a = await db.prepare("SELECT * FROM admin_users WHERE email = ?").bind(body.email.toLowerCase())
    .first<{ id: string; password_hash: string; status: string; failed_logins: number; locked_until: string | null }>();
  const invalid = new HttpError(401, "invalid_credentials", "Incorrect email or password");
  if (!a) { await verifyPassword(body.password, DUMMY_HASH); throw invalid; }
  if (a.locked_until && a.locked_until > nowIso()) throw new HttpError(423, "account_locked", "Too many failed attempts. Try again later.");
  if (!(await verifyPassword(body.password, a.password_hash))) {
    const fails = a.failed_logins + 1;
    const lock = fails >= login.max_failed_attempts ? addSeconds(new Date(), login.lockout_minutes * 60).toISOString() : null;
    await db.batch([
      db.prepare("UPDATE admin_users SET failed_logins = ?, locked_until = ? WHERE id = ?").bind(lock ? 0 : fails, lock, a.id),
      auditStmt(db, { actorType: "admin", actorId: a.id, action: "admin.login_failed", ip: c.get("ip") }),
    ]);
    throw invalid;
  }
  if (a.status !== "active") throw new HttpError(403, "account_disabled", "This admin account is disabled");
  await db.batch([
    db.prepare("UPDATE admin_users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?").bind(nowIso(), a.id),
    auditStmt(db, { actorType: "admin", actorId: a.id, action: "admin.login", ip: c.get("ip") }),
  ]);
  await createSession(c, "admin", a.id, login.admin_session_hours * 3600, false);
  return c.json({ ok: true });
});

adminAuthRoutes.post("/logout", requireAdmin, async (c) => {
  await destroySession(c, "admin", c.get("admin")!.sessionId);
  return c.json({ ok: true });
});

adminAuthRoutes.get("/me", requireAdmin, (c) => {
  const a = c.get("admin")!;
  return c.json({ admin: { id: a.id, email: a.email, full_name: a.full_name, role_id: a.role_id, permissions: a.permissions } });
});

adminAuthRoutes.post("/change-password", requireAdmin, async (c) => {
  const body = await parseJson(c, z.object({ current_password: z.string(), password }));
  const a = c.get("admin")!;
  const row = await c.env.DB.prepare("SELECT password_hash FROM admin_users WHERE id = ?").bind(a.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(body.current_password, row.password_hash))) throw new HttpError(422, "validation_failed", "Current password is incorrect", { current_password: "Incorrect" });
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?").bind(await hashPassword(body.password), nowIso(), a.id),
    c.env.DB.prepare("UPDATE user_sessions SET revoked_at = ? WHERE subject_type = 'admin' AND subject_id = ? AND id <> ? AND revoked_at IS NULL").bind(nowIso(), a.id, a.sessionId),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "admin.password_change", ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});
