import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { UddoktaPay } from "../src/worker/lib/gateway/uddoktapay";
import { settleInvoice } from "../src/worker/routes/payments";
import { adminCookie, api, registerUser } from "./helpers";

async function pendingManual(cookie: string, trx: string, pkg = "pkg_basic") {
  return api("/memberships/purchase", { cookie, body: { provider: "manual", package_id: pkg, method: "nagad", sender_number: "01811111111", transaction_id: trx } });
}

function stubGateway(response: Record<string, unknown>) {
  const fetcher = (async () => new Response(JSON.stringify(response), { status: 200 })) as unknown as typeof fetch;
  return new UddoktaPay("https://sandbox.uddoktapay.test", "k", fetcher);
}

async function createGatewayPayment(userId: string, amount = 29900) {
  const pid = `pay_test_${crypto.randomUUID().slice(0, 8)}`;
  const mid = `mem_test_${crypto.randomUUID().slice(0, 8)}`;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO memberships (id, user_id, package_id, payment_id, package_name, price, duration_days, daily_ad_limit, reward_eligible) VALUES (?, ?, 'pkg_basic', ?, 'Basic', ?, 30, 5, 1)`).bind(mid, userId, pid, amount),
    env.DB.prepare(`INSERT INTO payment_transactions (id, user_id, membership_id, provider, amount, status) VALUES (?, ?, ?, 'uddoktapay', ?, 'pending')`).bind(pid, userId, mid, amount),
  ]);
  return { pid, mid };
}

describe("packages", () => {
  it("lists the seeded placeholder packages from the database", async () => {
    const r = await api("/public/packages");
    expect(r.body.packages.map((p: any) => p.id)).toEqual(["pkg_basic", "pkg_standard", "pkg_premium"]);
    expect(r.body.packages[0].price).toBe(29900);
  });
});

describe("manual payment → membership", () => {
  it("does not activate until an admin verifies, then activates exactly once", async () => {
    const u = await registerUser();
    const admin = await adminCookie();
    const p = await pendingManual(u.cookie, "MANUAL" + Date.now());
    expect(p.status).toBe(201);
    let m = await api("/memberships", { cookie: u.cookie });
    expect(m.body.current).toBeNull();
    expect(m.body.history[0].status).toBe("pending_payment");

    const v1 = await api(`/admin/payments/${p.body.payment_id}/verify`, { cookie: admin, body: { confirm: true } });
    expect(v1.body.activated).toBe(true);
    const v2 = await api(`/admin/payments/${p.body.payment_id}/verify`, { cookie: admin, body: { confirm: true } });
    expect(v2.body.activated).toBe(false);

    m = await api("/memberships", { cookie: u.cookie });
    expect(m.body.current.package_name).toBe("Basic");
    expect(m.body.current.daily_ad_limit).toBe(5);

    const txns = await env.DB.prepare("SELECT COUNT(*) AS n FROM wallet_transactions WHERE reference_id = ? AND txn_type = 'membership_payment'").bind(p.body.payment_id).first<{ n: number }>();
    expect(txns?.n).toBe(1);
    // Membership fees are booked as membership revenue, never ad revenue, and never touch the customer wallet.
    const entries = await env.DB.prepare("SELECT account_id, debit, credit FROM ledger_entries e JOIN wallet_transactions t ON t.id = e.txn_id WHERE t.reference_id = ?").bind(p.body.payment_id).all();
    expect(entries.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ account_id: "sys:cash", debit: 29900 }),
      expect.objectContaining({ account_id: "sys:membership_revenue", credit: 29900 }),
    ]));
    const w = await api("/wallet", { cookie: u.cookie });
    expect(w.body.wallet.available).toBe(0);
  });

  it("rejects a reused transaction ID", async () => {
    const a = await registerUser();
    const b = await registerUser();
    const trx = "DUPTRX" + Date.now();
    expect((await pendingManual(a.cookie, trx)).status).toBe(201);
    const dup = await pendingManual(b.cookie, trx);
    expect(dup.status).toBe(409);
  });

  it("admin rejection cancels the pending membership", async () => {
    const u = await registerUser();
    const admin = await adminCookie();
    const p = await pendingManual(u.cookie, "REJ" + Date.now());
    const r = await api(`/admin/payments/${p.body.payment_id}/reject`, { cookie: admin, body: { reason: "No matching transfer found" } });
    expect(r.status).toBe(200);
    const m = await api("/memberships", { cookie: u.cookie });
    expect(m.body.history[0].status).toBe("cancelled");
    expect((await api(`/admin/payments/${p.body.payment_id}/verify`, { cookie: admin, body: { confirm: true } })).status).toBe(409);
  });

  it("refund reverses membership revenue and ends the membership", async () => {
    const u = await registerUser();
    const admin = await adminCookie();
    const p = await pendingManual(u.cookie, "RFD" + Date.now());
    await api(`/admin/payments/${p.body.payment_id}/verify`, { cookie: admin, body: { confirm: true } });
    const r = await api(`/admin/payments/${p.body.payment_id}/refund`, { cookie: admin, body: { reason: "Customer request", refund_reference: "BK12345", confirm: true } });
    expect(r.status).toBe(200);
    expect((await api("/memberships", { cookie: u.cookie })).body.current).toBeNull();
    expect((await api(`/admin/payments/${p.body.payment_id}/refund`, { cookie: admin, body: { reason: "Again", refund_reference: "BK12346", confirm: true } })).status).toBe(409);
  });
});

describe("UddoktaPay verification", () => {
  it("activates only after a COMPLETED server-to-server verification with the right amount", async () => {
    const u = await registerUser();
    const { pid } = await createGatewayPayment(u.id);
    const pending = await settleInvoice(env as any, "INV1" + pid, "1.1.1.1", stubGateway({ status: "PENDING", amount: "299.00", invoice_id: "INV1" + pid, metadata: { payment_id: pid } }));
    expect(pending.ok).toBe(false);

    const wrongAmount = await settleInvoice(env as any, "INV1" + pid, "1.1.1.1", stubGateway({ status: "COMPLETED", amount: "1.00", invoice_id: "INV1" + pid, metadata: { payment_id: pid } }));
    expect(wrongAmount).toMatchObject({ ok: false, reason: "amount_mismatch" });

    const ok = await settleInvoice(env as any, "INV1" + pid, "1.1.1.1", stubGateway({ status: "COMPLETED", amount: "299.00", invoice_id: "INV1" + pid, transaction_id: "BKX" + pid, payment_method: "bkash", metadata: { payment_id: pid } }));
    expect(ok).toMatchObject({ ok: true, activated: true });

    // Duplicate webhook / verification is a no-op
    const again = await settleInvoice(env as any, "INV1" + pid, "1.1.1.1", stubGateway({ status: "COMPLETED", amount: "299.00", invoice_id: "INV1" + pid, metadata: { payment_id: pid } }));
    expect(again).toMatchObject({ ok: true, activated: false });
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM wallet_transactions WHERE reference_id = ?").bind(pid).first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("will not reuse one invoice for a different payment", async () => {
    const u = await registerUser();
    const a = await createGatewayPayment(u.id);
    const b = await createGatewayPayment(u.id);
    await settleInvoice(env as any, "INVX" + a.pid, "1.1.1.1", stubGateway({ status: "COMPLETED", amount: "299.00", invoice_id: "INVX" + a.pid, metadata: { payment_id: a.pid } }));
    // attacker points the same invoice at payment b
    const r = await settleInvoice(env as any, "INVX" + a.pid, "1.1.1.1", stubGateway({ status: "COMPLETED", amount: "299.00", invoice_id: "INVX" + a.pid, metadata: { payment_id: b.pid } }));
    expect(r.ok).toBe(false);
  });

  it("rejects webhooks without the correct API key", async () => {
    const r = await api("/payments/uddoktapay/webhook", { body: { invoice_id: "x", status: "COMPLETED" }, headers: { "rt-uddoktapay-api-key": "wrong" } });
    expect(r.status).toBe(401);
  });

  it("never activates from return-URL query parameters alone", async () => {
    const u = await registerUser();
    const { pid } = await createGatewayPayment(u.id);
    const r = await api(`/payments/uddoktapay/return?invoice_id=FAKE&payment_id=${pid}&status=COMPLETED`);
    expect(r.status).toBe(302);
    const p = await env.DB.prepare("SELECT status FROM payment_transactions WHERE id = ?").bind(pid).first<{ status: string }>();
    expect(p?.status).toBe("pending");
  });
});
