import { Hono } from "hono";
import { withdrawalSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { getSetting } from "../lib/settings";
import { verifyTurnstile } from "../lib/turnstile";
import { HttpError, pageParams, parseJson } from "../lib/util";
import { requestWithdrawal } from "../lib/withdrawals";
import { requireUser } from "../middleware/auth";

export const walletRoutes = new Hono<AppEnv>();
walletRoutes.use("*", requireUser);

walletRoutes.get("/", async (c) => {
  const u = c.get("user")!;
  const w = await c.env.DB.prepare("SELECT available, pending, reserved, total_earned, total_withdrawn, updated_at FROM wallets WHERE user_id = ?").bind(u.id).first();
  return c.json({ wallet: w });
});

walletRoutes.get("/transactions", async (c) => {
  const u = c.get("user")!;
  const { limit, offset, page } = pageParams(c);
  const type = c.req.query("type");
  const binds: unknown[] = [u.id];
  if (type) binds.push(type);
  const { results } = await c.env.DB.prepare(
    `SELECT id, txn_type, amount, status, reference_type, reference_id, description, created_at FROM wallet_transactions
     WHERE user_id = ? ${type ? "AND txn_type = ?" : ""} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
  ).bind(...binds, limit, offset).all();
  return c.json({ transactions: results, page, limit });
});

walletRoutes.get("/withdrawals", async (c) => {
  const [list, settings] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, method, account_name, account_number, amount, status, payout_reference, reject_reason, admin_note, created_at, paid_at
       FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
    ).bind(c.get("user")!.id).all(),
    getSetting(c.env.DB, "withdrawal"),
  ]);
  return c.json({ withdrawals: list.results, settings: { enabled: settings.enabled, min_amount: settings.min_amount, max_amount: settings.max_amount, methods: settings.methods } });
});

walletRoutes.post("/withdrawals", async (c) => {
  const key = c.req.header("idempotency-key");
  if (!key || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw new HttpError(400, "idempotency_key_required", "Missing Idempotency-Key header");
  const body = await parseJson(c, withdrawalSchema);
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  const r = await requestWithdrawal(c.env.DB, c.get("user")!.id, body, key, c.get("ip"));
  return c.json({ ok: true, ...r }, r.duplicate ? 200 : 201);
});
