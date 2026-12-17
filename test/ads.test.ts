import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "../src/worker/lib/crypto";
import { activeMembership, adminCookie, api, fundedAd, registerUser, setSetting, simulateWatched, watchAd } from "./helpers";

async function memberWithAd(opts: Parameters<typeof fundedAd>[1] = {}) {
  const admin = await adminCookie();
  const user = await registerUser();
  await activeMembership(user, admin);
  const ad = await fundedAd(admin, opts);
  return { admin, user, ...ad };
}

describe("advertisement eligibility", () => {
  it("requires an active, verified membership", async () => {
    const admin = await adminCookie();
    const user = await registerUser();
    const { adId } = await fundedAd(admin);
    const r = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {} });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("no_active_membership");
  });

  it("refuses ads whose campaign is not funded/active", async () => {
    const admin = await adminCookie();
    const camp = await api("/admin/campaigns", { cookie: admin, body: { advertiser_name: "Nofund", title: "Unfunded", description: "", platform_fee_bps: 0 } });
    const act = await api(`/admin/campaigns/${camp.body.id}/status`, { cookie: admin, body: { status: "active" } });
    expect(act.status).toBe(409);
    expect(act.body.error.code).toBe("unfunded");
  });

  it("lists available ads with daily progress", async () => {
    const { user, adId } = await memberWithAd();
    const r = await api("/ads", { cookie: user.cookie });
    expect(r.body.today).toMatchObject({ completed: 0, limit: 5 });
    expect(r.body.ads.find((a: any) => a.id === adId)).toMatchObject({ available: true, reward_amount: 500 });
  });
});

describe("advertisement completion & rewards", () => {
  it("records a pending reward funded from the campaign budget", async () => {
    const { user, adId, campaignId } = await memberWithAd({ gross: 100000, feeBps: 3000, reward: 500 });
    const r = await watchAd(user, adId);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ amount: 500, status: "pending" });
    const w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet).toMatchObject({ pending: 500, available: 0 });
    const c = await env.DB.prepare("SELECT budget_funded, budget_spent FROM advertiser_campaigns WHERE id = ?").bind(campaignId).first();
    // 30% platform fee on ৳1000 → ৳700 reward budget
    expect(c).toMatchObject({ budget_funded: 70000, budget_spent: 500 });
  });

  it("never rewards based on a browser timer: too-early completion is refused", async () => {
    const { user, adId } = await memberWithAd();
    const s = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {} });
    const r = await api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: s.body.token } });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("too_early");
  });

  it("requires server-recorded presence heartbeats", async () => {
    const { user, adId } = await memberWithAd();
    const s = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {} });
    await simulateWatched(s.body.session_id, 60, 0);
    const r = await api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: s.body.token } });
    expect(r.body.error.code).toBe("presence_not_verified");
    const f = await env.DB.prepare("SELECT COUNT(*) AS n FROM fraud_events WHERE user_id = ?").bind(user.id).first<{ n: number }>();
    expect(f?.n).toBe(1);
  });

  it("rejects a wrong session token and replays of a completed session", async () => {
    const { user, adId } = await memberWithAd();
    const s = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {} });
    await simulateWatched(s.body.session_id);
    const forged = await api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: "x".repeat(43) } });
    expect(forged.status).toBe(404);
    const ok = await api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: s.body.token } });
    expect(ok.status).toBe(200);
    const replay = await api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: s.body.token } });
    expect(replay.status).toBe(409);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM reward_transactions WHERE user_id = ?").bind(user.id).first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("prevents concurrent duplicate claims of one session", async () => {
    const { user, adId } = await memberWithAd();
    const s = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {} });
    await simulateWatched(s.body.session_id);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: s.body.token } })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet.pending).toBe(500);
  });

  it("enforces one completion per ad per day", async () => {
    const { user, adId } = await memberWithAd();
    expect((await watchAd(user, adId)).status).toBe(200);
    const again = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {} });
    expect(again.body.error.code).toBe("already_completed_today");
  });

  it("enforces the membership's daily ad limit across ads", async () => {
    const admin = await adminCookie();
    const user = await registerUser();
    await activeMembership(user, admin); // Basic: 5/day
    const ads = [];
    for (let i = 0; i < 6; i++) ads.push((await fundedAd(admin, { reward: 100 })).adId);
    for (let i = 0; i < 5; i++) expect((await watchAd(user, ads[i])).status).toBe(200);
    const sixth = await api(`/ads/${ads[5]}/start`, { cookie: user.cookie, body: {} });
    expect(sixth.body.error.code).toBe("daily_limit_reached");
  });

  it("enforces the max daily reward cap", async () => {
    await setSetting("rewards", { max_daily_reward: 700 });
    try {
      const admin = await adminCookie();
      const user = await registerUser();
      await activeMembership(user, admin);
      const a = await fundedAd(admin, { reward: 500 });
      const b = await fundedAd(admin, { reward: 500 });
      expect((await watchAd(user, a.adId)).status).toBe(200);
      const r = await watchAd(user, b.adId);
      expect(r.body.error.code).toBe("daily_reward_cap_reached");
    } finally {
      await setSetting("rewards", { max_daily_reward: 10000 });
    }
  });

  it("stops the campaign when the budget is exhausted", async () => {
    const admin = await adminCookie();
    // ৳10 gross, 0% fee → 1000 poisha budget, reward 500 → exactly 2 rewards
    const { adId, campaignId } = await fundedAd(admin, { gross: 1000, feeBps: 0, reward: 500 });
    const users = [await registerUser(), await registerUser(), await registerUser()];
    for (const u of users) await activeMembership(u, admin);
    expect((await watchAd(users[0], adId)).status).toBe(200);
    expect((await watchAd(users[1], adId)).status).toBe(200);
    const camp = await env.DB.prepare("SELECT status, budget_spent, budget_funded FROM advertiser_campaigns WHERE id = ?").bind(campaignId).first();
    expect(camp).toMatchObject({ status: "exhausted", budget_spent: 1000, budget_funded: 1000 });
    const third = await api(`/ads/${adId}/start`, { cookie: users[2].cookie, body: {} });
    expect(third.status).toBe(409);
  });

  it("budget can't be overdrawn even when sessions were started before exhaustion", async () => {
    const admin = await adminCookie();
    const { adId } = await fundedAd(admin, { gross: 500, feeBps: 0, reward: 500 });
    const a = await registerUser(); const b = await registerUser();
    await activeMembership(a, admin); await activeMembership(b, admin);
    const sa = await api(`/ads/${adId}/start`, { cookie: a.cookie, body: {} });
    const sb = await api(`/ads/${adId}/start`, { cookie: b.cookie, body: {} });
    await simulateWatched(sa.body.session_id); await simulateWatched(sb.body.session_id);
    const ra = await api(`/ads/sessions/${sa.body.session_id}/complete`, { cookie: a.cookie, body: { token: sa.body.token } });
    const rb = await api(`/ads/sessions/${sb.body.session_id}/complete`, { cookie: b.cookie, body: { token: sb.body.token } });
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
  });
});

describe("reward review", () => {
  it("approval credits available balance; rejection returns money to the campaign budget", async () => {
    const { admin, user, adId, campaignId } = await memberWithAd();
    const r1 = await watchAd(user, adId);
    const ok = await api(`/admin/rewards/${r1.body.reward_id}/approve`, { cookie: admin, body: {} });
    expect(ok.status).toBe(200);
    let w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet).toMatchObject({ available: 500, pending: 0, total_earned: 500 });
    expect((await api(`/admin/rewards/${r1.body.reward_id}/approve`, { cookie: admin, body: {} })).status).toBe(409);

    const second = await fundedAd(admin);
    const r2 = await watchAd(user, second.adId);
    const before = await env.DB.prepare("SELECT budget_spent FROM advertiser_campaigns WHERE id = ?").bind(second.campaignId).first<{ budget_spent: number }>();
    const rej = await api(`/admin/rewards/${r2.body.reward_id}/reject`, { cookie: admin, body: { reason: "Suspicious pattern" } });
    expect(rej.status).toBe(200);
    const after = await env.DB.prepare("SELECT budget_spent FROM advertiser_campaigns WHERE id = ?").bind(second.campaignId).first<{ budget_spent: number }>();
    expect(before!.budget_spent - after!.budget_spent).toBe(500);
    w = await api("/wallet", { cookie: user.cookie });
    expect(w.body.wallet).toMatchObject({ available: 500, pending: 0 });
    expect(campaignId).toBeTruthy();
  });

  it("auto mode credits immediately when there are no risk signals", async () => {
    await setSetting("rewards", { approval_mode: "auto" });
    try {
      const { user, adId } = await memberWithAd();
      const r = await watchAd(user, adId, "203.0.113.77");
      expect(r.body.status).toBe("credited");
      const w = await api("/wallet", { cookie: user.cookie });
      expect(w.body.wallet.available).toBe(500);
    } finally {
      await setSetting("rewards", { approval_mode: "manual" });
    }
  });

  it("auto mode still sends risky completions (many accounts on one IP) to manual review", async () => {
    await setSetting("rewards", { approval_mode: "auto" });
    try {
      const admin = await adminCookie();
      const { adId } = await fundedAd(admin, { perUser: 1 });
      const statuses: string[] = [];
      for (let i = 0; i < 5; i++) {
        const u = await registerUser();
        await activeMembership(u, admin);
        statuses.push((await watchAd(u, adId, "198.51.100.9")).body.status);
      }
      // up to 3 accounts per IP per day are fine; the 4th and later go to manual review
      expect(statuses).toEqual(["credited", "credited", "credited", "pending", "pending"]);
    } finally {
      await setSetting("rewards", { approval_mode: "manual" });
    }
  });

  it("historical reward rows cannot be altered or deleted", async () => {
    const { user, adId } = await memberWithAd();
    const r = await watchAd(user, adId);
    await expect(env.DB.prepare("UPDATE reward_transactions SET amount = 99999 WHERE id = ?").bind(r.body.reward_id).run()).rejects.toThrow();
    await expect(env.DB.prepare("DELETE FROM reward_transactions WHERE id = ?").bind(r.body.reward_id).run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE reward_transactions SET status = 'credited' WHERE id = ?").bind(r.body.reward_id).run()).rejects.toThrow();
  });
});

describe("ad network callback", () => {
  it("requires a valid HMAC signature and cannot be replayed", async () => {
    const admin = await adminCookie();
    const user = await registerUser();
    await activeMembership(user, admin);
    const { campaignId } = await fundedAd(admin);
    const ad = await api("/admin/ads", {
      cookie: admin,
      body: { campaign_id: campaignId, ad_type: "network", network_provider: "approvednet", title: "Net ad", description: "", duration_seconds: 15, reward_amount: 300, daily_view_limit: 100, per_user_daily_limit: 1, eligible_package_ids: [], status: "active" },
    });
    const s = await api(`/ads/${ad.body.id}/start`, { cookie: user.cookie, body: {} });
    const payload = JSON.stringify({ session_id: s.body.session_id, external_ref: "NET-REF-1", timestamp: Math.floor(Date.now() / 1000) });
    const bad = await api("/ads/network-callback/approvednet", { body: JSON.parse(payload), headers: { "x-signature": "deadbeef" }, origin: null });
    expect(bad.status).toBe(401);
    const sig = await hmacSha256Hex("test-network-secret", payload);
    const send = () => api("/ads/network-callback/approvednet", { body: JSON.parse(payload), headers: { "x-signature": sig }, origin: null });
    const ok = await send();
    expect(ok.status).toBe(200);
    expect((await send()).status).toBe(409);
  });
});
