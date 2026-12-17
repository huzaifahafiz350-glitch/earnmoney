import { newId } from "./util";

export function fraudStmt(
  db: D1Database,
  e: { userId: string | null; type: string; severity: "low" | "medium" | "high"; details?: Record<string, unknown>; ip?: string | null },
) {
  return db
    .prepare("INSERT INTO fraud_events (id, user_id, event_type, severity, details, ip) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(newId("frd"), e.userId, e.type, e.severity, JSON.stringify(e.details ?? {}), e.ip ?? null);
}

/** Signals checked before a reward may be auto-approved. Any hit sends the reward to manual review. */
export async function rewardRiskSignals(db: D1Database, userId: string, ip: string, viewDate: string, maxPerIp: number) {
  const signals: string[] = [];
  const ipCount = await db
    .prepare("SELECT COUNT(*) AS n FROM ad_view_sessions WHERE ip = ? AND view_date = ? AND status = 'completed'")
    .bind(ip, viewDate)
    .first<{ n: number }>();
  if ((ipCount?.n ?? 0) >= maxPerIp) signals.push("ip_volume");
  const accountsOnIp = await db
    .prepare("SELECT COUNT(DISTINCT user_id) AS n FROM ad_view_sessions WHERE ip = ? AND view_date = ?")
    .bind(ip, viewDate)
    .first<{ n: number }>();
  if ((accountsOnIp?.n ?? 0) > 3) signals.push("shared_ip_accounts");
  const openFraud = await db
    .prepare("SELECT COUNT(*) AS n FROM fraud_events WHERE user_id = ? AND status = 'open' AND severity IN ('medium','high')")
    .bind(userId)
    .first<{ n: number }>();
  if ((openFraud?.n ?? 0) > 0) signals.push("open_fraud_events");
  return signals;
}
