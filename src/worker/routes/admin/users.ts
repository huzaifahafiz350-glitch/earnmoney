import { Hono } from "hono";
import { z } from "zod";
import { adjustmentSchema, reasonSchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { auditStmt } from "../../lib/audit";
import { acct, txnStmts } from "../../lib/ledger";
import { notifyUserStmt } from "../../lib/notify";
import { revokeAllSessions } from "../../lib/session";
import { HttpError, constraintName, newId, nowIso, pageParams, parseJson } from "../../lib/util";
import { can } from "../../middleware/auth";

export const adminUserRoutes = new Hono<AppEnv>();

adminUserRoutes.get("/", can("users.view"), async (c) => {
  const { limit, offset, page } = pageParams(c);
  const q = (c.req.query("q") ?? "").trim();
  const status = c.req.query("status");
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q) {
    where.push("(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR u.user_code = ?)");
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`, q.toUpperCase());
  }
  if (status) { where.push("u.status = ?"); binds.push(status); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows, total] = await Promise.all([
    c.env.DB.prepare(
      `SELECT u.id, u.user_code, u.full_name, u.email, u.phone, u.status, u.created_at, u.last_login_at,
              w.available, w.pending, w.total_earned,
              (SELECT package_name FROM memberships m WHERE m.user_id = u.id AND m.status = 'active' AND m.expires_at > ? ORDER BY m.expires_at DESC LIMIT 1) AS active_package,
              (SELECT COUNT(*) FROM fraud_events f WHERE f.user_id = u.id AND f.status = 'open') AS open_fraud
       FROM users u LEFT JOIN wallets w ON w.user_id = u.id ${w} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
    ).bind(nowIso(), ...binds, limit, offset).all(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM users u ${w}`).bind(...binds).first<{ n: number }>(),
  ]);
  return c.json({ users: rows.results, total: total?.n ?? 0, page, limit });
});

adminUserRoutes.get("/:id", can("users.view"), async (c) => {
  const id = c.req.param("id");
  const db = c.env.DB;
  const user = await db.prepare(
    `SELECT id, user_code, full_name, email, phone, status, language, referral_code, referred_by, email_verified_at, phone_verified_at,
            suspended_reason, failed_logins, locked_until, last_login_at, created_at FROM users WHERE id = ?`,
  ).bind(id).first();
  if (!user) throw new HttpError(404, "not_found");
  const [wallet, memberships, ads, txns, withdrawals, notes, fraud, payments, referrals] = await Promise.all([
    db.prepare("SELECT * FROM wallets WHERE user_id = ?").bind(id).first(),
    db.prepare("SELECT * FROM memberships WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(id).all(),
    db.prepare(
      `SELECT s.id, s.status, s.view_date, s.started_at, s.completed_at, s.heartbeats, s.reject_reason, s.ip, a.title, r.id AS reward_id, r.amount, r.status AS reward_status
       FROM ad_view_sessions s JOIN advertisements a ON a.id = s.ad_id LEFT JOIN ad_completions cp ON cp.session_id = s.id
       LEFT JOIN reward_transactions r ON r.completion_id = cp.id WHERE s.user_id = ? ORDER BY s.started_at DESC LIMIT 100`,
    ).bind(id).all(),
    db.prepare("SELECT id, txn_type, amount, description, created_by, created_at FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100").bind(id).all(),
    db.prepare("SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(id).all(),
    db.prepare("SELECT n.id, n.note, n.created_at, a.full_name AS admin_name FROM user_notes n JOIN admin_users a ON a.id = n.admin_id WHERE n.user_id = ? ORDER BY n.created_at DESC").bind(id).all(),
    db.prepare("SELECT * FROM fraud_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(id).all(),
    db.prepare("SELECT id, provider, amount, status, provider_txn_id, payment_method, created_at FROM payment_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(id).all(),
    db.prepare("SELECT COUNT(*) AS n FROM users WHERE referred_by = ?").bind(id).first<{ n: number }>(),
  ]);
  return c.json({
    user, wallet, memberships: memberships.results, ad_history: ads.results, transactions: txns.results,
    withdrawals: withdrawals.results, notes: notes.results, fraud_events: fraud.results, payments: payments.results, referrals: referrals?.n ?? 0,
  });
});

const statusBody = z.object({ status: z.enum(["active", "suspended"]), reason: z.string().trim().min(5).max(500) });

adminUserRoutes.post("/:id/status", can("users.manage"), async (c) => {
  const body = await parseJson(c, statusBody);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const r = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET status = ?, suspended_reason = ?, updated_at = ? WHERE id = ? AND status <> 'closed'")
      .bind(body.status, body.status === "suspended" ? body.reason : null, nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: body.status === "active" ? "user.activate" : "user.suspend", targetType: "user", targetId: id, reason: body.reason, ip: c.get("ip") }),
  ]);
  if (!r[0].meta.changes) throw new HttpError(404, "not_found");
  if (body.status === "suspended") await revokeAllSessions(c.env.DB, "user", id);
  return c.json({ ok: true });
});

adminUserRoutes.post("/:id/unlock", can("users.manage"), async (c) => {
  const a = c.get("admin")!;
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?").bind(id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "user.unlock", targetType: "user", targetId: id, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

adminUserRoutes.post("/:id/notes", can("users.notes"), async (c) => {
  const body = await parseJson(c, z.object({ note: z.string().trim().min(2).max(2000) }));
  const a = c.get("admin")!;
  await c.env.DB.prepare("INSERT INTO user_notes (id, user_id, admin_id, note) VALUES (?, ?, ?, ?)").bind(newId("nte"), c.req.param("id"), a.id, body.note).run();
  return c.json({ ok: true }, 201);
});

/** Manual balance adjustment: requires wallet.adjust, a reason, and is written to the immutable ledger + audit log. */
adminUserRoutes.post("/:id/adjust", can("wallet.adjust"), async (c) => {
  const body = await parseJson(c, adjustmentSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const key = c.req.header("idempotency-key");
  if (!key) throw new HttpError(400, "idempotency_key_required");
  const credit = body.direction === "credit";
  const txn = txnStmts(c.env.DB, {
    userId: id, type: "admin_adjustment", amount: body.amount, referenceType: "admin", referenceId: a.id,
    description: `Admin adjustment (${body.direction}): ${body.reason}`, idempotencyKey: `adj:${key}`, createdBy: a.id,
    entries: credit
      ? [{ account: acct.adjustmentExpense, debit: body.amount }, { account: acct.userAvailable(id), credit: body.amount }]
      : [{ account: acct.userAvailable(id), debit: body.amount }, { account: acct.adjustmentExpense, credit: body.amount }],
    wallet: { userId: id, available: credit ? body.amount : -body.amount },
  });
  try {
    await c.env.DB.batch([
      ...txn.stmts,
      notifyUserStmt(c.env.DB, id, "Balance adjusted", `Your balance was ${credit ? "credited" : "debited"} ৳${body.amount / 100}. Reason: ${body.reason}`, "info", "/dashboard/wallet"),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "wallet.adjust", targetType: "user", targetId: id, reason: body.reason, metadata: { direction: body.direction, amount: body.amount, txn: txn.id }, ip: c.get("ip") }),
    ]);
  } catch (e) {
    const k = constraintName(e) ?? "";
    if (k.includes("available >= 0")) throw new HttpError(422, "insufficient_balance", "Debit would make the balance negative");
    if (k.includes("idempotency_key")) return c.json({ ok: true, duplicate: true });
    if (k === "guard") throw new HttpError(404, "not_found", "User wallet not found");
    throw e;
  }
  return c.json({ ok: true, txn_id: txn.id }, 201);
});

adminUserRoutes.post("/:id/revoke-sessions", can("users.manage"), async (c) => {
  const body = await parseJson(c, reasonSchema);
  const a = c.get("admin")!;
  await revokeAllSessions(c.env.DB, "user", c.req.param("id"));
  await c.env.DB.batch([auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "user.revoke_sessions", targetType: "user", targetId: c.req.param("id"), reason: body.reason, ip: c.get("ip") })]);
  return c.json({ ok: true });
});
