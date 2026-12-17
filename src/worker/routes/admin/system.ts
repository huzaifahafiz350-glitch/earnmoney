import { Hono } from "hono";
import { z } from "zod";
import { PERMISSIONS, hasPermission } from "../../../shared/permissions";
import {
  PERMISSION_FOR_SETTING, adminCreateSchema, contentPageSchema, faqSchema, notificationSchema, roleSchema, settingSchemas,
  ticketReplySchema, type SettingKey,
} from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { auditStmt } from "../../lib/audit";
import { hashPassword } from "../../lib/crypto";
import { notifyUserStmt } from "../../lib/notify";
import { getSettings } from "../../lib/settings";
import { HttpError, constraintName, jsonParse, newId, nowIso, pageParams, parseJson } from "../../lib/util";
import { can } from "../../middleware/auth";

export const adminSystemRoutes = new Hono<AppEnv>();

// ───────── Notifications ─────────
adminSystemRoutes.get("/notifications", can("notifications.send"), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT n.*, u.user_code FROM notifications n LEFT JOIN users u ON u.id = n.user_id WHERE n.created_by <> 'system' ORDER BY n.created_at DESC LIMIT 100`,
  ).all();
  return c.json({ notifications: results });
});

adminSystemRoutes.post("/notifications", can("notifications.send"), async (c) => {
  const b = await parseJson(c, notificationSchema);
  const a = c.get("admin")!;
  let userId: string | null = null;
  if (b.user_id) {
    const u = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? OR user_code = ?").bind(b.user_id, b.user_id.toUpperCase()).first<{ id: string }>();
    if (!u) throw new HttpError(422, "validation_failed", "User not found", { user_id: "Not found" });
    userId = u.id;
  }
  const id = newId("ntf");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO notifications (id, user_id, title, body, kind, link, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, userId, b.title, b.body, b.kind, b.link ?? null, a.id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "notification.send", targetType: "notification", targetId: id, metadata: { broadcast: !userId }, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true, id }, 201);
});

// ───────── Support ─────────
adminSystemRoutes.get("/support", can("support.manage"), async (c) => {
  const status = c.req.query("status");
  const { results } = await c.env.DB.prepare(
    `SELECT t.*, u.user_code, u.full_name, (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id) AS messages
     FROM support_tickets t JOIN users u ON u.id = t.user_id ${status ? "WHERE t.status = ?" : ""} ORDER BY t.updated_at DESC LIMIT 200`,
  ).bind(...(status ? [status] : [])).all();
  return c.json({ tickets: results });
});

adminSystemRoutes.get("/support/:id", can("support.manage"), async (c) => {
  const t = await c.env.DB.prepare("SELECT t.*, u.user_code, u.full_name, u.email, u.phone FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.id = ?").bind(c.req.param("id")).first();
  if (!t) throw new HttpError(404, "not_found");
  const { results } = await c.env.DB.prepare(
    `SELECT m.*, CASE WHEN m.sender_type = 'admin' THEN (SELECT full_name FROM admin_users WHERE id = m.sender_id) END AS admin_name
     FROM support_messages m WHERE m.ticket_id = ? ORDER BY m.created_at`,
  ).bind(t.id).all();
  return c.json({ ticket: t, messages: results });
});

adminSystemRoutes.post("/support/:id/reply", can("support.manage"), async (c) => {
  const b = await parseJson(c, ticketReplySchema);
  const a = c.get("admin")!;
  const t = await c.env.DB.prepare("SELECT id, user_id, ticket_no FROM support_tickets WHERE id = ?").bind(c.req.param("id")).first<{ id: string; user_id: string; ticket_no: number }>();
  if (!t) throw new HttpError(404, "not_found");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (?, ?, 'admin', ?, ?)").bind(newId("msg"), t.id, a.id, b.message),
    c.env.DB.prepare("UPDATE support_tickets SET status = 'answered', assigned_to = COALESCE(assigned_to, ?), updated_at = ? WHERE id = ?").bind(a.id, nowIso(), t.id),
    notifyUserStmt(c.env.DB, t.user_id, `Reply on ticket #${t.ticket_no}`, b.message.slice(0, 200), "info", `/dashboard/support/${t.id}`),
  ]);
  return c.json({ ok: true });
});

adminSystemRoutes.post("/support/:id/status", can("support.manage"), async (c) => {
  const b = await parseJson(c, z.object({ status: z.enum(["open", "awaiting_customer", "answered", "closed"]), priority: z.enum(["low", "normal", "high"]).optional() }));
  await c.env.DB.prepare("UPDATE support_tickets SET status = ?, priority = COALESCE(?, priority), updated_at = ? WHERE id = ?").bind(b.status, b.priority ?? null, nowIso(), c.req.param("id")).run();
  return c.json({ ok: true });
});

adminSystemRoutes.get("/contact-messages", can("support.manage"), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 200").all();
  return c.json({ messages: results });
});

adminSystemRoutes.post("/contact-messages/:id/status", can("support.manage"), async (c) => {
  const b = await parseJson(c, z.object({ status: z.enum(["new", "read", "archived"]) }));
  await c.env.DB.prepare("UPDATE contact_messages SET status = ? WHERE id = ?").bind(b.status, c.req.param("id")).run();
  return c.json({ ok: true });
});

// ───────── Website content ─────────
adminSystemRoutes.get("/pages", can("content.manage"), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM content_pages ORDER BY slug").all();
  return c.json({ pages: results });
});

adminSystemRoutes.put("/pages/:slug", can("content.manage"), async (c) => {
  const b = await parseJson(c, contentPageSchema);
  const a = c.get("admin")!;
  const slug = c.req.param("slug");
  const r = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE content_pages SET title_en = ?, title_bn = ?, body_en = ?, body_bn = ?, updated_by = ?, updated_at = ? WHERE slug = ?")
      .bind(b.title_en, b.title_bn, b.body_en, b.body_bn, a.id, nowIso(), slug),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "content.page_update", targetType: "page", targetId: slug, ip: c.get("ip") }),
  ]);
  if (!r[0].meta.changes) throw new HttpError(404, "not_found");
  return c.json({ ok: true });
});

adminSystemRoutes.get("/faqs", can("content.manage"), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM faqs ORDER BY display_order").all();
  return c.json({ faqs: results });
});
adminSystemRoutes.post("/faqs", can("content.manage"), async (c) => {
  const b = await parseJson(c, faqSchema);
  const id = newId("faq");
  await c.env.DB.prepare("INSERT INTO faqs (id, question_en, question_bn, answer_en, answer_bn, display_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, b.question_en, b.question_bn, b.answer_en, b.answer_bn, b.display_order, b.is_active ? 1 : 0).run();
  return c.json({ ok: true, id }, 201);
});
adminSystemRoutes.put("/faqs/:id", can("content.manage"), async (c) => {
  const b = await parseJson(c, faqSchema);
  await c.env.DB.prepare("UPDATE faqs SET question_en = ?, question_bn = ?, answer_en = ?, answer_bn = ?, display_order = ?, is_active = ?, updated_at = ? WHERE id = ?")
    .bind(b.question_en, b.question_bn, b.answer_en, b.answer_bn, b.display_order, b.is_active ? 1 : 0, nowIso(), c.req.param("id")).run();
  return c.json({ ok: true });
});
adminSystemRoutes.delete("/faqs/:id", can("content.manage"), async (c) => {
  await c.env.DB.prepare("DELETE FROM faqs WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ───────── Settings ─────────
adminSystemRoutes.get("/settings", can("dashboard.view"), async (c) => {
  return c.json({ settings: await getSettings(c.env.DB, false) });
});

adminSystemRoutes.put("/settings/:key", async (c) => {
  const key = c.req.param("key") as SettingKey;
  if (!(key in settingSchemas)) throw new HttpError(404, "unknown_setting");
  const a = c.get("admin")!;
  if (!hasPermission(a.permissions, PERMISSION_FOR_SETTING[key])) throw new HttpError(403, "forbidden", `Missing permission: ${PERMISSION_FOR_SETTING[key]}`);
  const value = await parseJson(c, settingSchemas[key] as z.ZodType<unknown>);
  const old = await c.env.DB.prepare("SELECT value FROM website_settings WHERE key = ?").bind(key).first<{ value: string }>();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO website_settings (key, value, is_public, updated_by, updated_at) VALUES (?, ?, 0, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(key, JSON.stringify(value), a.id, nowIso()),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "settings.update", targetType: "setting", targetId: key, metadata: { before: jsonParse(old?.value, {}), after: value }, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true, value });
});

// ───────── Payment gateway settings (non-secret config only) ─────────
adminSystemRoutes.get("/gateways", can("gateway.manage"), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM payment_gateway_settings").all<{ provider: string; config: string }>();
  return c.json({
    gateways: results.map((g) => ({ ...g, config: jsonParse(g.config, {}) })),
    secrets: { UDDOKTAPAY_API_KEY: !!c.env.UDDOKTAPAY_API_KEY, TURNSTILE_SECRET_KEY: !!c.env.TURNSTILE_SECRET_KEY, EMAIL_API_KEY: !!c.env.EMAIL_API_KEY, SMS_API_KEY: !!c.env.SMS_API_KEY, AD_NETWORK_CALLBACK_SECRET: !!c.env.AD_NETWORK_CALLBACK_SECRET },
  });
});

const gatewayBody = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("uddoktapay"), enabled: z.boolean(), mode: z.enum(["sandbox", "live"]), config: z.object({ base_url: z.string().url().refine((u) => u.startsWith("https://"), "Must be https") }) }),
  z.object({
    provider: z.literal("manual"), enabled: z.boolean(), mode: z.enum(["sandbox", "live"]),
    config: z.object({
      instructions_en: z.string().max(1000), instructions_bn: z.string().max(1000),
      accounts: z.array(z.object({ method: z.enum(["bkash", "nagad", "rocket"]), number: z.string().max(20), type: z.string().max(30) })).max(6),
    }),
  }),
]);

adminSystemRoutes.put("/gateways", can("gateway.manage"), async (c) => {
  const b = await parseJson(c, gatewayBody);
  // Reject anything that looks like a secret being pasted into stored config.
  if (/api[_-]?key|secret|password|token/i.test(JSON.stringify(b.config))) throw new HttpError(422, "secret_in_config", "Secrets must be set as Cloudflare secrets, not here");
  const a = c.get("admin")!;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE payment_gateway_settings SET enabled = ?, mode = ?, config = ?, updated_by = ?, updated_at = ? WHERE provider = ?")
      .bind(b.enabled ? 1 : 0, b.mode, JSON.stringify(b.config), a.id, nowIso(), b.provider),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "gateway.update", targetType: "gateway", targetId: b.provider, metadata: { enabled: b.enabled, mode: b.mode }, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

// ───────── Admin roles & admin users ─────────
adminSystemRoutes.get("/roles", can("admins.manage"), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT r.*, (SELECT COUNT(*) FROM admin_users a WHERE a.role_id = r.id) AS members FROM admin_roles r ORDER BY is_system DESC, name").all<{ permissions: string }>();
  return c.json({ roles: results.map((r) => ({ ...r, permissions: jsonParse(r.permissions, []) })), all_permissions: PERMISSIONS });
});

function cleanPerms(p: string[]) {
  const bad = p.filter((x) => !(PERMISSIONS as readonly string[]).includes(x));
  if (bad.length) throw new HttpError(422, "validation_failed", `Unknown permissions: ${bad.join(", ")}`);
  return [...new Set(p)];
}

adminSystemRoutes.post("/roles", can("admins.manage"), async (c) => {
  const b = await parseJson(c, roleSchema);
  const a = c.get("admin")!;
  const id = newId("role");
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO admin_roles (id, name, description, permissions) VALUES (?, ?, ?, ?)").bind(id, b.name, b.description, JSON.stringify(cleanPerms(b.permissions))),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "role.create", targetType: "role", targetId: id, metadata: b, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (constraintName(e)?.startsWith("unique")) throw new HttpError(409, "duplicate", "A role with this name exists");
    throw e;
  }
  return c.json({ ok: true, id }, 201);
});

adminSystemRoutes.put("/roles/:id", can("admins.manage"), async (c) => {
  const b = await parseJson(c, roleSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  if (id === "super_admin") throw new HttpError(403, "forbidden", "The Super Admin role cannot be changed");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE admin_roles SET name = ?, description = ?, permissions = ?, updated_at = ? WHERE id = ?").bind(b.name, b.description, JSON.stringify(cleanPerms(b.permissions)), nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "role.update", targetType: "role", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

adminSystemRoutes.get("/admins", can("admins.manage"), async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT a.id, a.email, a.full_name, a.role_id, r.name AS role_name, a.status, a.last_login_at, a.created_at FROM admin_users a JOIN admin_roles r ON r.id = a.role_id ORDER BY a.created_at",
  ).all();
  return c.json({ admins: results });
});

adminSystemRoutes.post("/admins", can("admins.manage"), async (c) => {
  const b = await parseJson(c, adminCreateSchema);
  const a = c.get("admin")!;
  if (b.role_id === "super_admin" && a.role_id !== "super_admin") throw new HttpError(403, "forbidden", "Only a Super Admin can create Super Admins");
  const id = newId("adm");
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO admin_users (id, email, full_name, password_hash, role_id) VALUES (?, ?, ?, ?, ?)").bind(id, b.email, b.full_name, await hashPassword(b.password), b.role_id),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "admin.create", targetType: "admin", targetId: id, metadata: { email: b.email, role: b.role_id }, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (constraintName(e)?.startsWith("unique")) throw new HttpError(409, "duplicate", "An admin with this email exists", { email: "Already exists" });
    if (String(e).includes("FOREIGN KEY")) throw new HttpError(422, "validation_failed", "Unknown role", { role_id: "Unknown role" });
    throw e;
  }
  return c.json({ ok: true, id }, 201);
});

adminSystemRoutes.put("/admins/:id", can("admins.manage"), async (c) => {
  const b = await parseJson(c, z.object({ role_id: z.string(), status: z.enum(["active", "disabled"]) }));
  const a = c.get("admin")!;
  const id = c.req.param("id");
  if (id === a.id) throw new HttpError(400, "self_edit", "You can't change your own role or status");
  if (b.role_id === "super_admin" && a.role_id !== "super_admin") throw new HttpError(403, "forbidden");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE admin_users SET role_id = ?, status = ?, updated_at = ? WHERE id = ?").bind(b.role_id, b.status, nowIso(), id),
    ...(b.status === "disabled" ? [c.env.DB.prepare("UPDATE user_sessions SET revoked_at = ? WHERE subject_type = 'admin' AND subject_id = ? AND revoked_at IS NULL").bind(nowIso(), id)] : []),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "admin.update", targetType: "admin", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

// ───────── Audit logs & fraud ─────────
adminSystemRoutes.get("/audit-logs", can("audit.view"), async (c) => {
  const { limit, offset, page } = pageParams(c, 200);
  const action = c.req.query("action");
  const target = c.req.query("target_id");
  const where: string[] = []; const binds: unknown[] = [];
  if (action) { where.push("l.action LIKE ?"); binds.push(`${action}%`); }
  if (target) { where.push("l.target_id = ?"); binds.push(target); }
  const { results } = await c.env.DB.prepare(
    `SELECT l.*, a.full_name AS admin_name FROM audit_logs l LEFT JOIN admin_users a ON l.actor_type = 'admin' AND a.id = l.actor_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
  ).bind(...binds, limit, offset).all();
  return c.json({ logs: results, page, limit });
});

adminSystemRoutes.get("/fraud", can("fraud.review"), async (c) => {
  const status = c.req.query("status") ?? "open";
  const { results } = await c.env.DB.prepare(
    `SELECT f.*, u.user_code, u.full_name FROM fraud_events f LEFT JOIN users u ON u.id = f.user_id ${status === "all" ? "" : "WHERE f.status = ?"} ORDER BY f.created_at DESC LIMIT 200`,
  ).bind(...(status === "all" ? [] : [status])).all();
  return c.json({ events: results });
});

adminSystemRoutes.post("/fraud/:id/review", can("fraud.review"), async (c) => {
  const b = await parseJson(c, z.object({ status: z.enum(["reviewed", "dismissed"]), note: z.string().trim().min(3).max(500) }));
  const a = c.get("admin")!;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE fraud_events SET status = ?, reviewed_by = ?, review_note = ?, updated_at = ? WHERE id = ?").bind(b.status, a.id, b.note, nowIso(), c.req.param("id")),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "fraud.review", targetType: "fraud_event", targetId: c.req.param("id"), reason: b.note, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

adminSystemRoutes.get("/referrals", can("referrals.manage"), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT r.user_code, r.full_name, COUNT(u.id) AS referred, MAX(u.created_at) AS last_referral
     FROM users u JOIN users r ON r.id = u.referred_by GROUP BY r.id ORDER BY referred DESC LIMIT 100`,
  ).all();
  return c.json({ referrers: results });
});
