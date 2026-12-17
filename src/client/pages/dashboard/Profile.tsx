import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, useApiErrors, useUi } from "../../components/ui";
import { api, del, post, put } from "../../lib/api";
import { useApp } from "../../lib/app";
import { dateTime } from "../../lib/format";

function Verify({ channel, verified }: { channel: "email" | "phone"; verified: boolean }) {
  const { t, refreshUser } = useApp();
  const { toast } = useUi();
  const { handle } = useApiErrors();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [dev, setDev] = useState<string>();
  if (verified) return <Badge tone="green">{t("verified")}</Badge>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!sent ? <Button size="sm" variant="outline" onClick={async () => { try { const r = await post("/auth/send-verification", { channel }); setDev(r.dev_code); setSent(true); toast("Code sent", "info"); } catch (e) { handle(e); } }}>{channel === "email" ? t("verify_email") : t("verify_phone")}</Button> : (
        <>
          <Input className="!w-32" inputMode="numeric" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} />
          <Button size="sm" onClick={async () => { try { await post("/auth/verify", { channel, code }); toast("Verified"); refreshUser(); } catch (e) { handle(e); } }}>{t("submit")}</Button>
          {dev && <span className="text-xs text-slate-500">dev code: {dev}</span>}
        </>
      )}
    </div>
  );
}

export default function Profile() {
  const { t, user, refreshUser, lang, setLang, bootstrap } = useApp();
  const { toast } = useUi();
  const qc = useQueryClient();
  const p = useApiErrors();
  const pw = useApiErrors();
  const [name, setName] = useState(user?.full_name ?? "");
  const [language, setLanguage] = useState(user?.language ?? lang);
  const [pwf, setPwf] = useState({ current_password: "", password: "", confirm_password: "" });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api("/auth/sessions").then((r) => r.sessions as any[]) });
  if (!user) return null;
  const referral = bootstrap?.settings.referral;
  return (
    <div className="space-y-6">
      <PageHeader title={t("profile")} subtitle={`ID: ${user.user_code}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <div className="space-y-4">
            <Field label={t("full_name")} error={p.errors.full_name}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label={t("language")}><Select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="bn">বাংলা</option><option value="en">English</option></Select></Field>
            <Button onClick={async () => { try { await put("/auth/me", { full_name: name, language }); setLang(language); refreshUser(); toast("Saved"); } catch (e) { p.handle(e); } }}>{t("save")}</Button>
            <div className="space-y-3 border-t border-slate-100 pt-4 text-sm dark:border-white/5">
              <div className="flex items-center justify-between gap-3"><div><p className="text-slate-500">{t("email")}</p><p className="font-medium">{user.email}</p></div><Verify channel="email" verified={!!user.email_verified_at} /></div>
              <div className="flex items-center justify-between gap-3"><div><p className="text-slate-500">{t("phone")}</p><p className="font-medium">{user.phone}</p></div><Verify channel="phone" verified={!!user.phone_verified_at} /></div>
              {referral?.enabled && <div><p className="text-slate-500">Referral code</p><p className="font-mono font-semibold">{user.referral_code}</p><p className="mt-1 text-xs text-slate-500">{lang === "bn" ? referral.note_bn : referral.note_en}</p></div>}
            </div>
          </div>
        </Card>
        <Card title={t("change_password")}>
          <div className="space-y-4">
            <Field label={t("current_password")} error={pw.errors.current_password}><Input type="password" value={pwf.current_password} onChange={(e) => setPwf({ ...pwf, current_password: e.target.value })} /></Field>
            <Field label={t("new_password")} error={pw.errors.password}><Input type="password" value={pwf.password} onChange={(e) => setPwf({ ...pwf, password: e.target.value })} /></Field>
            <Field label={t("confirm_password")} error={pw.errors.confirm_password}><Input type="password" value={pwf.confirm_password} onChange={(e) => setPwf({ ...pwf, confirm_password: e.target.value })} /></Field>
            <Button onClick={async () => { try { await post("/auth/change-password", pwf); toast("Password changed. Other sessions were signed out."); setPwf({ current_password: "", password: "", confirm_password: "" }); qc.invalidateQueries({ queryKey: ["sessions"] }); } catch (e) { pw.handle(e); } }}>{t("change_password")}</Button>
          </div>
        </Card>
      </div>
      <Card title={t("sessions")} padded={false}>
        <ul className="divide-y divide-slate-100 dark:divide-white/5">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <div className="min-w-0"><p className="truncate font-medium">{s.user_agent || "Unknown device"}</p><p className="text-xs text-slate-500">{s.ip} · last active {dateTime(s.last_seen_at, lang)}</p></div>
              {s.current ? <Badge tone="green">This device</Badge> : <Button size="sm" variant="outline" onClick={async () => { await del(`/auth/sessions/${s.id}`); qc.invalidateQueries({ queryKey: ["sessions"] }); }}>{t("sign_out_session")}</Button>}
            </li>
          ))}
        </ul>
      </Card>
      <Alert tone="info">{t("disclaimer")}</Alert>
    </div>
  );
}
