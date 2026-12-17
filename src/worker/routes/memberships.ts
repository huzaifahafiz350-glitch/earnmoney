import { Hono } from "hono";
import { purchaseSchema } from "../../shared/schemas";
import { poishaToTaka } from "../../shared/money";
import type { AppEnv } from "../env";
import { auditStmt } from "../lib/audit";
import { UddoktaPay } from "../lib/gateway/uddoktapay";
import { currentMembership } from "../lib/membership";
import { HttpError, constraintName, jsonParse, newId, nowIso, parseJson } from "../lib/util";
import { requireUser } from "../middleware/auth";

export const membershipRoutes = new Hono<AppEnv>();

membershipRoutes.use("*", requireUser);

membershipRoutes.get("/", async (c) => {
  const u = c.get("user")!;
  const [current, history] = await Promise.all([
    currentMembership(c.env.DB, u.id),
    c.env.DB.prepare(
      `SELECT m.id, m.package_name, m.price, m.duration_days, m.daily_ad_limit, m.status, m.starts_at, m.expires_at, m.created_at,
              p.status AS payment_status, p.provider
       FROM memberships m LEFT JOIN payment_transactions p ON p.id = m.payment_id
       WHERE m.user_id = ? ORDER BY m.created_at DESC LIMIT 50`,
    ).bind(u.id).all(),
  ]);
  return c.json({ current, history: history.results });
});

membershipRoutes.post("/purchase", async (c) => {
  const u = c.get("user")!;
  const body = await parseJson(c, purchaseSchema);
  const db = c.env.DB;
  const pkg = await db.prepare("SELECT * FROM packages WHERE id = ? AND is_active = 1 AND deleted_at IS NULL").bind(body.package_id).first<{
    id: string; name: string; price: number; duration_days: number; daily_ad_limit: number; reward_eligible: number;
  }>();
  if (!pkg) throw new HttpError(404, "package_unavailable", "This package is not available");
  if (pkg.price <= 0) throw new HttpError(400, "free_package", "Free packages cannot be purchased");

  const openCount = await db.prepare(
    "SELECT COUNT(*) AS n FROM payment_transactions WHERE user_id = ? AND status IN ('initiated','pending')",
  ).bind(u.id).first<{ n: number }>();
  if ((openCount?.n ?? 0) >= 3) throw new HttpError(409, "too_many_pending", "You already have pending payments. Wait for them to be verified or contact support.");

  const gw = await db.prepare("SELECT enabled, mode, config FROM payment_gateway_settings WHERE provider = ?").bind(body.provider)
    .first<{ enabled: number; mode: string; config: string }>();
  if (!gw?.enabled) throw new HttpError(400, "provider_disabled", "This payment method is currently unavailable");

  const membershipId = newId("mem");
  const paymentId = newId("pay");
  const manualRef = body.provider === "manual" ? `${body.method}:${body.transaction_id.toUpperCase()}` : null;
  try {
    await db.batch([
      db.prepare(
        `INSERT INTO memberships (id, user_id, package_id, payment_id, status, package_name, price, duration_days, daily_ad_limit, reward_eligible)
         VALUES (?, ?, ?, ?, 'pending_payment', ?, ?, ?, ?, ?)`,
      ).bind(membershipId, u.id, pkg.id, paymentId, pkg.name, pkg.price, pkg.duration_days, pkg.daily_ad_limit, pkg.reward_eligible),
      db.prepare(
        `INSERT INTO payment_transactions (id, user_id, membership_id, provider, amount, status, provider_ref, provider_txn_id, payment_method, sender_number)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(paymentId, u.id, membershipId, body.provider, pkg.price, body.provider === "manual" ? "pending" : "initiated", manualRef,
        body.provider === "manual" ? body.transaction_id.toUpperCase() : null,
        body.provider === "manual" ? body.method : null, body.provider === "manual" ? body.sender_number : null),
      auditStmt(db, { actorType: "user", actorId: u.id, action: "payment.created", targetType: "payment", targetId: paymentId, metadata: { provider: body.provider, package: pkg.id }, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (constraintName(e)?.startsWith("unique")) {
      throw new HttpError(409, "duplicate_transaction", "This transaction ID has already been submitted", { transaction_id: "Already used" });
    }
    throw e;
  }

  if (body.provider === "manual") {
    return c.json({ ok: true, payment_id: paymentId, status: "pending", message: "Submitted. An admin will verify your payment before activation." }, 201);
  }

  if (!c.env.UDDOKTAPAY_API_KEY) throw new HttpError(503, "gateway_unconfigured", "Online payment is not configured yet");
  const cfg = jsonParse<{ base_url?: string }>(gw.config, {});
  const appUrl = c.env.APP_URL || new URL(c.req.url).origin;
  const client = new UddoktaPay(cfg.base_url ?? "", c.env.UDDOKTAPAY_API_KEY);
  const paymentUrl = await client.createCharge({
    fullName: u.full_name,
    email: u.email,
    amountTaka: poishaToTaka(pkg.price).toFixed(2),
    metadata: { payment_id: paymentId, user_id: u.id },
    redirectUrl: `${appUrl}/api/payments/uddoktapay/return?payment_id=${paymentId}`,
    cancelUrl: `${appUrl}/dashboard/membership?payment=cancelled`,
    webhookUrl: `${appUrl}/api/payments/uddoktapay/webhook`,
  });
  await db.prepare("UPDATE payment_transactions SET status = 'pending', updated_at = ? WHERE id = ? AND status = 'initiated'").bind(nowIso(), paymentId).run();
  return c.json({ ok: true, payment_id: paymentId, payment_url: paymentUrl }, 201);
});

membershipRoutes.get("/payments", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.provider, p.amount, p.status, p.payment_method, p.provider_txn_id, p.refund_status, p.created_at, p.verified_at, m.package_name
     FROM payment_transactions p LEFT JOIN memberships m ON m.id = p.membership_id
     WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT 100`,
  ).bind(c.get("user")!.id).all();
  return c.json({ payments: results });
});

