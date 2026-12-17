import { Hono } from "hono";
import { takaToPoisha } from "../../shared/money";
import type { AppEnv, Env } from "../env";
import { audit } from "../lib/audit";
import { timingSafeEqual } from "../lib/crypto";
import { UddoktaPay, type UddoktaVerify } from "../lib/gateway/uddoktapay";
import { completePayment } from "../lib/membership";
import { HttpError, constraintName, jsonParse, nowIso } from "../lib/util";

/** Gateway callbacks. These are the ONLY paths (plus admin manual verification) that can complete a payment. */
export const paymentRoutes = new Hono<AppEnv>();

async function client(env: Env) {
  const gw = await env.DB.prepare("SELECT enabled, config FROM payment_gateway_settings WHERE provider = 'uddoktapay'").first<{ enabled: number; config: string }>();
  if (!gw?.enabled || !env.UDDOKTAPAY_API_KEY) throw new HttpError(503, "gateway_unconfigured");
  return new UddoktaPay(jsonParse<{ base_url?: string }>(gw.config, {}).base_url ?? "", env.UDDOKTAPAY_API_KEY);
}

/** Verify an invoice server-to-server and complete the matching payment if everything lines up. */
export async function settleInvoice(env: Env, invoiceId: string, ip: string, gateway?: UddoktaPay) {
  const gw = gateway ?? (await client(env));
  const v: UddoktaVerify = await gw.verify(invoiceId);
  const paymentId = String(v.metadata?.payment_id ?? "");
  const p = await env.DB.prepare("SELECT id, amount, status, provider, provider_ref FROM payment_transactions WHERE id = ?").bind(paymentId)
    .first<{ id: string; amount: number; status: string; provider: string; provider_ref: string | null }>();
  if (!p || p.provider !== "uddoktapay") {
    await audit(env.DB, { actorType: "gateway", action: "payment.verify_unknown", metadata: { invoiceId }, ip });
    return { ok: false, reason: "unknown_payment" as const };
  }
  if (v.status !== "COMPLETED") {
    if (v.status === "ERROR") {
      await env.DB.prepare("UPDATE payment_transactions SET status = 'failed', raw_verification = ?, updated_at = ? WHERE id = ? AND status IN ('initiated','pending')")
        .bind(JSON.stringify(v).slice(0, 4000), nowIso(), p.id).run();
    }
    return { ok: false, reason: "not_completed" as const, status: v.status, payment_id: p.id };
  }
  if (takaToPoisha(v.amount) !== p.amount) {
    await audit(env.DB, { actorType: "gateway", action: "payment.amount_mismatch", targetType: "payment", targetId: p.id, metadata: { expected: p.amount, got: v.amount }, ip });
    return { ok: false, reason: "amount_mismatch" as const, payment_id: p.id };
  }
  if (p.provider_ref && p.provider_ref !== invoiceId) return { ok: false, reason: "invoice_mismatch" as const, payment_id: p.id };
  if (!p.provider_ref) {
    try {
      await env.DB.prepare("UPDATE payment_transactions SET provider_ref = ? WHERE id = ? AND provider_ref IS NULL").bind(invoiceId, p.id).run();
    } catch (e) {
      // The invoice is already bound to another payment: never let one gateway payment activate two memberships.
      if (constraintName(e)?.startsWith("unique")) {
        await audit(env.DB, { actorType: "gateway", action: "payment.invoice_reuse", targetType: "payment", targetId: p.id, metadata: { invoiceId }, ip });
        return { ok: false, reason: "invoice_mismatch" as const, payment_id: p.id };
      }
      throw e;
    }
  }
  const r = await completePayment(env.DB, p.id, "gateway", {
    providerTxnId: v.transaction_id ?? null, paymentMethod: v.payment_method ?? null, senderNumber: v.sender_number ?? null, raw: v,
  }, ip);
  return { ok: true, activated: r.activated, payment_id: p.id };
}

// Browser return. The invoice_id in the URL is only used as a lookup key; activation requires server-to-server verification.
paymentRoutes.get("/uddoktapay/return", async (c) => {
  const invoiceId = c.req.query("invoice_id");
  if (!invoiceId) return c.redirect("/dashboard/membership?payment=unknown");
  try {
    const r = await settleInvoice(c.env, invoiceId, c.get("ip"));
    return c.redirect(`/dashboard/membership?payment=${r.ok ? "success" : r.reason === "not_completed" ? "pending" : "failed"}`);
  } catch {
    return c.redirect("/dashboard/membership?payment=pending");
  }
});

paymentRoutes.post("/uddoktapay/webhook", async (c) => {
  const key = c.req.header("rt-uddoktapay-api-key") ?? "";
  if (!c.env.UDDOKTAPAY_API_KEY || !timingSafeEqual(key, c.env.UDDOKTAPAY_API_KEY)) {
    await audit(c.env.DB, { actorType: "gateway", action: "webhook.rejected", metadata: { provider: "uddoktapay" }, ip: c.get("ip") });
    return c.json({ ok: false, message: "Unauthorized" }, 401);
  }
  let payload: { invoice_id?: string };
  try { payload = await c.req.json(); } catch { return c.json({ ok: false, message: "Invalid JSON" }, 400); }
  if (!payload.invoice_id) return c.json({ ok: false, message: "invoice_id missing" }, 400);
  await c.env.DB.prepare("INSERT OR IGNORE INTO webhook_events (id, provider, event_key, payload) VALUES (?, 'uddoktapay', ?, ?)")
    .bind(crypto.randomUUID(), `${payload.invoice_id}:${Date.now()}`, JSON.stringify(payload).slice(0, 8000)).run();
  const r = await settleInvoice(c.env, payload.invoice_id, c.get("ip"));
  return c.json({ ok: true, result: r });
});
