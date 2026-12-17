import { auditStmt } from "./audit";
import { acct, txnStmts } from "./ledger";
import { notifyUserStmt } from "./notify";
import { HttpError, addSeconds, constraintName, guardStmt, nowIso } from "./util";

export type CurrentMembership = {
  id: string; package_id: string; package_name: string; daily_ad_limit: number; reward_eligible: number;
  starts_at: string; expires_at: string;
};

/** The membership in force right now (highest daily limit if several overlap). */
export async function currentMembership(db: D1Database, userId: string): Promise<CurrentMembership | null> {
  const now = nowIso();
  return db
    .prepare(
      `SELECT id, package_id, package_name, daily_ad_limit, reward_eligible, starts_at, expires_at FROM memberships
       WHERE user_id = ? AND status = 'active' AND starts_at <= ? AND expires_at > ?
       ORDER BY daily_ad_limit DESC, expires_at DESC LIMIT 1`,
    )
    .bind(userId, now, now)
    .first<CurrentMembership>();
}

/**
 * Marks a payment completed and activates its membership. Idempotent: the conditional update + guard means a
 * payment can only complete once, so duplicate webhooks/verifications are harmless.
 * Membership fees are booked as MEMBERSHIP revenue (never ad revenue) and never enter any reward budget.
 */
export async function completePayment(
  db: D1Database,
  paymentId: string,
  verifiedBy: string,
  details: { providerTxnId?: string | null; paymentMethod?: string | null; senderNumber?: string | null; raw?: unknown },
  ip?: string,
): Promise<{ activated: boolean }> {
  const p = await db
    .prepare(
      `SELECT p.*, m.duration_days FROM payment_transactions p JOIN memberships m ON m.id = p.membership_id WHERE p.id = ?`,
    )
    .bind(paymentId)
    .first<{ id: string; user_id: string; membership_id: string; amount: number; status: string; duration_days: number }>();
  if (!p) throw new HttpError(404, "payment_not_found");
  if (p.status === "completed") return { activated: false };
  if (!["initiated", "pending"].includes(p.status)) throw new HttpError(409, "payment_not_pending", `Payment is ${p.status}`);

  // Queue after any membership still running so paid time is never lost.
  const last = await db
    .prepare("SELECT MAX(expires_at) AS e FROM memberships WHERE user_id = ? AND status = 'active' AND expires_at > ?")
    .bind(p.user_id, nowIso())
    .first<{ e: string | null }>();
  const start = last?.e ? new Date(last.e) : new Date();
  const expires = addSeconds(start, p.duration_days * 86400);

  const txn = txnStmts(db, {
    userId: p.user_id,
    type: "membership_payment",
    amount: p.amount,
    referenceType: "payment",
    referenceId: p.id,
    description: "Membership fee",
    idempotencyKey: `payment:${p.id}`,
    createdBy: verifiedBy,
    entries: [
      { account: acct.cash, debit: p.amount },
      { account: acct.membershipRevenue, credit: p.amount },
    ],
  });

  try {
    await db.batch([
      db.prepare(
        `UPDATE payment_transactions SET status = 'completed', verified_by = ?, verified_at = ?, provider_txn_id = COALESCE(?, provider_txn_id),
           payment_method = COALESCE(?, payment_method), sender_number = COALESCE(?, sender_number), raw_verification = ?, updated_at = ?
         WHERE id = ? AND status IN ('initiated','pending')`,
      ).bind(verifiedBy, nowIso(), details.providerTxnId ?? null, details.paymentMethod ?? null, details.senderNumber ?? null,
        details.raw ? JSON.stringify(details.raw).slice(0, 4000) : null, nowIso(), p.id),
      guardStmt(db),
      db.prepare(
        `UPDATE memberships SET status = 'active', starts_at = ?, expires_at = ?, updated_at = ? WHERE id = ? AND status = 'pending_payment'`,
      ).bind(start.toISOString(), expires.toISOString(), nowIso(), p.membership_id),
      guardStmt(db),
      ...txn.stmts,
      notifyUserStmt(db, p.user_id, "Membership activated", `Your membership is active until ${expires.toISOString().slice(0, 10)}.`, "success", "/dashboard/membership"),
      auditStmt(db, {
        actorType: verifiedBy === "gateway" ? "gateway" : "admin", actorId: verifiedBy === "gateway" ? null : verifiedBy,
        action: "payment.completed", targetType: "payment", targetId: p.id, metadata: { amount: p.amount }, ip,
      }),
    ]);
  } catch (e) {
    const k = constraintName(e);
    if (k === "guard" || k?.startsWith("unique")) return { activated: false }; // processed concurrently
    throw e;
  }
  return { activated: true };
}
