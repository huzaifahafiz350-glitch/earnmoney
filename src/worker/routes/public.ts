import { Hono } from "hono";
import { contactSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { rateLimit } from "../lib/ratelimit";
import { getSettings } from "../lib/settings";
import { verifyTurnstile } from "../lib/turnstile";
import { HttpError, jsonParse, newId, parseJson } from "../lib/util";

export const publicRoutes = new Hono<AppEnv>();

const cache = (c: { header: (k: string, v: string) => void }) => c.header("Cache-Control", "public, max-age=30");

publicRoutes.get("/bootstrap", async (c) => {
  const [settings, manual] = await Promise.all([
    getSettings(c.env.DB, true),
    c.env.DB.prepare("SELECT enabled FROM payment_gateway_settings WHERE provider = 'uddoktapay'").first<{ enabled: number }>(),
  ]);
  cache(c);
  return c.json({
    settings,
    turnstile_site_key: c.env.TURNSTILE_SITE_KEY ?? "",
    online_payment_enabled: !!manual?.enabled && !!c.env.UDDOKTAPAY_API_KEY,
    environment: c.env.ENVIRONMENT,
  });
});

publicRoutes.get("/packages", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, name_bn, description, description_bn, price, duration_days, daily_ad_limit, reward_eligible, display_order
     FROM packages WHERE is_active = 1 AND deleted_at IS NULL ORDER BY display_order, price`,
  ).all();
  cache(c);
  return c.json({ packages: results });
});

publicRoutes.get("/pages/:slug", async (c) => {
  const p = await c.env.DB.prepare("SELECT slug, title_en, title_bn, body_en, body_bn, updated_at FROM content_pages WHERE slug = ?").bind(c.req.param("slug")).first();
  if (!p) throw new HttpError(404, "not_found");
  cache(c);
  return c.json({ page: p });
});

publicRoutes.get("/faqs", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, question_en, question_bn, answer_en, answer_bn FROM faqs WHERE is_active = 1 ORDER BY display_order",
  ).all();
  cache(c);
  return c.json({ faqs: results });
});

publicRoutes.get("/payment-methods", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT provider, enabled, config FROM payment_gateway_settings").all<{ provider: string; enabled: number; config: string }>();
  const out = results.filter((r) => r.enabled).map((r) => {
    const cfg = jsonParse<Record<string, unknown>>(r.config, {});
    return r.provider === "manual"
      ? { provider: "manual", instructions_en: cfg.instructions_en, instructions_bn: cfg.instructions_bn, accounts: cfg.accounts }
      : { provider: r.provider, available: !!c.env.UDDOKTAPAY_API_KEY };
  });
  return c.json({ methods: out });
});

publicRoutes.post("/contact", async (c) => {
  if (c.env.ENVIRONMENT !== "test") await rateLimit(c.env.DB, `contact:${c.get("ip")}`, 5, 3600);
  const body = await parseJson(c, contactSchema);
  await verifyTurnstile(c.env, body.turnstile_token, c.get("ip"));
  await c.env.DB.prepare("INSERT INTO contact_messages (id, name, email, phone, topic, message) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(newId("ctm"), body.name, body.email, body.phone ?? null, body.topic, body.message).run();
  return c.json({ ok: true }, 201);
});

/** Serves uploaded images from R2. Only image types are ever stored, and nosniff is always set. */
publicRoutes.get("/files/*", async (c) => {
  if (!c.env.UPLOADS) throw new HttpError(404, "not_found");
  const key = c.req.path.replace(/^\/api\/public\/files\//, "");
  if (!/^uploads\/[A-Za-z0-9_-]+\.(png|jpe?g|webp|gif)$/.test(key)) throw new HttpError(404, "not_found");
  const obj = await c.env.UPLOADS.get(key);
  if (!obj) throw new HttpError(404, "not_found");
  return new Response(obj.body, {
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
});
