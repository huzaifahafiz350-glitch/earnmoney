import { env, exports } from "cloudflare:workers";

export const ORIGIN = "https://app.test";

export type Res = { status: number; body: any; cookies: Record<string, string>; headers: Headers };

export async function api(
  path: string,
  opts: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string>; origin?: string | null } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  const res = await (exports as any).default.fetch(
    new Request(`${ORIGIN}/api${path}`, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      redirect: "manual",
    }),
  );
  const cookies: Record<string, string> = {};
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [kv] = c.split(";");
    const [k, v] = kv.split("=");
    cookies[k] = v;
  }
  const text = await res.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, body, cookies, headers: res.headers };
}

let counter = 0;
export function uniquePhone() {
  counter++;
  return `017${String(Date.now() % 100000).padStart(5, "0")}${String(counter).padStart(3, "0")}`.slice(0, 11);
}

export async function registerUser(overrides: Record<string, unknown> = {}) {
  const phone = uniquePhone();
  const email = `user${phone}@example.com`;
  const r = await api("/auth/register", {
    body: { full_name: "Test User", phone, email, password: "Passw0rd!", confirm_password: "Passw0rd!", accept_terms: true, ...overrides },
  });
  if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.user.id as string, phone, email, cookie: `sid=${r.cookies.sid}` };
}

export async function adminCookie(role: "super_admin" | "admin" | "moderator" = "super_admin") {
  const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first<{ n: number }>();
  if (!existing?.n) {
    const s = await api("/admin/auth/setup", { body: { setup_token: "test-setup-token-123", email: "root@example.com", full_name: "Root Admin", password: "RootPassw0rd" } });
    if (s.status !== 201) throw new Error("setup failed " + JSON.stringify(s.body));
  }
  let email = "root@example.com", password = "RootPassw0rd";
  if (role !== "super_admin") {
    const root = await adminCookie("super_admin");
    email = `${role}${Date.now()}${Math.random().toString(36).slice(2, 6)}@example.com`;
    password = "StaffPassw0rd";
    const c = await api("/admin/admins", { cookie: root, body: { email, full_name: role, password, role_id: role } });
    if (c.status !== 201) throw new Error("create admin failed " + JSON.stringify(c.body));
  }
  const r = await api("/admin/auth/login", { body: { email, password } });
  if (r.status !== 200) throw new Error("admin login failed " + JSON.stringify(r.body));
  return `asid=${r.cookies.asid}`;
}

/** Creates a funded, active campaign with one active ad. */
export async function fundedAd(admin: string, opts: { gross?: number; reward?: number; feeBps?: number; perUser?: number; dailyLimit?: number } = {}) {
  const camp = await api("/admin/campaigns", { cookie: admin, body: { advertiser_name: "Acme Ltd", title: "Acme launch", description: "", platform_fee_bps: opts.feeBps ?? 3000 } });
  const campaignId = camp.body.id;
  const ref = `REF${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  const fund = await api(`/admin/campaigns/${campaignId}/fund`, {
    cookie: admin,
    body: { source: "advertiser", gross_amount: opts.gross ?? 100000, payment_method: "bank", payment_reference: ref, confirm_verified: true },
  });
  if (fund.status !== 201) throw new Error("fund failed " + JSON.stringify(fund.body));
  await api(`/admin/campaigns/${campaignId}/status`, { cookie: admin, body: { status: "active" } });
  const ad = await api("/admin/ads", {
    cookie: admin,
    body: {
      campaign_id: campaignId, ad_type: "sponsored", title: "Watch Acme", description: "", image_url: "https://example.com/a.png",
      duration_seconds: 15, reward_amount: opts.reward ?? 500, daily_view_limit: opts.dailyLimit ?? 1000, per_user_daily_limit: opts.perUser ?? 1,
      eligible_package_ids: [], status: "active",
    },
  });
  if (ad.status !== 201) throw new Error("ad failed " + JSON.stringify(ad.body));
  return { campaignId, adId: ad.body.id as string, funding: fund.body };
}

/** Buys a membership via manual payment and has an admin verify it. */
export async function activeMembership(user: { cookie: string }, admin: string, packageId = "pkg_basic") {
  const trx = `TX${Date.now()}${Math.random().toString(36).slice(2, 8)}`.toUpperCase();
  const p = await api("/memberships/purchase", { cookie: user.cookie, body: { provider: "manual", package_id: packageId, method: "bkash", sender_number: "01711111111", transaction_id: trx } });
  if (p.status !== 201) throw new Error("purchase failed " + JSON.stringify(p.body));
  const v = await api(`/admin/payments/${p.body.payment_id}/verify`, { cookie: admin, body: { confirm: true } });
  if (v.status !== 200) throw new Error("verify failed " + JSON.stringify(v.body));
  return p.body.payment_id as string;
}

/** Simulates a real, fully-watched viewing session by back-dating the server start time and recording heartbeats. */
export async function simulateWatched(sessionId: string, seconds = 60, heartbeats = 20) {
  const started = new Date(Date.now() - seconds * 1000).toISOString();
  await env.DB.prepare("UPDATE ad_view_sessions SET started_at = ?, heartbeats = ? WHERE id = ?").bind(started, heartbeats, sessionId).run();
}

export async function watchAd(user: { cookie: string }, adId: string, ip?: string) {
  const headers = ip ? { "cf-connecting-ip": ip } : undefined;
  const s = await api(`/ads/${adId}/start`, { cookie: user.cookie, body: {}, headers });
  if (s.status !== 201) return s;
  await simulateWatched(s.body.session_id);
  return api(`/ads/sessions/${s.body.session_id}/complete`, { cookie: user.cookie, body: { token: s.body.token }, headers });
}

export async function setSetting(key: string, patch: Record<string, unknown>) {
  const row = await env.DB.prepare("SELECT value FROM website_settings WHERE key = ?").bind(key).first<{ value: string }>();
  const value = { ...JSON.parse(row?.value ?? "{}"), ...patch };
  await env.DB.prepare("UPDATE website_settings SET value = ? WHERE key = ?").bind(JSON.stringify(value), key).run();
}
