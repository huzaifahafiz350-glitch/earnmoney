import type { Env } from "../env";

/**
 * Outbound email/SMS. Drivers:
 *  - email: Resend-compatible HTTP API when EMAIL_API_KEY is set
 *  - sms:   generic BD SMS gateway (form POST: api_key, senderid, number, message) when SMS_API_URL is set
 * In development/test, when no provider is configured, messages are logged instead of sent.
 * Returns true if handed to a provider.
 */
export async function sendEmail(env: Env, to: string, subject: string, text: string): Promise<boolean> {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) {
    if (env.ENVIRONMENT !== "production") console.log(`[email:dev] to=${to} subject=${subject}\n${text}`);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.EMAIL_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
  });
  if (!res.ok) console.error("email send failed", res.status);
  return res.ok;
}

export async function sendSms(env: Env, to: string, message: string): Promise<boolean> {
  if (!env.SMS_API_URL || !env.SMS_API_KEY) {
    if (env.ENVIRONMENT !== "production") console.log(`[sms:dev] to=${to} ${message}`);
    return false;
  }
  const body = new URLSearchParams({ api_key: env.SMS_API_KEY, senderid: env.SMS_SENDER_ID ?? "", number: "88" + to, message });
  const res = await fetch(env.SMS_API_URL, { method: "POST", body });
  if (!res.ok) console.error("sms send failed", res.status);
  return res.ok;
}

export function notifyUserStmt(db: D1Database, userId: string, title: string, body: string, kind: "info" | "success" | "warning" | "alert" = "info", link?: string) {
  return db
    .prepare("INSERT INTO notifications (id, user_id, title, body, kind, link, created_by) VALUES (?, ?, ?, ?, ?, ?, 'system')")
    .bind(`ntf_${crypto.randomUUID().replace(/-/g, "")}`, userId, title, body, kind, link ?? null);
}
