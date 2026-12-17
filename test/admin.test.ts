import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { activeMembership, adminCookie, api, fundedAd, registerUser, watchAd } from "./helpers";
import { runMaintenance } from "../src/worker/index";

describe("admin authentication & roles", () => {
  it("setup only works once and needs the secret token", async () => {
    await adminCookie();
    const again = await api("/admin/auth/setup", { body: { setup_token: "test-setup-token-123", email: "x@example.com", full_name: "Xy", password: "Passw0rd99" } });
    expect(again.status).toBe(409);
    const wrong = await api("/admin/auth/setup", { body: { setup_token: "nope", email: "x@example.com", full_name: "Xy", password: "Passw0rd99" } });
    expect(wrong.status).toBe(403);
  });

  it("customer sessions cannot reach the admin API", async () => {
    const u = await registerUser();
    expect((await api("/admin/users", { cookie: u.cookie })).status).toBe(401);
  });

  it("moderators have limited permissions", async () => {
    const mod = await adminCookie("moderator");
    expect((await api("/admin/users", { cookie: mod })).status).toBe(200);
    expect((await api("/admin/support", { cookie: mod })).status).toBe(200);
    expect((await api("/admin/packages", { cookie: mod })).status).toBe(403);
    expect((await api("/admin/withdrawals/x/paid", { cookie: mod, body: { payout_reference: "ABCDEF12", confirm: true } })).status).toBe(403);
    expect((await api("/admin/users/x/adjust", { cookie: mod, body: {}, headers: { "idempotency-key": "abcdefgh1" } })).status).toBe(403);
    expect((await api("/admin/settings/site", { method: "PUT", cookie: mod, body: {} })).status).toBe(403);
  });

  it("admins cannot manage admin accounts or security settings", async () => {
    const adm = await adminCookie("admin");
    expect((await api("/admin/admins", { cookie: adm })).status).toBe(403);
    expect((await api("/admin/settings/security", { method: "PUT", cookie: adm, body: { turnstile_enabled: false, rate_limit_auth_per_minute: 10, rate_limit_api_per_minute: 120 } })).status).toBe(403);
  });
});

describe("dynamic settings & content", () => {
  it("settings are validated, persisted and public ones are exposed", async () => {
    const admin = await adminCookie();
    const cur = await api("/admin/settings", { cookie: admin });
    const site = { ...cur.body.settings.site, name: "Persisted Name", primary_color: "#123456" };
    expect((await api("/admin/settings/site", { method: "PUT", cookie: admin, body: { ...site, primary_color: "red" } })).status).toBe(422);
    expect((await api("/admin/settings/site", { method: "PUT", cookie: admin, body: site })).status).toBe(200);
    const pub = await api("/public/bootstrap");
    expect(pub.body.settings.site.name).toBe("Persisted Name");
    expect(pub.body.settings.rewards).toBeUndefined(); // private settings stay private
    const audit = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'settings.update' AND target_id = 'site'").first<{ n: number }>();
    expect(audit?.n).toBeGreaterThan(0);
  });

  it("package CRUD changes what customers see, without altering existing memberships", async () => {
    const admin = await adminCookie();
    const user = await registerUser();
    await activeMembership(user, admin, "pkg_standard");
    const pkgs = (await api("/admin/packages", { cookie: admin })).body.packages;
    const std = pkgs.find((p: any) => p.id === "pkg_standard");
    const upd = await api("/admin/packages/pkg_standard", { method: "PUT", cookie: admin, body: { ...std, price: 79900, daily_ad_limit: 8, reward_eligible: true, is_active: true } });
    expect(upd.status).toBe(200);
    const pub = await api("/public/packages");
    expect(pub.body.packages.find((p: any) => p.id === "pkg_standard").price).toBe(79900);
    const m = await api("/memberships", { cookie: user.cookie });
    expect(m.body.current).toMatchObject({ daily_ad_limit: 5 });
    const created = await api("/admin/packages", { cookie: admin, body: { name: "Trial", name_bn: "", description: "", description_bn: "", price: 9900, duration_days: 7, daily_ad_limit: 2, reward_eligible: true, is_active: false, display_order: 9 } });
    expect(created.status).toBe(201);
    expect((await api("/public/packages")).body.packages.some((p: any) => p.id === created.body.id)).toBe(false);
    expect((await api(`/admin/packages/${created.body.id}`, { method: "DELETE", cookie: admin })).status).toBe(200);
  });

  it("content pages are editable and served publicly", async () => {
    const admin = await adminCookie();
    const r = await api("/admin/pages/about", { method: "PUT", cookie: admin, body: { title_en: "About", title_bn: "সম্পর্কে", body_en: "Updated body", body_bn: "নতুন" } });
    expect(r.status).toBe(200);
    expect((await api("/public/pages/about")).body.page.body_en).toBe("Updated body");
  });

  it("refuses secrets pasted into gateway config", async () => {
    const admin = await adminCookie();
    const r = await api("/admin/gateways", { method: "PUT", cookie: admin, body: { provider: "manual", enabled: true, mode: "live", config: { instructions_en: "my api_key is 123", instructions_bn: "", accounts: [] } } });
    expect(r.status).toBe(422);
  });
});

describe("reports", () => {
  it("separates membership revenue from verified ad revenue", async () => {
    const admin = await adminCookie();
    const before = (await api("/admin/reports/dashboard", { cookie: admin })).body;
    const user = await registerUser();
    await activeMembership(user, admin); // +29900 membership
    const { adId } = await fundedAd(admin, { gross: 100000, feeBps: 2000 }); // +20000 ad revenue
    await watchAd(user, adId);
    const after = (await api("/admin/reports/dashboard", { cookie: admin })).body;
    expect(after.membership_sales - before.membership_sales).toBe(29900);
    expect(after.verified_ad_revenue - before.verified_ad_revenue).toBe(20000);
    expect(after.profit.revenue - before.profit.revenue).toBe(49900);
    expect(after.rewards_pending - before.rewards_pending).toBe(500);
    const analytics = await api("/admin/reports/analytics?granularity=day", { cookie: admin });
    expect(analytics.status).toBe(200);
    expect(Array.isArray(analytics.body.series)).toBe(true);
  });

  it("expenses reduce profit", async () => {
    const admin = await adminCookie();
    const before = (await api("/admin/reports/dashboard", { cookie: admin })).body;
    const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
    expect((await api("/admin/expenses", { cookie: admin, body: { category: "hosting", amount: 5000, incurred_on: today, description: "Cloudflare plan" } })).status).toBe(201);
    const after = (await api("/admin/reports/dashboard", { cookie: admin })).body;
    expect(before.profit.net - after.profit.net).toBe(5000);
  });
});

describe("support & notifications", () => {
  it("ticket round trip notifies the customer", async () => {
    const admin = await adminCookie();
    const u = await registerUser();
    const t = await api("/support/tickets", { cookie: u.cookie, body: { category: "payment", subject: "Payment pending", message: "My payment is still pending" } });
    expect(t.status).toBe(201);
    expect((await api(`/admin/support/${t.body.id}/reply`, { cookie: admin, body: { message: "We are checking it now." } })).status).toBe(200);
    const d = await api(`/support/tickets/${t.body.id}`, { cookie: u.cookie });
    expect(d.body.messages).toHaveLength(2);
    expect(d.body.ticket.status).toBe("answered");
    const n = await api("/account/notifications", { cookie: u.cookie });
    expect(n.body.unread).toBeGreaterThan(0);
    const other = await registerUser();
    expect((await api(`/support/tickets/${t.body.id}`, { cookie: other.cookie })).status).toBe(404);
  });

  it("broadcast notifications reach every customer", async () => {
    const admin = await adminCookie();
    const u = await registerUser();
    await api("/admin/notifications", { cookie: admin, body: { title: "Maintenance tonight", body: "Short downtime at 2am", kind: "info" } });
    const n = await api("/account/notifications", { cookie: u.cookie });
    expect(n.body.notifications.some((x: any) => x.title === "Maintenance tonight")).toBe(true);
  });
});

describe("maintenance & cron", () => {
  it("expires memberships past their end date and keeps financial history", async () => {
    const admin = await adminCookie();
    const u = await registerUser();
    await activeMembership(u, admin);
    await env.DB.prepare("UPDATE memberships SET expires_at = '2000-01-01T00:00:00.000Z' WHERE user_id = ?").bind(u.id).run();
    await runMaintenance(env as any);
    const m = await api("/memberships", { cookie: u.cookie });
    expect(m.body.current).toBeNull();
    expect(m.body.history[0].status).toBe("expired");
  });

  it("maintenance mode blocks customer API but not admin", async () => {
    const admin = await adminCookie();
    const u = await registerUser();
    await env.DB.prepare("UPDATE website_settings SET value = json_set(value, '$.enabled', json('true')) WHERE key = 'maintenance'").run();
    try {
      expect((await api("/wallet", { cookie: u.cookie })).status).toBe(503);
      expect((await api("/admin/users", { cookie: admin })).status).toBe(200);
    } finally {
      await env.DB.prepare("UPDATE website_settings SET value = json_set(value, '$.enabled', json('false')) WHERE key = 'maintenance'").run();
    }
  });
});
