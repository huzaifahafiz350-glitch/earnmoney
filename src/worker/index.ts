import { Hono } from "hono";
import type { AppEnv, Env } from "./env";
import { auditStmt } from "./lib/audit";
import { HttpError, nowIso } from "./lib/util";
import { requireAdmin } from "./middleware/auth";
import { baseSecurity, maintenanceGate } from "./middleware/security";
import { accountRoutes } from "./routes/account";
import { adRoutes } from "./routes/ads";
import { adminAuthRoutes } from "./routes/admin/auth";
import { adminCatalogRoutes } from "./routes/admin/catalog";
import { adminFinanceRoutes } from "./routes/admin/finance";
import { adminReportRoutes } from "./routes/admin/reports";
import { adminSystemRoutes } from "./routes/admin/system";
import { adminUserRoutes } from "./routes/admin/users";
import { authRoutes } from "./routes/auth";
import { membershipRoutes } from "./routes/memberships";
import { paymentRoutes } from "./routes/payments";
import { publicRoutes } from "./routes/public";
import { supportRoutes } from "./routes/support";
import { walletRoutes } from "./routes/wallet";

export const app = new Hono<AppEnv>().basePath("/api");

app.use("*", baseSecurity);
app.use("*", maintenanceGate);

app.get("/health", async (c) => {
  const r = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({ ok: r?.ok === 1, time: nowIso() });
});

app.route("/public", publicRoutes);
app.route("/auth", authRoutes);
app.route("/account", accountRoutes);
app.route("/memberships", membershipRoutes);
app.route("/payments", paymentRoutes);
app.route("/ads", adRoutes);
app.route("/wallet", walletRoutes);
app.route("/support", supportRoutes);

app.route("/admin/auth", adminAuthRoutes);
const admin = new Hono<AppEnv>();
admin.use("*", requireAdmin);
admin.route("/reports", adminReportRoutes);
admin.route("/users", adminUserRoutes);
admin.route("/", adminCatalogRoutes);
admin.route("/", adminFinanceRoutes);
admin.route("/", adminSystemRoutes);
app.route("/admin", admin);

app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found" } }, 404));

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status as 400);
  }
  console.error("unhandled", err);
  return c.json({ error: { code: "internal_error", message: "Something went wrong. Please try again." } }, 500);
});

/** Housekeeping cron (every 15 minutes): expire memberships, viewing sessions, sessions; end campaigns past end date. */
export async function runMaintenance(env: Env) {
  const now = nowIso();
  const db = env.DB;
  const r = await db.batch([
    db.prepare("UPDATE memberships SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at <= ?").bind(now, now),
    db.prepare("UPDATE ad_view_sessions SET status = 'expired' WHERE status = 'started' AND expires_at <= ?").bind(now),
    db.prepare("UPDATE advertiser_campaigns SET status = 'ended', updated_at = ? WHERE status IN ('active','paused','exhausted') AND end_at IS NOT NULL AND end_at <= ?").bind(now, now),
    db.prepare("DELETE FROM user_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL AND revoked_at <= datetime(?, '-30 days')").bind(now, now),
    db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(Math.floor(Date.now() / 1000) - 7200),
    db.prepare("UPDATE payment_transactions SET status = 'cancelled', updated_at = ? WHERE status = 'initiated' AND created_at <= datetime(?, '-1 day')").bind(now, now),
  ]);
  const summary = { memberships_expired: r[0].meta.changes, sessions_expired: r[1].meta.changes, campaigns_ended: r[2].meta.changes };
  if (summary.memberships_expired || summary.campaigns_ended) {
    await auditStmt(db, { actorType: "system", action: "cron.maintenance", metadata: summary }).run();
  }
  return summary;
}

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runMaintenance(env));
  },
} satisfies ExportedHandler<Env>;
