import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Brand, Prefs } from "../../components/Brand";
import { Alert, Button, Field, Input, useApiErrors, useUi } from "../../components/ui";
import { post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { Turnstile } from "../../lib/turnstile";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div className="hero-grid absolute inset-0" />
      <div className="absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-r from-brand-500/20 to-indigo-500/20 blur-3xl" />
      <div className="relative w-full max-w-md animate-slide-up">
        <div className="mb-6 flex items-center justify-between"><Brand /><Prefs /></div>
        <div className="card p-7 shadow-xl">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <p className="mt-5 text-center text-sm text-slate-500">{footer}</p>}
      </div>
    </div>
  );
}

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/dashboard");

export function Login() {
  const { t, refreshUser } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const { errors, handle } = useApiErrors();
  const [f, setF] = useState({ identifier: "", password: "", remember: false });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await post("/auth/login", { ...f, turnstile_token: token });
      await qc.invalidateQueries(); refreshUser();
      nav(safeNext(sp.get("next")), { replace: true });
    } catch (err) { handle(err); } finally { setBusy(false); }
  };
  return (
    <AuthShell title={t("login")} footer={<>{t("no_account")} <Link className="font-semibold text-brand-600" to="/register">{t("register")}</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("identifier")} error={errors.identifier}><Input autoComplete="username" required value={f.identifier} onChange={(e) => setF({ ...f, identifier: e.target.value })} /></Field>
        <Field label={t("password")} error={errors.password}><Input type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-emerald-500" checked={f.remember} onChange={(e) => setF({ ...f, remember: e.target.checked })} />{t("remember")}</label>
          <Link to="/forgot-password" className="font-medium text-brand-600">{t("forgot")}</Link>
        </div>
        <Turnstile onToken={setToken} action="login" />
        <Button type="submit" className="w-full" loading={busy}>{t("login")}</Button>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const { t, refreshUser, bootstrap, lang } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const { errors, handle } = useApiErrors();
  const [f, setF] = useState({ full_name: "", phone: "", email: "", password: "", confirm_password: "", referral_code: sp.get("ref") ?? "", accept_terms: false });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const reg = bootstrap?.settings.registration;
  const referralOn = bootstrap?.settings.referral?.enabled;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await post("/auth/register", { ...f, referral_code: referralOn ? f.referral_code : "", turnstile_token: token });
      await qc.invalidateQueries(); refreshUser();
      nav("/dashboard", { replace: true });
    } catch (err) { handle(err); } finally { setBusy(false); }
  };
  if (reg && !reg.enabled) return <AuthShell title={t("register")}><Alert tone="warning">{lang === "bn" ? "নিবন্ধন এখন বন্ধ আছে।" : "Registration is currently closed."}</Alert></AuthShell>;
  return (
    <AuthShell title={t("register")} footer={<>{t("have_account")} <Link className="font-semibold text-brand-600" to="/login">{t("login")}</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("full_name")} error={errors.full_name}><Input autoComplete="name" required value={f.full_name} onChange={set("full_name")} /></Field>
        <Field label={t("phone")} error={errors.phone}><Input inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" required value={f.phone} onChange={set("phone")} /></Field>
        <Field label={t("email")} error={errors.email}><Input type="email" autoComplete="email" required value={f.email} onChange={set("email")} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("password")} error={errors.password}><Input type="password" autoComplete="new-password" required value={f.password} onChange={set("password")} /></Field>
          <Field label={t("confirm_password")} error={errors.confirm_password}><Input type="password" autoComplete="new-password" required value={f.confirm_password} onChange={set("confirm_password")} /></Field>
        </div>
        {referralOn && <Field label={t("referral_code")} error={errors.referral_code}><Input value={f.referral_code} onChange={set("referral_code")} /></Field>}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-500" checked={f.accept_terms} onChange={set("accept_terms")} />
          <span>{t("accept_terms")} (<Link to="/terms" className="text-brand-600 underline" target="_blank">{t("terms")}</Link>, <Link to="/responsible-rewards" className="text-brand-600 underline" target="_blank">{t("responsible")}</Link>)</span>
        </label>
        {errors.accept_terms && <p className="text-xs text-rose-600">{errors.accept_terms}</p>}
        <Turnstile onToken={setToken} action="register" />
        <Button type="submit" className="w-full" loading={busy}>{t("register")}</Button>
        <p className="text-center text-xs text-slate-500">{t("disclaimer")}</p>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const { t } = useApp();
  const { toast } = useUi();
  const nav = useNavigate();
  const { errors, handle } = useApiErrors();
  const [stage, setStage] = useState<"request" | "reset">("request");
  const [identifier, setIdentifier] = useState("");
  const [f, setF] = useState({ code: "", password: "", confirm_password: "" });
  const [devCode, setDevCode] = useState<string>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const request = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post("/auth/forgot-password", { identifier, turnstile_token: token }); setDevCode(r.dev_code); setStage("reset"); toast(r.message, "info"); }
    catch (err) { handle(err); } finally { setBusy(false); }
  };
  const reset = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post("/auth/reset-password", { identifier, ...f }); toast("Password updated. Please log in."); nav("/login"); }
    catch (err) { handle(err); } finally { setBusy(false); }
  };
  return (
    <AuthShell title={t("reset_password")} footer={<Link className="font-semibold text-brand-600" to="/login">{t("login")}</Link>}>
      {stage === "request" ? (
        <form onSubmit={request} className="space-y-4">
          <Field label={t("identifier")} error={errors.identifier}><Input required value={identifier} onChange={(e) => setIdentifier(e.target.value)} /></Field>
          <Turnstile onToken={setToken} action="forgot" />
          <Button type="submit" className="w-full" loading={busy}>{t("send_code")}</Button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          {devCode && <Alert tone="info">Development mode code: <b>{devCode}</b></Alert>}
          <Field label={t("code")} error={errors.code}><Input inputMode="numeric" maxLength={6} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label={t("new_password")} error={errors.password}><Input type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label={t("confirm_password")} error={errors.confirm_password}><Input type="password" required value={f.confirm_password} onChange={(e) => setF({ ...f, confirm_password: e.target.value })} /></Field>
          <Button type="submit" className="w-full" loading={busy}>{t("reset_password")}</Button>
        </form>
      )}
    </AuthShell>
  );
}
