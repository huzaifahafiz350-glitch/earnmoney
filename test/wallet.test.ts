import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { adminCookie, api, registerUser, setSetting } from "./helpers";

/** Gives a user available balance through an audited admin adjustment (the only non-reward way to credit). */
async function fundedUser(amount = 50000) {
  const admin = await adminCookie();
  const user = await registerUser();
  const r = await api(`/admin/users/${user.id}/adjust`, {
    cookie: admin, body: { direction: "credit", amount, reason: "Test balance for withdrawal flow" }, headers: { "idempotency-key": crypto.randomUUID() },
  });
  expect(r.status).toBe(201);
  return { admin, user };
}

const wd = (cookie: string, amount: number, key = crypto.randomUUID()) =>
  api("/wallet/withdrawals", { cookie, body: { method: "bkash", account_name: "Test User", account_number: "01712345678", amount, confirm: true }, headers: { "idempotency-key": key } });

describe("withdrawals", () => {
  it("reserves funds immediately and is idempotent", async () => {
    const { user } = await fundedUser(50000);
    const key = crypto.randomUUID();
    const r1 = await wd(user.cookie, 20000, key);
    expect(r1.status).toBe(201);
    const r2 = await wd(user.cookie, 20000, key);
    expect(r2.status).toBe(200);
    expect(r2.body.duplicate).toBe(true);
    const w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet).toMatchObject({ available: 30000, reserved: 20000 });
  });

  it("enforces limits, open-request cap and sufficient balance", async () => {
    const { user } = await fundedUser(15000);
    expect((await wd(user.cookie, 5000)).body.error.code).toBe("amount_out_of_range");
    expect((await wd(user.cookie, 20000)).body.error.code).toBe("insufficient_balance");
    expect((await wd(user.cookie, 10000)).status).toBe(201);
    expect((await wd(user.cookie, 10000)).body.error.code).toBe("open_request_exists");
  });

  it("concurrent requests can never overdraw the balance", async () => {
    await setSetting("withdrawal", { max_open_requests: 10, daily_request_limit: 10 });
    try {
      const { user } = await fundedUser(30000);
      const rs = await Promise.all(Array.from({ length: 5 }, () => wd(user.cookie, 10000)));
      expect(rs.filter((r) => r.status === 201)).toHaveLength(3);
      const w = await api("/wallet", { cookie: user.cookie });
      expect(w.body.wallet).toMatchObject({ available: 0, reserved: 30000 });
    } finally {
      await setSetting("withdrawal", { max_open_requests: 1, daily_request_limit: 1 });
    }
  });

  it("approve → processing → paid requires a payout reference and settles the ledger", async () => {
    const { admin, user } = await fundedUser(50000);
    const r = await wd(user.cookie, 20000);
    const id = r.body.withdrawal.id;
    expect((await api(`/admin/withdrawals/${id}/paid`, { cookie: admin, body: { payout_reference: "BK9X8Y7Z", confirm: true } })).status).toBe(409);
    expect((await api(`/admin/withdrawals/${id}/approve`, { cookie: admin, body: { note: "ok" } })).status).toBe(200);
    expect((await api(`/admin/withdrawals/${id}/processing`, { cookie: admin, body: {} })).status).toBe(200);
    expect((await api(`/admin/withdrawals/${id}/paid`, { cookie: admin, body: { payout_reference: "BK9X8Y7Z" } })).status).toBe(422);
    const paid = await api(`/admin/withdrawals/${id}/paid`, { cookie: admin, body: { payout_reference: "BK9X8Y7Z", confirm: true } });
    expect(paid.status).toBe(200);
    const w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet).toMatchObject({ available: 30000, reserved: 0, total_withdrawn: 20000 });
    expect((await api(`/admin/withdrawals/${id}/reject`, { cookie: admin, body: { reason: "Too late now" } })).status).toBe(409);
  });

  it("rejection releases reserved funds", async () => {
    const { admin, user } = await fundedUser(50000);
    const r = await wd(user.cookie, 20000);
    const rej = await api(`/admin/withdrawals/${r.body.withdrawal.id}/reject`, { cookie: admin, body: { reason: "Account name mismatch" } });
    expect(rej.status).toBe(200);
    const w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet).toMatchObject({ available: 50000, reserved: 0 });
  });

  it("dual control: approver cannot also confirm payment", async () => {
    await setSetting("withdrawal", { require_dual_control: true });
    try {
      const { admin, user } = await fundedUser(50000);
      const r = await wd(user.cookie, 20000);
      await api(`/admin/withdrawals/${r.body.withdrawal.id}/approve`, { cookie: admin, body: {} });
      const p = await api(`/admin/withdrawals/${r.body.withdrawal.id}/paid`, { cookie: admin, body: { payout_reference: "NG1234567", confirm: true } });
      expect(p.status).toBe(403);
      const other = await adminCookie("admin");
      expect((await api(`/admin/withdrawals/${r.body.withdrawal.id}/paid`, { cookie: other, body: { payout_reference: "NG1234567", confirm: true } })).status).toBe(200);
    } finally {
      await setSetting("withdrawal", { require_dual_control: false });
    }
  });
});

describe("ledger integrity", () => {
  it("balances never go negative at the database level", async () => {
    const { user } = await fundedUser(1000);
    await expect(env.DB.prepare("UPDATE wallets SET available = available - 5000 WHERE user_id = ?").bind(user.id).run()).rejects.toThrow(/CHECK/);
  });

  it("debit adjustments cannot overdraw and require a reason", async () => {
    const { admin, user } = await fundedUser(1000);
    const noReason = await api(`/admin/users/${user.id}/adjust`, { cookie: admin, body: { direction: "debit", amount: 100, reason: "x" }, headers: { "idempotency-key": crypto.randomUUID() } });
    expect(noReason.status).toBe(422);
    const over = await api(`/admin/users/${user.id}/adjust`, { cookie: admin, body: { direction: "debit", amount: 5000, reason: "Correcting a test credit" }, headers: { "idempotency-key": crypto.randomUUID() } });
    expect(over.body.error.code).toBe("insufficient_balance");
    const log = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'wallet.adjust' AND target_id = ?").bind(user.id).first<{ n: number }>();
    expect(log?.n).toBe(1);
  });

  it("journal entries and audit logs are immutable", async () => {
    const t = await env.DB.prepare("SELECT id FROM wallet_transactions LIMIT 1").first<{ id: string }>();
    await expect(env.DB.prepare("UPDATE wallet_transactions SET amount = 1 WHERE id = ?").bind(t!.id).run()).rejects.toThrow(/immutable/);
    await expect(env.DB.prepare("DELETE FROM ledger_entries WHERE txn_id = ?").bind(t!.id).run()).rejects.toThrow(/immutable/);
    await expect(env.DB.prepare("DELETE FROM audit_logs").run()).rejects.toThrow(/append-only/);
  });

  it("trial balance is balanced and cached wallets match the ledger", async () => {
    await fundedUser(12345);
    const admin = await adminCookie();
    const h = await api("/admin/ledger/health", { cookie: admin });
    expect(h.body.balanced).toBe(true);
    expect(h.body.wallet_mismatches).toEqual([]);
  });
});
