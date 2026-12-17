import { useState } from "react";
import { Mail, MapPin, Phone } from "lucide-react";
import { Button, Field, Input, Select, Textarea, useApiErrors, useUi } from "../../components/ui";
import { post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { Turnstile } from "../../lib/turnstile";
import ContentPage from "./ContentPage";

export default function Contact() {
  const { t, bootstrap } = useApp();
  const { toast } = useUi();
  const { errors, handle } = useApiErrors();
  const [f, setF] = useState({ name: "", email: "", phone: "", topic: "general", message: "" });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const c = bootstrap?.settings.contact ?? {};
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post("/public/contact", { ...f, turnstile_token: token }); toast("Message sent. We'll get back to you soon."); setF({ name: "", email: "", phone: "", topic: "general", message: "" }); }
    catch (err) { handle(err); } finally { setBusy(false); }
  };
  return (
    <div>
      <ContentPage slug="contact" />
      <div className="mx-auto grid max-w-5xl gap-8 px-4 pb-20 sm:px-6 md:grid-cols-3">
        <div className="space-y-4">
          {[[Mail, c.email], [Phone, c.phone], [MapPin, c.address]].filter(([, v]) => v).map(([Icon, v]: any) => (
            <div key={v} className="card flex items-center gap-3 p-4 text-sm"><Icon className="h-5 w-5 text-brand-500" />{v}</div>
          ))}
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6 md:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("full_name")} error={errors.name}><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label={t("email")} error={errors.email}><Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label={t("phone")}><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label={t("category")}>
              <Select value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}>
                <option value="general">General</option><option value="advertising">Advertising</option><option value="support">Support</option><option value="partnership">Partnership</option>
              </Select>
            </Field>
          </div>
          <Field label={t("message")} error={errors.message}><Textarea required minLength={10} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <Turnstile onToken={setToken} action="contact" />
          <Button loading={busy} type="submit">{t("send")}</Button>
        </form>
      </div>
    </div>
  );
}
