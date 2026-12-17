import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { dhakaDate, nowIso } from "../../lib/util";
import { can } from "../../middleware/auth";

export const adminReportRoutes = new Hono<AppEnv>();

/** created_at (UTC) → Asia/Dhaka calendar day */
const DAY = (col: string) => `substr(datetime(${col}, '+6 hours'), 1, 10)`;

function range(c: { req: { query: (k: string) => string | undefined } }) {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("to") ?? "") ? c.req.query("to")! : dhakaDate();
  const fromQ = c.req.query("from");
  const from = /^\d{4}-\d{2}-\d{2}$/.test(fromQ ?? "") ? fromQ! : new Date(Date.parse(to) - 29 * 86400000).toISOString().slice(0, 10);
  const g = c.req.query("granularity");
  const bucket = g === "month" ? 7 : g === "week" ? -1 : 10;
  return { from, to, bucket };
}

function bucketExpr(dayExpr: string, bucket: number) {
  if (bucket === -1) return `date(${dayExpr}, 'weekday 6', '-6 days')`; // weeks start Saturday (BD work week)
  return `substr(${dayExpr}, 1, ${bucket})`;
}

adminReportRoutes.get("/dashboard", can("dashboard.view"), async (c) => {
  const db = c.env.DB;
  const { from, to } = range(c);
  const now = nowIso();
  const inRange = (col: string) => `${DAY(col)} BETWEEN '${from}' AND '${to}'`;
  const q = <T>(sql: string) => db.prepare(sql).first<T>();
  const [users, memberships, revenue, rewards, withdrawals, budget, expenses, fraud, tickets, pendingPayments] = await Promise.all([
    q<{ total: number; active: number; suspended: number; new_in_range: number }>(
      `SELECT COUNT(*) AS total, SUM(status='active') AS active, SUM(status='suspended') AS suspended, SUM(${inRange("created_at")}) AS new_in_range FROM users`),
    db.prepare("SELECT COUNT(DISTINCT user_id) AS active FROM memberships WHERE status = 'active' AND starts_at <= ? AND expires_at > ?").bind(now, now).first<{ active: number }>(),
    q<{ membership_sales: number; membership_refunds: number; ad_revenue: number; advertiser_gross: number; business_funded: number }>(`
      SELECT
        (SELECT COALESCE(SUM(amount),0) FROM wallet_transactions WHERE txn_type = 'membership_payment' AND ${inRange("created_at")}) AS membership_sales,
        (SELECT COALESCE(SUM(amount),0) FROM wallet_transactions WHERE txn_type = 'membership_refund' AND ${inRange("created_at")}) AS membership_refunds,
        (SELECT COALESCE(SUM(platform_fee),0) FROM campaign_fundings WHERE ${inRange("created_at")}) AS ad_revenue,
        (SELECT COALESCE(SUM(gross_amount),0) FROM campaign_fundings WHERE source = 'advertiser' AND ${inRange("created_at")}) AS advertiser_gross,
        (SELECT COALESCE(SUM(gross_amount),0) FROM campaign_fundings WHERE source = 'business_funds' AND ${inRange("created_at")}) AS business_funded`),
    q<{ credited: number; pending: number; pending_count: number; rejected: number }>(`
      SELECT COALESCE(SUM(CASE WHEN status='credited' AND ${inRange("updated_at")} THEN amount END),0) AS credited,
             COALESCE(SUM(CASE WHEN status IN ('pending','approved') THEN amount END),0) AS pending,
             SUM(status IN ('pending','approved')) AS pending_count,
             COALESCE(SUM(CASE WHEN status='rejected' AND ${inRange("updated_at")} THEN amount END),0) AS rejected
      FROM reward_transactions`),
    q<{ requests: number; open_count: number; open_amount: number; paid: number }>(`
      SELECT SUM(${inRange("created_at")}) AS requests, SUM(status IN ('pending','approved','processing')) AS open_count,
             COALESCE(SUM(CASE WHEN status IN ('pending','approved','processing') THEN amount END),0) AS open_amount,
             COALESCE(SUM(CASE WHEN status='paid' AND ${inRange("paid_at")} THEN amount END),0) AS paid
      FROM withdrawal_requests`),
    q<{ available: number; active_campaigns: number }>(
      "SELECT COALESCE(SUM(budget_funded - budget_spent),0) AS available, SUM(status='active') AS active_campaigns FROM advertiser_campaigns WHERE status IN ('active','paused','draft')"),
    q<{ business: number; adjustments: number }>(`
      SELECT (SELECT COALESCE(SUM(amount),0) FROM business_expenses WHERE incurred_on BETWEEN '${from}' AND '${to}') AS business,
             (SELECT COALESCE(SUM(e.debit) - SUM(e.credit),0) FROM ledger_entries e WHERE e.account_id = 'sys:adjustment_expense' AND ${inRange("e.created_at")}) AS adjustments`),
    q<{ open: number }>("SELECT COUNT(*) AS open FROM fraud_events WHERE status = 'open'"),
    q<{ open: number }>("SELECT COUNT(*) AS open FROM support_tickets WHERE status IN ('open','awaiting_customer')"),
    q<{ n: number }>("SELECT COUNT(*) AS n FROM payment_transactions WHERE provider = 'manual' AND status = 'pending'"),
  ]);
  const membershipNet = (revenue?.membership_sales ?? 0) - (revenue?.membership_refunds ?? 0);
  const totalRevenue = membershipNet + (revenue?.ad_revenue ?? 0);
  const totalExpenses = (expenses?.business ?? 0) + Math.max(0, expenses?.adjustments ?? 0);
  return c.json({
    range: { from, to },
    users: { total: users?.total ?? 0, active: users?.active ?? 0, suspended: users?.suspended ?? 0, new_in_range: users?.new_in_range ?? 0 },
    active_memberships: memberships?.active ?? 0,
    membership_sales: revenue?.membership_sales ?? 0,
    membership_refunds: revenue?.membership_refunds ?? 0,
    verified_ad_revenue: revenue?.ad_revenue ?? 0,
    advertiser_funding_gross: revenue?.advertiser_gross ?? 0,
    business_funded_budgets: revenue?.business_funded ?? 0,
    rewards_credited: rewards?.credited ?? 0,
    rewards_pending: rewards?.pending ?? 0,
    rewards_pending_count: rewards?.pending_count ?? 0,
    withdrawals: { requests: withdrawals?.requests ?? 0, open_count: withdrawals?.open_count ?? 0, open_amount: withdrawals?.open_amount ?? 0, paid: withdrawals?.paid ?? 0 },
    available_campaign_budget: budget?.available ?? 0,
    active_campaigns: budget?.active_campaigns ?? 0,
    business_expenses: expenses?.business ?? 0,
    adjustment_expense: expenses?.adjustments ?? 0,
    profit: {
      // Reward budgets are advertiser money held for members (a liability), so they are neither revenue nor expense here.
      revenue: totalRevenue, expenses: totalExpenses, net: totalRevenue - totalExpenses,
      note: "Net = (membership sales − refunds) + platform share of verified advertiser funding − business expenses − manual adjustments. Membership fees are never counted as advertising revenue.",
    },
    alerts: {
      open_fraud_events: fraud?.open ?? 0, open_tickets: tickets?.open ?? 0, manual_payments_to_verify: pendingPayments?.n ?? 0,
      business_funding_warning: (revenue?.business_funded ?? 0) > 0 && (revenue?.business_funded ?? 0) > (revenue?.advertiser_gross ?? 0),
    },
  });
});

adminReportRoutes.get("/analytics", can("reports.view"), async (c) => {
  const db = c.env.DB;
  const { from, to, bucket } = range(c);
  const b = (col: string) => bucketExpr(DAY(col), bucket);
  const series = (sql: string) => db.prepare(sql).bind(from, to).all<{ period: string; value: number }>();
  const [signups, membership, adRevenue, rewards, withdrawals, completions] = await Promise.all([
    series(`SELECT ${b("created_at")} AS period, COUNT(*) AS value FROM users WHERE ${DAY("created_at")} BETWEEN ? AND ? GROUP BY period ORDER BY period`),
    series(`SELECT ${b("created_at")} AS period, SUM(amount) AS value FROM wallet_transactions WHERE txn_type = 'membership_payment' AND ${DAY("created_at")} BETWEEN ? AND ? GROUP BY period ORDER BY period`),
    series(`SELECT ${b("created_at")} AS period, SUM(platform_fee) AS value FROM campaign_fundings WHERE ${DAY("created_at")} BETWEEN ? AND ? GROUP BY period ORDER BY period`),
    series(`SELECT ${b("created_at")} AS period, SUM(amount) AS value FROM wallet_transactions WHERE txn_type = 'ad_reward_credit' AND ${DAY("created_at")} BETWEEN ? AND ? GROUP BY period ORDER BY period`),
    series(`SELECT ${b("created_at")} AS period, SUM(amount) AS value FROM wallet_transactions WHERE txn_type = 'withdrawal_payout' AND ${DAY("created_at")} BETWEEN ? AND ? GROUP BY period ORDER BY period`),
    series(`SELECT ${bucketExpr("view_date", bucket)} AS period, COUNT(*) AS value FROM ad_completions WHERE view_date BETWEEN ? AND ? GROUP BY period ORDER BY period`),
  ]);
  const periods = new Set<string>();
  const maps = { signups, membership, adRevenue, rewards, withdrawals, completions };
  const byKey: Record<string, Map<string, number>> = {};
  for (const [k, v] of Object.entries(maps)) {
    byKey[k] = new Map(v.results.map((r) => [r.period, r.value]));
    v.results.forEach((r) => periods.add(r.period));
  }
  const rows = [...periods].sort().map((p) => ({
    period: p, signups: byKey.signups.get(p) ?? 0, membership_revenue: byKey.membership.get(p) ?? 0, ad_revenue: byKey.adRevenue.get(p) ?? 0,
    rewards_credited: byKey.rewards.get(p) ?? 0, withdrawals_paid: byKey.withdrawals.get(p) ?? 0, ad_completions: byKey.completions.get(p) ?? 0,
  }));
  const campaigns = await db.prepare(
    `SELECT c.id, c.title, c.advertiser_name, c.status, c.budget_funded, c.budget_spent, c.budget_funded - c.budget_spent AS remaining,
       (SELECT COUNT(*) FROM reward_transactions r WHERE r.campaign_id = c.id) AS completions,
       (SELECT COALESCE(SUM(amount),0) FROM reward_transactions r WHERE r.campaign_id = c.id AND r.status = 'credited') AS credited
     FROM advertiser_campaigns c ORDER BY c.created_at DESC LIMIT 50`,
  ).all();
  return c.json({ range: { from, to }, series: rows, campaigns: campaigns.results });
});
