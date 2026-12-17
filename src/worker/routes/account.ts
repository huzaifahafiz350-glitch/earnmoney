import { Hono } from "hono";
import type { AppEnv } from "../env";
import { currentMembership } from "../lib/membership";
import { dhakaDate, nowIso } from "../lib/util";
import { requireUser } from "../middleware/auth";

export const accountRoutes = new Hono<AppEnv>();
accountRoutes.use("*", requireUser);

accountRoutes.get("/dashboard", async (c) => {
  const u = c.get("user")!;
  const db = c.env.DB;
  const today = dhakaDate();
  const [wallet, membership, usage, todayEarned, recent, withdrawals, notifications, chart] = await Promise.all([
    db.prepare("SELECT available, pending, reserved, total_earned, total_withdrawn FROM wallets WHERE user_id = ?").bind(u.id).first(),
    currentMembership(db, u.id),
    db.prepare("SELECT completed, reward_total FROM user_daily_ad_usage WHERE user_id = ? AND view_date = ?").bind(u.id, today).first<{ completed: number; reward_total: number }>(),
    db.prepare(
      `SELECT COALESCE(SUM(r.amount),0) AS amt FROM reward_transactions r JOIN ad_completions cp ON cp.id = r.completion_id
       WHERE r.user_id = ? AND cp.view_date = ? AND r.status = 'credited'`,
    ).bind(u.id, today).first<{ amt: number }>(),
    db.prepare("SELECT id, txn_type, amount, description, created_at FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 8").bind(u.id).all(),
    db.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status IN ('pending','approved','processing') THEN amount END),0) AS in_progress,
              COALESCE(SUM(CASE WHEN status = 'paid' THEN amount END),0) AS paid FROM withdrawal_requests WHERE user_id = ?`,
    ).bind(u.id).first(),
    db.prepare(
      `SELECT n.id, n.title, n.body, n.kind, n.link, n.created_at,
              CASE WHEN n.user_id IS NULL THEN (SELECT read_at FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = ?) ELSE n.read_at END AS read_at
       FROM notifications n WHERE n.user_id = ? OR n.user_id IS NULL ORDER BY n.created_at DESC LIMIT 5`,
    ).bind(u.id, u.id).all(),
    db.prepare(
      `SELECT cp.view_date AS day, COALESCE(SUM(CASE WHEN r.status = 'credited' THEN r.amount END),0) AS credited,
              COALESCE(SUM(CASE WHEN r.status IN ('pending','approved') THEN r.amount END),0) AS pending
       FROM reward_transactions r JOIN ad_completions cp ON cp.id = r.completion_id
       WHERE r.user_id = ? AND cp.view_date >= date(?, '-13 days') GROUP BY cp.view_date ORDER BY cp.view_date`,
    ).bind(u.id, today).all(),
  ]);
  return c.json({
    user: { full_name: u.full_name, user_code: u.user_code },
    wallet,
    membership,
    today: { date: today, completed: usage?.completed ?? 0, limit: membership?.daily_ad_limit ?? 0, earned: todayEarned?.amt ?? 0 },
    recent_transactions: recent.results,
    withdrawals,
    notifications: notifications.results,
    earnings_chart: chart.results,
  });
});

accountRoutes.get("/notifications", async (c) => {
  const u = c.get("user")!;
  const { results } = await c.env.DB.prepare(
    `SELECT n.id, n.title, n.body, n.kind, n.link, n.created_at,
            CASE WHEN n.user_id IS NULL THEN (SELECT read_at FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = ?) ELSE n.read_at END AS read_at
     FROM notifications n WHERE n.user_id = ? OR n.user_id IS NULL ORDER BY n.created_at DESC LIMIT 100`,
  ).bind(u.id, u.id).all();
  return c.json({ notifications: results, unread: results.filter((n) => !n.read_at).length });
});

accountRoutes.post("/notifications/read-all", async (c) => {
  const u = c.get("user")!;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(nowIso(), u.id),
    c.env.DB.prepare(
      `INSERT OR IGNORE INTO notification_reads (notification_id, user_id) SELECT id, ? FROM notifications WHERE user_id IS NULL`,
    ).bind(u.id),
  ]);
  return c.json({ ok: true });
});
