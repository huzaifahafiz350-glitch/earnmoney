import type { Env } from "../env";
import { getSetting } from "./settings";
import { HttpError } from "./util";

/**
 * Verifies a Cloudflare Turnstile token server-side.
 * Production fails closed if the secret is missing. Development/test skip verification when no secret is set.
 */
export async function verifyTurnstile(env: Env, token: string | undefined, ip: string) {
  const security = await getSetting(env.DB, "security");
  if (!security.turnstile_enabled) return;
  if (!env.TURNSTILE_SECRET_KEY) {
    if (env.ENVIRONMENT === "production") throw new HttpError(503, "turnstile_unconfigured", "Bot protection is not configured");
    return;
  }
  if (!token) throw new HttpError(400, "turnstile_required", "Please complete the security check");
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET_KEY);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  form.append("idempotency_key", crypto.randomUUID());
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const data = (await res.json()) as { success: boolean };
  if (!data.success) throw new HttpError(400, "turnstile_failed", "Security check failed. Please try again.");
}
