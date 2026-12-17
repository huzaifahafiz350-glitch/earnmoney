import { Hono } from "hono";
import { z } from "zod";
import { expenseSchema, reasonSchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { auditStmt } from "../../lib/audit";
import { acct, txnStmts } from "../../lib/ledger";
import { completePayment } from "../../lib/membership";
import { notifyUserStmt } from "../../lib/notify";
import { approveAndCredit, rejectReward } from "../../lib/rewards";
import { HttpError, constraintName, guardStmt, newId, nowIso, pageParams, parseJson } from "../../lib/util";
import { markWithdrawalPaid, rejectWithdrawal, setWithdrawalStatus } from "../../lib/withdrawals";
import { can } from "../../middleware/auth";
import { settleInvoice } from "../payments";

export const adminFinanceRoutes = new Hono<AppEnv>();

// ───────── Rewards ─────────
adminFinanceRoutes.get("/rewards", can("rewards.review"), async (c) => {
  const { limit, offset, page } = pageParams(c);
  const status = c.req.query("status") ?? "pending";
  const [rows, summary] = await Promise.all([
    c.env.DB.prepare(
      `SELECT r.id, r.amount, r.status, r.review_note, r.created_at, r.reviewed_at, u.user_code, u.full_name, u.id AS user_id, a.title AS ad_title,
              cp.verification_method, s.heartbeats, s.required_seconds, s.ip
       FROM reward_transactions r JOIN users u ON u.id = r.user_id JOIN advertisements a ON a.id = r.ad_id
       JOIN ad_completions cp ON cp.id = r.completion_id JOIN ad_view_sessions s ON s.id = cp.session_id
       ${status === "all" ? "" : "WHERE r.status = ?"} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
    ).bind(...(status === "all" ? [] : [status]), limit, offset).all(),
    c.env.DB.prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM reward_transactions GROUP BY status").all(),
  ]);
  return c.json({ rewards: rows.results, summary: summary.results, page, limit });
});

adminFinanceRoutes.post("/rewards/:id/approve", can("rewards.review"), async (c) => {
  await approveAndCredit(c.env.DB, c.req.param("id"), c.get("admin")!.id, null, c.get("ip"));
  return c.json({ ok: true });
});

adminFinanceRoutes.post("/rewards/:id/reject", can("rewards.review"), async (c) => {
  const { reason } = await parseJson(c, reasonSchema);
  await rejectReward(c.env.DB, c.req.param("id"), c.get("admin")!.id, reason, c.get("ip"));
  return c.json({ ok: true });
});

adminFinanceRoutes.post("/rewards/bulk-approve", can("rewards.review"), async (c) => {
  const { ids } = await parseJson(c, z.object({ ids: z.array(z.string()).min(1).max(100) }));
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const id of ids) {
    try { await approveAndCredit(c.env.DB, id, c.get("admin")!.id, null, c.get("ip")); results.push({ id, ok: true }); }
    catch (e) { results.push({ id, ok: false, error: e instanceof HttpError ? e.code : "error" }); }
  }
  return c.json({ results });
});

// ───────── Withdrawals ─────────
adminFinanceRoutes.get("/withdrawals", can("withdrawals.view"), async (c) => {
  const { limit, offset, page } = pageParams(c);
  const status = c.req.query("status");
  const [rows, summary] = await Promise.all([
    c.env.DB.prepare(
      `SELECT w.*, u.user_code, u.full_name, u.phone AS user_phone, ap.full_name AS approved_by_name, pd.full_name AS paid_by_name
       FROM withdrawal_requests w JOIN users u ON u.id = w.user_id LEFT JOIN admin_users ap ON ap.id = w.approved_by LEFT JOIN admin_users pd ON pd.id = w.paid_by
       ${status ? "WHERE w.status = ?" : ""} ORDER BY w.created_at DESC LIMIT ? OFFSET ?`,
    ).bind(...(status ? [status] : []), limit, offset).all(),
    c.env.DB.prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM withdrawal_requests GROUP BY status").all(),
  ]);
  return c.json({ withdrawals: rows.results, summary: summary.results, page, limit });
});

const noteBody = z.object({ note: z.string().trim().max(500).optional() });

adminFinanceRoutes.post("/withdrawals/:id/approve", can("withdrawals.process"), async (c) => {
  const b = await parseJson(c, noteBody);
  await setWithdrawalStatus(c.env.DB, c.req.param("id"), c.get("admin")!.id, "approved", b.note || null, c.get("ip"));
  return c.json({ ok: true });
});
adminFinanceRoutes.post("/withdrawals/:id/processing", can("withdrawals.process"), async (c) => {
  const b = await parseJson(c, noteBody);
  await setWithdrawalStatus(c.env.DB, c.req.param("id"), c.get("admin")!.id, "processing", b.note || null, c.get("ip"));
  return c.json({ ok: true });
});
adminFinanceRoutes.post("/withdrawals/:id/paid", can("withdrawals.pay"), async (c) => {
  const b = await parseJson(c, z.object({
    payout_reference: z.string().trim().regex(/^[A-Za-z0-9-]{6,40}$/, "Enter the transfer transaction ID"),
    note: z.string().trim().max(500).optional(),
    confirm: z.literal(true, { message: "Confirm the money was actually sent" }),
  }));
  await markWithdrawalPaid(c.env.DB, c.req.param("id"), c.get("admin")!.id, b.payout_reference.toUpperCase(), b.note || null, c.get("ip"));
  return c.json({ ok: true });
});
adminFinanceRoutes.post("/withdrawals/:id/reject", can("withdrawals.process"), async (c) => {
  const { reason } = await parseJson(c, reasonSchema);
  await rejectWithdrawal(c.env.DB, c.req.param("id"), c.get("admin")!.id, reason, c.get("ip"));
  return c.json({ ok: true });
});
adminFinanceRoutes.post("/withdrawals/:id/note", can("withdrawals.process"), async (c) => {
  const b = await parseJson(c, z.object({ note: z.string().trim().min(1).max(500) }));
  const a = c.get("admin")!;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE withdrawal_requests SET admin_note = ?, updated_at = ? WHERE id = ?").bind(b.note, nowIso(), c.req.param("id")),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "withdrawal.note", targetType: "withdrawal", targetId: c.req.param("id"), reason: b.note, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

// ───────── Payments ─────────
adminFinanceRoutes.get("/payments", can("payments.view"), async (c) => {
  const { limit, offset, page } = pageParams(c);
  const status = c.req.query("status");
  const provider = c.req.query("provider");
  const where: string[] = []; const binds: unknown[] = [];
  if (status) { where.push("p.status = ?"); binds.push(status); }
  if (provider) { where.push("p.provider = ?"); binds.push(provider); }
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.provider, p.amount, p.status, p.provider_ref, p.provider_txn_id, p.payment_method, p.sender_number, p.verified_by, p.verified_at,
            p.refund_status, p.refund_reason, p.admin_note, p.created_at, u.user_code, u.full_name, m.package_name
     FROM payment_transactions p JOIN users u ON u.id = p.user_id LEFT JOIN memberships m ON m.id = p.membership_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
  ).bind(...binds, limit, offset).all();
  return c.json({ payments: results, page, limit });
});

/** Manual verification: the admin confirms the money arrived in the merchant account (checked against the bKash/Nagad statement). */
adminFinanceRoutes.post("/payments/:id/verify", can("payments.verify"), async (c) => {
  await parseJson(c, z.object({ confirm: z.literal(true, { message: "Confirm you checked the merchant statement" }) }));
  const p = await c.env.DB.prepare("SELECT provider FROM payment_transactions WHERE id = ?").bind(c.req.param("id")).first<{ provider: string }>();
  if (!p) throw new HttpError(404, "not_found");
  if (p.provider !== "manual") throw new HttpError(400, "not_manual", "Gateway payments are verified automatically; use re-check instead");
  const r = await completePayment(c.env.DB, c.req.param("id"), c.get("admin")!.id, {}, c.get("ip"));
  return c.json({ ok: true, ...r });
});

adminFinanceRoutes.post("/payments/:id/recheck", can("payments.verify"), async (c) => {
  const p = await c.env.DB.prepare("SELECT provider, provider_ref FROM payment_transactions WHERE id = ?").bind(c.req.param("id")).first<{ provider: string; provider_ref: string | null }>();
  if (!p || p.provider !== "uddoktapay" || !p.provider_ref) throw new HttpError(400, "cannot_recheck", "No gateway invoice to re-check");
  return c.json(await settleInvoice(c.env, p.provider_ref, c.get("ip")));
});

adminFinanceRoutes.post("/payments/:id/reject", can("payments.verify"), async (c) => {
  const { reason } = await parseJson(c, reasonSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const p = await c.env.DB.prepare("SELECT user_id, membership_id FROM payment_transactions WHERE id = ?").bind(id).first<{ user_id: string; membership_id: string }>();
  if (!p) throw new HttpError(404, "not_found");
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE payment_transactions SET status = 'failed', admin_note = ?, updated_at = ? WHERE id = ? AND status IN ('initiated','pending')").bind(reason, nowIso(), id),
      guardStmt(c.env.DB),
      c.env.DB.prepare("UPDATE memberships SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending_payment'").bind(nowIso(), p.membership_id),
      notifyUserStmt(c.env.DB, p.user_id, "Payment not verified", `We could not verify your payment: ${reason}`, "warning", "/dashboard/membership"),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "payment.reject", targetType: "payment", targetId: id, reason, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (constraintName(e) === "guard") throw new HttpError(409, "payment_not_pending", "Only pending payments can be rejected");
    throw e;
  }
  return c.json({ ok: true });
});

/** Records a refund that was actually sent back to the customer. Revenue is reversed in the ledger; the membership ends. */
adminFinanceRoutes.post("/payments/:id/refund", can("payments.refund"), async (c) => {
  const b = await parseJson(c, z.object({ reason: z.string().trim().min(5).max(500), refund_reference: z.string().trim().min(4).max(60), confirm: z.literal(true) }));
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const p = await c.env.DB.prepare("SELECT * FROM payment_transactions WHERE id = ?").bind(id).first<{ id: string; user_id: string; amount: number; status: string; membership_id: string }>();
  if (!p) throw new HttpError(404, "not_found");
  if (p.status !== "completed") throw new HttpError(409, "not_refundable", "Only completed payments can be refunded");
  const txn = txnStmts(c.env.DB, {
    userId: p.user_id, type: "membership_refund", amount: p.amount, referenceType: "payment", referenceId: p.id,
    description: `Membership refund (${b.refund_reference})`, idempotencyKey: `refund:${p.id}`, createdBy: a.id,
    entries: [{ account: acct.membershipRevenue, debit: p.amount }, { account: acct.cash, credit: p.amount }],
  });
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE payment_transactions SET status = 'refunded', refund_status = 'refunded', refund_reason = ?, admin_note = ?, updated_at = ? WHERE id = ? AND status = 'completed'")
        .bind(b.reason, `Refund ref: ${b.refund_reference}`, nowIso(), id),
      guardStmt(c.env.DB),
      c.env.DB.prepare("UPDATE memberships SET status = 'refunded', updated_at = ? WHERE id = ?").bind(nowIso(), p.membership_id),
      ...txn.stmts,
      notifyUserStmt(c.env.DB, p.user_id, "Refund processed", `Your payment of ৳${p.amount / 100} was refunded. Reference: ${b.refund_reference}`, "info", "/dashboard/membership"),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "payment.refund", targetType: "payment", targetId: id, reason: b.reason, metadata: { amount: p.amount, ref: b.refund_reference }, ip: c.get("ip") }),
    ]);
  } catch (e) {
    const k = constraintName(e);
    if (k === "guard" || k?.startsWith("unique")) throw new HttpError(409, "already_refunded", "Already refunded");
    throw e;
  }
  return c.json({ ok: true });
});

// ───────── Transactions & ledger ─────────
adminFinanceRoutes.get("/transactions", can("transactions.view"), async (c) => {
  const { limit, offset, page } = pageParams(c);
  const type = c.req.query("type");
  const q = c.req.query("q");
  const where: string[] = []; const binds: unknown[] = [];
  if (type) { where.push("t.txn_type = ?"); binds.push(type); }
  if (q) { where.push("(t.id = ? OR t.reference_id = ? OR u.user_code = ?)"); binds.push(q, q, q.toUpperCase()); }
  const { results } = await c.env.DB.prepare(
    `SELECT t.*, u.user_code, u.full_name FROM wallet_transactions t LEFT JOIN users u ON u.id = t.user_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`,
  ).bind(...binds, limit, offset).all();
  return c.json({ transactions: results, page, limit });
});

adminFinanceRoutes.get("/transactions/:id", can("transactions.view"), async (c) => {
  const t = await c.env.DB.prepare("SELECT * FROM wallet_transactions WHERE id = ?").bind(c.req.param("id")).first();
  if (!t) throw new HttpError(404, "not_found");
  const { results } = await c.env.DB.prepare("SELECT e.*, a.name AS account_name, a.account_type FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id WHERE e.txn_id = ?").bind(t.id).all();
  return c.json({ transaction: t, entries: results });
});

/** Trial balance + reconciliation of cached wallets against the ledger. Both checks should always be zero. */
adminFinanceRoutes.get("/ledger/health", can("transactions.view"), async (c) => {
  const db = c.env.DB;
  const [totals, unbalanced, mismatched, system] = await Promise.all([
    db.prepare("SELECT COALESCE(SUM(debit),0) AS dr, COALESCE(SUM(credit),0) AS cr FROM ledger_entries").first<{ dr: number; cr: number }>(),
    db.prepare("SELECT txn_id FROM ledger_entries GROUP BY txn_id HAVING SUM(debit) <> SUM(credit) LIMIT 20").all(),
    db.prepare(
      `SELECT * FROM (
         SELECT w.user_id, w.available, w.pending, w.reserved,
           (SELECT COALESCE(SUM(credit - debit),0) FROM ledger_entries WHERE account_id = 'user:' || w.user_id || ':available') AS l_available,
           (SELECT COALESCE(SUM(credit - debit),0) FROM ledger_entries WHERE account_id = 'user:' || w.user_id || ':pending') AS l_pending,
           (SELECT COALESCE(SUM(credit - debit),0) FROM ledger_entries WHERE account_id = 'user:' || w.user_id || ':reserved') AS l_reserved
         FROM wallets w) x
       WHERE available <> l_available OR pending <> l_pending OR reserved <> l_reserved LIMIT 20`,
    ).all(),
    db.prepare(
      `SELECT a.id, a.name, a.account_type, COALESCE(SUM(e.debit),0) AS dr, COALESCE(SUM(e.credit),0) AS cr
       FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id WHERE a.id LIKE 'sys:%' GROUP BY a.id`,
    ).all(),
  ]);
  return c.json({
    balanced: totals?.dr === totals?.cr && unbalanced.results.length === 0,
    total_debits: totals?.dr ?? 0, total_credits: totals?.cr ?? 0,
    unbalanced_transactions: unbalanced.results, wallet_mismatches: mismatched.results, system_accounts: system.results,
  });
});

// ───────── Business expenses (for real profit/loss) ─────────
adminFinanceRoutes.get("/expenses", can("expenses.manage"), async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT e.*, a.full_name AS created_by_name FROM business_expenses e JOIN admin_users a ON a.id = e.created_by ORDER BY e.incurred_on DESC LIMIT 200",
  ).all();
  return c.json({ expenses: results });
});

adminFinanceRoutes.post("/expenses", can("expenses.manage"), async (c) => {
  const b = await parseJson(c, expenseSchema);
  const a = c.get("admin")!;
  const id = newId("exp");
  const txn = txnStmts(c.env.DB, {
    userId: null, type: "business_expense", amount: b.amount, referenceType: "expense", referenceId: id,
    description: `${b.category}: ${b.description}`, idempotencyKey: `expense:${id}`, createdBy: a.id,
    entries: [{ account: acct.businessExpense, debit: b.amount }, { account: acct.cash, credit: b.amount }],
  });
  await c.env.DB.batch([
    ...txn.stmts,
    c.env.DB.prepare("INSERT INTO business_expenses (id, category, amount, incurred_on, description, txn_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, b.category, b.amount, b.incurred_on, b.description, txn.id, a.id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "expense.create", targetType: "expense", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true, id }, 201);
});
