import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button, Field, Input, Tabs, useApiErrors, useUi } from "../../components/ui";
import { post } from "../../lib/api";
import { Turnstile } from "../../lib/turnstile";
import { AuthShell } from "../public/Auth";

export default function AdminLogin() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useUi();
  const { errors, handle } = useApiErrors();
  const [mode, setMode] = useState<"login" | "setup">("login");
  const [f, setF] = useState({ email: "", password: "", full_name: "", setup_token: "" });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      if (mode === "setup") {
        await post("/admin/auth/setup", { setup_token: f.setup_token, email: f.email, full_name: f.full_name, password: f.password });
        toast("Super Admin created. Log in now."); setMode("login");
      } else {
        await post("/admin/auth/login", { email: f.email, password: f.password, turnstile_token: token });
        await qc.invalidateQueries({ queryKey: ["admin-me"] });
        nav("/admin", { replace: true });
      }
    } catch (err) { handle(err); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Admin panel" subtitle="Restricted area. All actions are logged.">
      <Tabs value={mode} onChange={setMode} tabs={[{ value: "login", label: "Log in" }, { value: "setup", label: "First-time setup" }]} />
      <form onSubmit={submit} className="space-y-4">
        {mode === "setup" && <>
          <Field label="Setup token" hint="The ADMIN_SETUP_TOKEN secret. Works only while no admin exists." error={errors.setup_token}><Input type="password" required value={f.setup_token} onChange={(e) => setF({ ...f, setup_token: e.target.value })} /></Field>
          <Field label="Full name" error={errors.full_name}><Input required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
        </>}
        <Field label="Email" error={errors.email}><Input type="email" autoComplete="username" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Password" error={errors.password}><Input type="password" autoComplete={mode === "setup" ? "new-password" : "current-password"} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        {mode === "login" && <Turnstile onToken={setToken} action="admin_login" />}
        <Button type="submit" className="w-full" loading={busy}>{mode === "setup" ? "Create Super Admin" : "Log in"}</Button>
      </form>
    </AuthShell>
  );
}
