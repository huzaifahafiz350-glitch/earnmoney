import { auditStmt } from "./audit";
import { acct, txnStmts } from "./ledger";
import { notifyUserStmt } from "./notify";
import { getSetting } from "./settings";
import { currentMembership } from "./membership";
import { HttpError, constraintName, dhakaDate, guardStmt, newId, nowIso } from "./util";

type Wd = {
  id: string; user_id: string; amount: number; status: string; method: string; approved_by: string | null; payout_reference: string | null;
};

/** Creates a withdrawal request and reserves the funds in the same atomic batch. */
export async function requestWithdrawal(
  db: D1Database,
  userId: string,
  input: { method: "bkash" | "nagad" | "rocket"; account_name: string; account_number: string; amount: number },
  idempotencyKey: string,
  ip: string,
) {
  const s = await getSetting(db, "withdrawal");
  if (!s.enabled) throw new HttpError(403, "withdrawals_disabled", "Withdrawals are temporarily unavailable");
  if (!s.methods.includes(input.method)) throw new HttpError(422, "method_unavailable", "This payout method is not available");
  if (input.amount < s.min_amount || input.amount > s.max_amount) {
    throw new HttpError(422, "amount_out_of_range", `Amount must be between ৳${s.min_amount / 100} and ৳${s.max_amount / 100}`, { amount: "Out of range" });
  }
  const existing = await db.prepare("SELECT id, status, amount FROM withdrawal_requests WHERE idempotency_key = ?").bind(`${userId}:${idempotencyKey}`).first();
  if (existing) return { duplicate: true, withdrawal: existing };

  if (s.require_active_membership && !(await currentMembership(db, userId))) {
    throw new HttpError(403, "no_active_membership", "An active membership is required to withdraw");
  }
  const counts = await db.prepare(
    `SELECT SUM(CASE WHEN status IN ('pending','approved','processing') THEN 1 ELSE 0 END) AS open,
            SUM(CASE WHEN substr(datetime(created_at, '+6 hours'), 1, 10) = ? THEN 1 ELSE 0 END) AS today
     FROM withdrawal_requests WHERE user_id = ?`,
  ).bind(dhakaDate(), userId).first<{ open: number | null; today: number | null }>();
  if ((counts?.open ?? 0) >= s.max_open_requests) throw new HttpError(409, "open_request_exists", "You already have a withdrawal in progress");
  if ((counts?.today ?? 0) >= s.daily_request_limit) throw new HttpError(409, "daily_request_limit", "You've reached today's withdrawal request limit");

  const id = newId("wd");
  const txn = txnStmts(db, {
    userId, type: "withdrawal_reserve", amount: input.amount, referenceType: "withdrawal", referenceId: id,
    description: `Withdrawal reserved (${input.method})`, idempotencyKey: `wd_reserve:${id}`, createdBy: userId,
    entries: [{ account: acct.userAvailable(userId), debit: input.amount }, { account: acct.userReserved(userId), credit: input.amount }],
    wallet: { userId, available: -input.amount, reserved: input.amount },
  });
  try {
    await db.batch([
      ...txn.stmts, // CHECK(available >= 0) on wallets aborts the batch if funds are insufficient
      db.prepare(
        `INSERT INTO withdrawal_requests (id, user_id, method, account_name, account_number, amount, idempotency_key, reserve_txn_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, userId, input.method, input.account_name, input.account_number, input.amount, `${userId}:${idempotencyKey}`, txn.id),
      auditStmt(db, { actorType: "user", actorId: userId, action: "withdrawal.request", targetType: "withdrawal", targetId: id, metadata: { amount: input.amount, method: input.method }, ip }),
    ]);
  } catch (e) {
    const k = constraintName(e) ?? "";
    if (k.includes("available >= 0")) throw new HttpError(422, "insufficient_balance", "Insufficient available balance", { amount: "Insufficient balance" });
    if (k.includes("idempotency_key")) {
      const w = await db.prepare("SELECT id, status, amount FROM withdrawal_requests WHERE idempotency_key = ?").bind(`${userId}:${idempotencyKey}`).first();
      return { duplicate: true, withdrawal: w };
    }
    throw e;
  }
  return { duplicate: false, withdrawal: { id, status: "pending", amount: input.amount } };
}

async function load(db: D1Database, id: string) {
  const w = await db.prepare("SELECT * FROM withdrawal_requests WHERE id = ?").bind(id).first<Wd>();
  if (!w) throw new HttpError(404, "withdrawal_not_found");
  return w;
}

function mapErr(e: unknown): never {
  const k = constraintName(e);
  if (k === "guard" || k === "transition") throw new HttpError(409, "invalid_status", "This request was already processed or is in a different state");
  if (k?.includes("payout_reference")) throw new HttpError(409, "duplicate_payout_reference", "This payout reference is already used on another withdrawal");
  throw e;
}

export async function setWithdrawalStatus(db: D1Database, id: string, adminId: string, to: "approved" | "processing", note: string | null, ip: string) {
  const w = await load(db, id);
  const from = to === "approved" ? ["pending"] : ["approved"];
  if (!from.includes(w.status)) throw new HttpError(409, "invalid_status", `Cannot move from ${w.status} to ${to}`);
  try {
    await db.batch([
      db.prepare(
        `UPDATE withdrawal_requests SET status = ?, admin_note = COALESCE(?, admin_note), updated_at = ?
           ${to === "approved" ? ", approved_by = ?, approved_at = ?" : ", approved_by = approved_by, approved_at = approved_at"}
         WHERE id = ? AND status = ?`,
      ).bind(...(to === "approved" ? [to, note, nowIso(), adminId, nowIso(), id, w.status] : [to, note, nowIso(), id, w.status])),
      guardStmt(db),
      notifyUserStmt(db, w.user_id, to === "approved" ? "Withdrawal approved" : "Withdrawal processing", `Your withdrawal of ৳${w.amount / 100} is ${to}.`, "info", "/dashboard/withdrawals"),
      auditStmt(db, { actorType: "admin", actorId: adminId, action: `withdrawal.${to}`, targetType: "withdrawal", targetId: id, reason: note, ip }),
    ]);
  } catch (e) { mapErr(e); }
}

/** Marks paid only with an explicit payout reference from the actual bKash/Nagad/Rocket transfer. */
export async function markWithdrawalPaid(db: D1Database, id: string, adminId: string, payoutReference: string, note: string | null, ip: string) {
  const w = await load(db, id);
  if (!["approved", "processing"].includes(w.status)) throw new HttpError(409, "invalid_status", "Only approved requests can be marked paid");
  const s = await getSetting(db, "withdrawal");
  if (s.require_dual_control && w.approved_by === adminId) {
    throw new HttpError(403, "dual_control", "A different admin must confirm payment than the one who approved it");
  }
  const txn = txnStmts(db, {
    userId: w.user_id, type: "withdrawal_payout", amount: w.amount, referenceType: "withdrawal", referenceId: w.id,
    description: `Withdrawal paid via ${w.method} (${payoutReference})`, idempotencyKey: `wd_payout:${w.id}`, createdBy: adminId,
    entries: [{ account: acct.userReserved(w.user_id), debit: w.amount }, { account: acct.cash, credit: w.amount }],
    wallet: { userId: w.user_id, reserved: -w.amount, withdrawn: w.amount },
  });
  try {
    await db.batch([
      ...txn.stmts, // ledger first: settle_txn_id below references it
      db.prepare(
        `UPDATE withdrawal_requests SET status = 'paid', payout_reference = ?, paid_by = ?, paid_at = ?, settle_txn_id = ?,
           admin_note = COALESCE(?, admin_note), updated_at = ? WHERE id = ? AND status IN ('approved','processing')`,
      ).bind(payoutReference, adminId, nowIso(), txn.id, note, nowIso(), id),
      guardStmt(db),
      notifyUserStmt(db, w.user_id, "Withdrawal paid", `৳${w.amount / 100} was sent to your ${w.method} account. Reference: ${payoutReference}`, "success", "/dashboard/withdrawals"),
      auditStmt(db, { actorType: "admin", actorId: adminId, action: "withdrawal.paid", targetType: "withdrawal", targetId: id, reason: note, metadata: { amount: w.amount, payoutReference }, ip }),
    ]);
  } catch (e) { mapErr(e); }
}

export async function rejectWithdrawal(db: D1Database, id: string, adminId: string, reason: string, ip: string) {
  const w = await load(db, id);
  if (!["pending", "approved", "processing"].includes(w.status)) throw new HttpError(409, "invalid_status", "This request can no longer be rejected");
  const txn = txnStmts(db, {
    userId: w.user_id, type: "withdrawal_release", amount: w.amount, referenceType: "withdrawal", referenceId: w.id,
    description: "Withdrawal rejected — funds returned", idempotencyKey: `wd_release:${w.id}`, createdBy: adminId,
    entries: [{ account: acct.userReserved(w.user_id), debit: w.amount }, { account: acct.userAvailable(w.user_id), credit: w.amount }],
    wallet: { userId: w.user_id, reserved: -w.amount, available: w.amount },
  });
  try {
    await db.batch([
      ...txn.stmts, // ledger first: settle_txn_id below references it
      db.prepare(
        `UPDATE withdrawal_requests SET status = 'rejected', rejected_by = ?, rejected_at = ?, reject_reason = ?, settle_txn_id = ?, updated_at = ?
         WHERE id = ? AND status IN ('pending','approved','processing')`,
      ).bind(adminId, nowIso(), reason, txn.id, nowIso(), id),
      guardStmt(db),
      notifyUserStmt(db, w.user_id, "Withdrawal rejected", `Your withdrawal of ৳${w.amount / 100} was rejected and the funds returned to your balance. Reason: ${reason}`, "warning", "/dashboard/withdrawals"),
      auditStmt(db, { actorType: "admin", actorId: adminId, action: "withdrawal.reject", targetType: "withdrawal", targetId: id, reason, metadata: { amount: w.amount }, ip }),
    ]);
  } catch (e) { mapErr(e); }
}
