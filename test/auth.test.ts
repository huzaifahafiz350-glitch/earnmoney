import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { adminCookie, api, registerUser, uniquePhone } from "./helpers";

describe("registration", () => {
  it("creates a user with unique id, wallet and ledger accounts, and logs in", async () => {
    const u = await registerUser();
    const me = await api("/auth/me", { cookie: u.cookie });
    expect(me.status).toBe(200);
    expect(me.body.user.user_code).toMatch(/^U\d+$/);
    const wallet = await env.DB.prepare("SELECT * FROM wallets WHERE user_id = ?").bind(u.id).first();
    expect(wallet).toMatchObject({ available: 0, pending: 0, reserved: 0 });
    const accts = await env.DB.prepare("SELECT COUNT(*) AS n FROM ledger_accounts WHERE user_id = ?").bind(u.id).first<{ n: number }>();
    expect(accts?.n).toBe(3);
    const pw = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(u.id).first<{ password_hash: string }>();
    expect(pw?.password_hash.startsWith("pbkdf2_sha256$")).toBe(true);
  });

  it("validates input and rejects duplicates", async () => {
    const bad = await api("/auth/register", { body: { full_name: "A", phone: "123", email: "x", password: "short", confirm_password: "nope", accept_terms: false } });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details)).toEqual(expect.arrayContaining(["phone", "email", "password", "accept_terms"]));

    const u = await registerUser();
    const dup = await api("/auth/register", { body: { full_name: "Other", phone: u.phone, email: "new" + u.email, password: "Passw0rd!", confirm_password: "Passw0rd!", accept_terms: true } });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.phone).toBeDefined();
  });

  it("normalises +880 phone numbers", async () => {
    const phone = uniquePhone();
    const r = await api("/auth/register", { body: { full_name: "Intl", phone: "+88" + phone, email: `i${phone}@example.com`, password: "Passw0rd!", confirm_password: "Passw0rd!", accept_terms: true } });
    expect(r.status).toBe(201);
    const login = await api("/auth/login", { body: { identifier: phone, password: "Passw0rd!" } });
    expect(login.status).toBe(200);
  });
});

describe("login", () => {
  it("accepts email or phone, rejects wrong password and locks after repeated failures", async () => {
    const u = await registerUser();
    expect((await api("/auth/login", { body: { identifier: u.email, password: "Passw0rd!" } })).status).toBe(200);
    expect((await api("/auth/login", { body: { identifier: u.phone, password: "Passw0rd!" } })).status).toBe(200);
    for (let i = 0; i < 5; i++) {
      expect((await api("/auth/login", { body: { identifier: u.email, password: "wrong" } })).status).toBe(401);
    }
    const locked = await api("/auth/login", { body: { identifier: u.email, password: "Passw0rd!" } });
    expect(locked.status).toBe(423);
  });

  it("blocks suspended accounts and revokes their sessions", async () => {
    const u = await registerUser();
    const admin = await adminCookie();
    const s = await api(`/admin/users/${u.id}/status`, { cookie: admin, body: { status: "suspended", reason: "Fraud investigation" } });
    expect(s.status).toBe(200);
    expect((await api("/auth/me", { cookie: u.cookie })).status).toBe(401);
    expect((await api("/auth/login", { body: { identifier: u.email, password: "Passw0rd!" } })).status).toBe(403);
  });

  it("logout revokes the session server-side", async () => {
    const u = await registerUser();
    expect((await api("/auth/logout", { cookie: u.cookie, body: {} })).status).toBe(200);
    expect((await api("/auth/me", { cookie: u.cookie })).status).toBe(401);
  });
});

describe("password reset", () => {
  it("resets with a valid one-time code and invalidates old sessions", async () => {
    const u = await registerUser();
    const f = await api("/auth/forgot-password", { body: { identifier: u.email } });
    expect(f.status).toBe(200);
    const code = f.body.dev_code;
    expect(code).toMatch(/^\d{6}$/);
    const wrong = await api("/auth/reset-password", { body: { identifier: u.email, code: code === "000000" ? "111111" : "000000", password: "NewPassw0rd", confirm_password: "NewPassw0rd" } });
    expect(wrong.status).toBe(400);
    const ok = await api("/auth/reset-password", { body: { identifier: u.email, code, password: "NewPassw0rd", confirm_password: "NewPassw0rd" } });
    expect(ok.status).toBe(200);
    const replay = await api("/auth/reset-password", { body: { identifier: u.email, code, password: "Another1pw", confirm_password: "Another1pw" } });
    expect(replay.status).toBe(400);
    expect((await api("/auth/me", { cookie: u.cookie })).status).toBe(401);
    expect((await api("/auth/login", { body: { identifier: u.email, password: "NewPassw0rd" } })).status).toBe(200);
  });

  it("does not reveal whether an account exists", async () => {
    const r = await api("/auth/forgot-password", { body: { identifier: "nobody@example.com" } });
    expect(r.status).toBe(200);
    expect(r.body.dev_code).toBeUndefined();
  });
});

describe("verification", () => {
  it("verifies email with OTP", async () => {
    const u = await registerUser();
    const s = await api("/auth/send-verification", { cookie: u.cookie, body: { channel: "email" } });
    const v = await api("/auth/verify", { cookie: u.cookie, body: { channel: "email", code: s.body.dev_code } });
    expect(v.status).toBe(200);
    const me = await api("/auth/me", { cookie: u.cookie });
    expect(me.body.user.email_verified_at).toBeTruthy();
  });
});

describe("request security", () => {
  it("rejects cross-site state-changing requests", async () => {
    const u = await registerUser();
    const r = await api("/auth/logout", { cookie: u.cookie, body: {}, origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });
  it("rejects non-JSON bodies", async () => {
    const r = await api("/auth/login", { headers: { "content-type": "application/x-www-form-urlencoded" }, method: "POST" });
    expect(r.status).toBe(415);
  });
  it("sets HttpOnly SameSite session cookies", async () => {
    const phone = uniquePhone();
    const res = await api("/auth/register", { body: { full_name: "Cookie", phone, email: `c${phone}@example.com`, password: "Passw0rd!", confirm_password: "Passw0rd!", accept_terms: true } });
    const raw = res.headers.getSetCookie().join(";");
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
    expect(raw).toMatch(/Secure/i);
  });
});
