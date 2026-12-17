import { HttpError, newId } from "./util";

/**
 * Double-entry ledger.
 * Liability accounts per user: available, pending (awaiting approval), reserved (withdrawals in flight).
 * Liability per campaign: reward budget funded by verified advertiser payments.
 * The `wallets` row is a cached projection, updated in the SAME D1 batch, with CHECK(... >= 0) constraints
 * so a batch that would make any balance negative is rolled back atomically.
 */
export const acct = {
  userAvailable: (u: string) => `user:${u}:available`,
  userPending: (u: string) => `user:${u}:pending`,
  userReserved: (u: string) => `user:${u}:reserved`,
  campaignBudget: (c: string) => `campaign:${c}:budget`,
  cash: "sys:cash",
  membershipRevenue: "sys:membership_revenue",
  adRevenue: "sys:ad_revenue",
  businessExpense: "sys:business_expense",
  adjustmentExpense: "sys:adjustment_expense",
} as const;

export type TxnType =
  | "ad_reward_pending" | "ad_reward_credit" | "ad_reward_reversal"
  | "membership_payment" | "membership_refund"
  | "withdrawal_reserve" | "withdrawal_release" | "withdrawal_payout"
  | "admin_adjustment" | "campaign_funding" | "business_expense";

export type Entry = { account: string; debit?: number; credit?: number };
export type WalletDelta = { userId: string; available?: number; pending?: number; reserved?: number; earned?: number; withdrawn?: number };

export type TxnInput = {
  id?: string;
  userId: string | null;
  type: TxnType;
  amount: number;
  referenceType?: string;
  referenceId?: string;
  description?: string;
  idempotencyKey: string;
  createdBy: string;
  entries: Entry[];
  wallet?: WalletDelta;
};

export function userAccountStmts(db: D1Database, userId: string): D1PreparedStatement[] {
  return [
    db.prepare("INSERT INTO wallets (user_id) VALUES (?)").bind(userId),
    db.prepare(
      `INSERT INTO ledger_accounts (id, account_type, name, user_id) VALUES
        (?, 'liability', 'Customer available balance', ?),
        (?, 'liability', 'Customer pending rewards', ?),
        (?, 'liability', 'Customer reserved for withdrawal', ?)`,
    ).bind(acct.userAvailable(userId), userId, acct.userPending(userId), userId, acct.userReserved(userId), userId),
  ];
}

/** Builds the statements for one balanced journal entry. Throws before touching the DB if unbalanced. */
export function txnStmts(db: D1Database, t: TxnInput): { id: string; stmts: D1PreparedStatement[] } {
  if (!Number.isInteger(t.amount) || t.amount <= 0) throw new HttpError(400, "invalid_amount");
  let dr = 0, cr = 0;
  for (const e of t.entries) {
    const d = e.debit ?? 0, c = e.credit ?? 0;
    if (!Number.isInteger(d) || !Number.isInteger(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) throw new Error("invalid ledger entry");
    dr += d; cr += c;
  }
  if (dr !== cr || dr !== t.amount) throw new Error(`unbalanced ledger transaction: dr=${dr} cr=${cr} amount=${t.amount}`);

  const id = t.id ?? newId("txn");
  const stmts: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO wallet_transactions (id, user_id, txn_type, amount, reference_type, reference_id, description, idempotency_key, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, t.userId, t.type, t.amount, t.referenceType ?? null, t.referenceId ?? null, t.description ?? "", t.idempotencyKey, t.createdBy),
    ...t.entries.map((e) =>
      db.prepare("INSERT INTO ledger_entries (txn_id, account_id, debit, credit) VALUES (?, ?, ?, ?)").bind(id, e.account, e.debit ?? 0, e.credit ?? 0),
    ),
  ];
  if (t.wallet) {
    const w = t.wallet;
    stmts.push(
      db.prepare(
        `UPDATE wallets SET available = available + ?, pending = pending + ?, reserved = reserved + ?,
           total_earned = total_earned + ?, total_withdrawn = total_withdrawn + ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE user_id = ?`,
      ).bind(w.available ?? 0, w.pending ?? 0, w.reserved ?? 0, w.earned ?? 0, w.withdrawn ?? 0, w.userId),
      // the wallet row must exist
      db.prepare("INSERT INTO _guard (ok) SELECT 0 WHERE changes() = 0"),
    );
  }
  return { id, stmts };
}

/** Ledger balance of an account (credit-normal for liabilities/revenue, debit-normal for assets/expenses). */
export async function accountBalance(db: D1Database, accountId: string): Promise<number> {
  const r = await db
    .prepare(
      `SELECT a.account_type AS t, COALESCE(SUM(e.credit),0) AS cr, COALESCE(SUM(e.debit),0) AS dr
       FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id WHERE a.id = ? GROUP BY a.id`,
    )
    .bind(accountId)
    .first<{ t: string; cr: number; dr: number }>();
  if (!r) return 0;
  return r.t === "asset" || r.t === "expense" ? r.dr - r.cr : r.cr - r.dr;
}
