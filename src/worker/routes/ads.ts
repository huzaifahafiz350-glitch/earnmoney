import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { audit } from "../lib/audit";
import { hmacSha256Hex, timingSafeEqual } from "../lib/crypto";
import { completeAdSession, heartbeat, listAdsForUser, startAdSession } from "../lib/rewards";
import { verifyTurnstile } from "../lib/turnstile";
import { rateLimit } from "../lib/ratelimit";
import { HttpError, constraintName, parseJson } from "../lib/util";
import { requireUser } from "../middleware/auth";

export const adRoutes = new Hono<AppEnv>();

const sessionBody = z.object({ token: z.string().min(20).max(100) });
const completeBody = sessionBody.extend({ turnstile_token: z.string().optional() });

/**
 * Rewarded-ad network server-to-server callback (only for networks that explicitly allow rewarded views).
 * Body: { session_id, external_ref, timestamp }  Header: X-Signature = hex(HMAC-SHA256(secret, rawBody))
 * external_ref is UNIQUE, so a replayed callback can never pay twice.
 */
adRoutes.post("/network-callback/:provider", async (c) => {
  const secret = c.env.AD_NETWORK_CALLBACK_SECRET;
  if (!secret) return c.json({ ok: false }, 404);
  const raw = await c.req.text();
  const sig = c.req.header("x-signature") ?? "";
  if (!timingSafeEqual(sig, await hmacSha256Hex(secret, raw))) {
    await audit(c.env.DB, { actorType: "gateway", action: "ad_callback.bad_signature", metadata: { provider: c.req.param("provider") }, ip: c.get("ip") });
    return c.json({ ok: false }, 401);
  }
  const body = z.object({ session_id: z.string(), external_ref: z.string().min(4).max(120), timestamp: z.number() }).safeParse(JSON.parse(raw || "{}"));
  if (!body.success) return c.json({ ok: false }, 400);
  if (Math.abs(Date.now() / 1000 - body.data.timestamp) > 300) return c.json({ ok: false, error: "stale" }, 400);
  const s = await c.env.DB.prepare(
    `SELECT s.user_id, a.network_provider FROM ad_view_sessions s JOIN advertisements a ON a.id = s.ad_id WHERE s.id = ?`,
  ).bind(body.data.session_id).first<{ user_id: string; network_provider: string | null }>();
  if (!s || s.network_provider !== c.req.param("provider")) return c.json({ ok: false }, 404);
  try {
    const r = await completeAdSession(c.env, { userId: s.user_id, sessionId: body.data.session_id, method: "network_callback", externalRef: `${c.req.param("provider")}:${body.data.external_ref}`, ip: c.get("ip") });
    return c.json({ ok: true, reward: r });
  } catch (e) {
    if (e instanceof HttpError) return c.json({ ok: false, error: e.code }, 409);
    if (constraintName(e)?.startsWith("unique")) return c.json({ ok: false, error: "duplicate" }, 409);
    throw e;
  }
});

adRoutes.use("*", requireUser);

adRoutes.get("/", async (c) => c.json(await listAdsForUser(c.env, c.get("user")!.id)));

adRoutes.post("/:id/start", async (c) => {
  const u = c.get("user")!;
  if (c.env.ENVIRONMENT !== "test") await rateLimit(c.env.DB, `adstart:${u.id}`, 20, 60);
  const r = await startAdSession(c.env, u.id, c.req.param("id"), c.get("ip"), c.req.header("user-agent") ?? "");
  return c.json(r, 201);
});

adRoutes.post("/sessions/:sid/heartbeat", async (c) => {
  const body = await parseJson(c, sessionBody);
  return c.json(await heartbeat(c.env, c.get("user")!.id, c.req.param("sid"), body.token));
});

adRoutes.post("/sessions/:sid/complete", async (c) => {
  const body = await parseJson(c, completeBody);
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  const r = await completeAdSession(c.env, { userId: c.get("user")!.id, sessionId: c.req.param("sid"), token: body.token, method: "server_session", ip: c.get("ip") });
  return c.json(r);
});

adRoutes.get("/history", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.status, s.view_date, s.started_at, s.completed_at, s.reject_reason, a.title, r.amount, r.status AS reward_status
     FROM ad_view_sessions s JOIN advertisements a ON a.id = s.ad_id
     LEFT JOIN ad_completions cp ON cp.session_id = s.id LEFT JOIN reward_transactions r ON r.completion_id = cp.id
     WHERE s.user_id = ? ORDER BY s.started_at DESC LIMIT 100`,
  ).bind(c.get("user")!.id).all();
  return c.json({ history: results });
});
