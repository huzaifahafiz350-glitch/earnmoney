import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { rateLimit } from "../lib/ratelimit";
import { getSetting } from "../lib/settings";
import { HttpError } from "../lib/util";

function hostOf(u: string) {
  try { return new URL(u).host; } catch { return "invalid"; }
}

const WEBHOOK_PREFIXES = ["/api/payments/uddoktapay/webhook", "/api/ads/network-callback"];

export const baseSecurity: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("ip", c.req.header("cf-connecting-ip") ?? c.req.header("x-real-ip") ?? "0.0.0.0");
  const method = c.req.method;
  const path = c.req.path;
  const stateChanging = !["GET", "HEAD", "OPTIONS"].includes(method);

  // CSRF defence: cookies are SameSite, and state-changing requests must be same-origin JSON (or same-origin multipart).
  if (stateChanging && !WEBHOOK_PREFIXES.some((p) => path.startsWith(p))) {
    const origin = c.req.header("origin");
    const host = new URL(c.req.url).host;
    const allowed = new Set([host]);
    if (c.env.APP_URL) {
      try { allowed.add(new URL(c.env.APP_URL).host); } catch { /* ignore */ }
    }
    if (origin && !allowed.has(hostOf(origin))) throw new HttpError(403, "bad_origin", "Cross-site request blocked");
    if (!origin && c.req.header("x-requested-with") !== "fetch") throw new HttpError(403, "bad_origin", "Missing origin");
    const ct = (c.req.header("content-type") ?? "").toLowerCase();
    const hasBody = ct !== "" || (c.req.header("content-length") ?? "0") !== "0";
    if (hasBody && !ct.startsWith("application/json") && !ct.startsWith("multipart/form-data")) {
      throw new HttpError(415, "unsupported_media_type", "Requests must be JSON");
    }
  }

  // Global per-IP API rate limit (cheap fixed window).
  if (c.env.ENVIRONMENT !== "test") {
    const security = await getSetting(c.env.DB, "security");
    await rateLimit(c.env.DB, `api:${c.get("ip")}`, security.rate_limit_api_per_minute, 60);
  }

  await next();

  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Frame-Options", "DENY");
  if (!c.res.headers.get("Cache-Control")) c.header("Cache-Control", "no-store");
};

/** Blocks customer-facing writes while maintenance mode is on. Admin routes and public reads stay available. */
export const maintenanceGate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const p = c.req.path;
  if (p.startsWith("/api/admin") || p.startsWith("/api/public") || p.startsWith("/api/payments/uddoktapay/webhook")) return next();
  const m = await getSetting(c.env.DB, "maintenance");
  if (m.enabled) throw new HttpError(503, "maintenance", m.message_en || "Maintenance in progress", { message_bn: m.message_bn });
  return next();
};
