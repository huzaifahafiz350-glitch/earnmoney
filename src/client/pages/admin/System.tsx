import { useEffect, useState } from "react";
import { clsx } from "clsx";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, PageLoader, Pagination, Select, StatusBadge, Table, Tabs, Textarea, Toggle, useApiErrors, useUi } from "../../components/ui";
import { del, post, put } from "../../lib/api";
import { useAdmin } from "../../lib/admin";
import { dateTime } from "../../lib/format";
import { Markdown } from "../../lib/markdown";
import { SettingsForm, useAction, useAdminQuery, useSettings } from "./common";

// ───────── Support ─────────
export function Support() {
  const [status, setStatus] = useState("open");
  const r = useAdminQuery<any>(`/support${status ? `?status=${status}` : ""}`);
  const [open, setOpen] = useState<string | null>(null);
  const d = useAdminQuery<any>(`/support/${open}`, !!open);
  const msgs = useAdminQuery<any>("/contact-messages");
  const { run } = useAction();
  const [reply, setReply] = useState("");
  const [tab, setTab] = useState<"tickets" | "contact">("tickets");
  return (
    <div className="space-y-6">
      <PageHeader title="Customer support" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: "tickets", label: "Tickets" }, { value: "contact", label: "Contact form messages" }]} />
      {tab === "tickets" ? <>
        <Tabs value={status} onChange={setStatus} tabs={[["open", "Open"], ["awaiting_customer", "Awaiting customer"], ["answered", "Answered"], ["closed", "Closed"], ["", "All"]].map(([v, l]) => ({ value: v, label: l }))} />
        <Card padded={false}>
          <Table rows={r.data?.tickets} onRowClick={(t) => setOpen(t.id)} columns={[
            { key: "ticket_no", header: "#", render: (t) => `#${t.ticket_no}` }, { key: "subject", header: "Subject" },
            { key: "user", header: "Customer", render: (t) => <span>{t.full_name} <span className="font-mono text-xs text-slate-500">{t.user_code}</span></span> },
            { key: "category", header: "Category" }, { key: "priority", header: "Priority", render: (t) => <StatusBadge status={t.priority === "normal" ? "low" : t.priority} /> },
            { key: "status", header: "Status", render: (t) => <StatusBadge status={t.status} /> }, { key: "updated_at", header: "Updated", render: (t) => dateTime(t.updated_at) },
          ]} />
        </Card>
      </> : (
        <Card padded={false}>
          <Table rows={msgs.data?.messages} columns={[
            { key: "created_at", header: "Date", render: (m) => dateTime(m.created_at) }, { key: "name", header: "From", render: (m) => <div><p>{m.name}</p><p className="text-xs text-slate-500">{m.email} {m.phone}</p></div> },
            { key: "topic", header: "Topic" }, { key: "message", header: "Message", render: (m) => <p className="max-w-md whitespace-pre-wrap text-xs">{m.message}</p> },
            { key: "status", header: "", render: (m) => m.status === "new" ? <Button size="sm" variant="outline" onClick={() => run("cm" + m.id, () => post(`/admin/contact-messages/${m.id}/status`, { status: "read" }), "Marked read")}>Mark read</Button> : <StatusBadge status={m.status} /> },
          ]} />
        </Card>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} wide title={d.data ? `#${d.data.ticket.ticket_no} · ${d.data.ticket.subject}` : "Ticket"}>
        {d.data && <div className="space-y-4">
          <p className="text-sm text-slate-500">{d.data.ticket.full_name} · {d.data.ticket.email} · {d.data.ticket.phone}</p>
          <div className="max-h-96 space-y-3 overflow-y-auto">
            {d.data.messages.map((m: any) => (
              <div key={m.id} className={clsx("max-w-[85%] rounded-2xl px-4 py-3 text-sm", m.sender_type === "admin" ? "ml-auto bg-brand-500 text-white" : "bg-slate-100 dark:bg-white/5")}>
                <p className="whitespace-pre-wrap">{m.body}</p><p className="mt-1 text-[11px] opacity-70">{m.admin_name ?? "Customer"} · {dateTime(m.created_at)}</p>
              </div>
            ))}
          </div>
          <Textarea placeholder="Reply to customer" value={reply} onChange={(e) => setReply(e.target.value)} />
          <div className="flex flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <Select className="!w-48" value={d.data.ticket.status} onChange={(e) => run("st", () => post(`/admin/support/${open}/status`, { status: e.target.value }), "Status updated")}>
                {["open", "awaiting_customer", "answered", "closed"].map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
              <Select className="!w-32" value={d.data.ticket.priority} onChange={(e) => run("pr", () => post(`/admin/support/${open}/status`, { status: d.data.ticket.status, priority: e.target.value }), "Priority updated")}>
                {["low", "normal", "high"].map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
            <Button disabled={!reply.trim()} onClick={async () => { if (await run("rep", () => post(`/admin/support/${open}/reply`, { message: reply }), "Reply sent")) setReply(""); }}>Send reply</Button>
          </div>
        </div>}
      </Modal>
    </div>
  );
}

// ───────── Notifications ─────────
export function Notifications() {
  const r = useAdminQuery<any>("/notifications");
  const { run } = useAction();
  const [f, setF] = useState({ user_id: "", title: "", body: "", kind: "info", link: "" });
  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" />
      <Card title="Send notification">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Recipient" hint="Leave empty to broadcast to all customers, or enter a user ID like U1000001"><Input value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })} /></Field>
          <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["info", "success", "warning", "alert"].map((k) => <option key={k}>{k}</option>)}</Select></Field>
          <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Link (optional, e.g. /dashboard/ads)"><Input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>
          <Field label="Message" className="md:col-span-2"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" disabled={f.title.length < 2 || f.body.length < 2} onClick={async () => { if (await run("send", () => post("/admin/notifications", { ...f, user_id: f.user_id || null, link: f.link || null }), "Notification sent")) setF({ user_id: "", title: "", body: "", kind: "info", link: "" }); }}>Send</Button>
      </Card>
      <Card title="Sent" padded={false}>
        <Table rows={r.data?.notifications} columns={[
          { key: "created_at", header: "Date", render: (n) => dateTime(n.created_at) }, { key: "to", header: "To", render: (n) => n.user_code ?? <Badge tone="blue">All customers</Badge> },
          { key: "title", header: "Title" }, { key: "kind", header: "Type" },
        ]} />
      </Card>
    </div>
  );
}

// ───────── Fraud ─────────
export function Fraud() {
  const [status, setStatus] = useState("open");
  const r = useAdminQuery<any>(`/fraud?status=${status}`);
  const { run, confirm } = useAction();
  return (
    <div className="space-y-6">
      <PageHeader title="Fraud alerts" subtitle="Signals raised by ad presence checks, shared IPs and other risk rules." />
      <Tabs value={status} onChange={setStatus} tabs={[["open", "Open"], ["reviewed", "Reviewed"], ["dismissed", "Dismissed"], ["all", "All"]].map(([v, l]) => ({ value: v, label: l }))} />
      <Card padded={false}>
        <Table rows={r.data?.events} columns={[
          { key: "created_at", header: "Date", render: (e) => dateTime(e.created_at) },
          { key: "user", header: "User", render: (e) => e.user_code ? <a className="text-brand-600" href={`/admin/users/${e.user_id}`}>{e.full_name} ({e.user_code})</a> : "—" },
          { key: "event_type", header: "Type" }, { key: "severity", header: "Severity", render: (e) => <StatusBadge status={e.severity} /> },
          { key: "details", header: "Details", render: (e) => <code className="block max-w-xs truncate text-xs">{e.details}</code> },
          { key: "ip", header: "IP", render: (e) => <span className="font-mono text-xs">{e.ip}</span> },
          { key: "actions", header: "", render: (e) => e.status === "open" ? <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={async () => { const c = await confirm({ title: "Mark reviewed", requireReason: true }); if (c) run("rv" + e.id, () => post(`/admin/fraud/${e.id}/review`, { status: "reviewed", note: c.reason }), "Reviewed"); }}>Reviewed</Button>
            <Button size="sm" variant="ghost" onClick={async () => { const c = await confirm({ title: "Dismiss alert", requireReason: true }); if (c) run("ds" + e.id, () => post(`/admin/fraud/${e.id}/review`, { status: "dismissed", note: c.reason }), "Dismissed"); }}>Dismiss</Button>
          </div> : <StatusBadge status={e.status} /> },
        ]} />
      </Card>
    </div>
  );
}

// ───────── Website content ─────────
function PageEditor({ page }: { page: any }) {
  const [p, setP] = useState(page);
  const [lang, setLang] = useState<"en" | "bn">("en");
  const { run } = useAction();
  useEffect(() => setP(page), [page]);
  return (
    <Card title={`/${p.slug}`} action={<Button size="sm" onClick={() => run("pg" + p.slug, () => put(`/admin/pages/${p.slug}`, { title_en: p.title_en, title_bn: p.title_bn, body_en: p.body_en, body_bn: p.body_bn }), "Page saved")}>Save</Button>}>
      <Tabs value={lang} onChange={setLang} tabs={[{ value: "en", label: "English" }, { value: "bn", label: "বাংলা" }]} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Title"><Input value={p[`title_${lang}`]} onChange={(e) => setP({ ...p, [`title_${lang}`]: e.target.value })} /></Field>
          <Field label="Body" hint="Supports ## headings, - lists, 1. lists, **bold**, *italic*, [link](https://…)"><Textarea className="min-h-[280px] font-mono text-xs" value={p[`body_${lang}`]} onChange={(e) => setP({ ...p, [`body_${lang}`]: e.target.value })} /></Field>
        </div>
        <div className="rounded-xl border border-dashed border-slate-200 p-4 dark:border-white/10"><p className="mb-2 text-xs uppercase text-slate-400">Preview</p><h2 className="text-xl font-bold">{p[`title_${lang}`]}</h2><Markdown source={p[`body_${lang}`]} /></div>
      </div>
    </Card>
  );
}

function Faqs() {
  const r = useAdminQuery<any>("/faqs");
  const { run, confirm } = useAction();
  const { errors, handle } = useApiErrors();
  const { toast } = useUi();
  const [edit, setEdit] = useState<any>(null);
  const save = async () => {
    const body = { question_en: edit.question_en, question_bn: edit.question_bn, answer_en: edit.answer_en, answer_bn: edit.answer_bn, display_order: Number(edit.display_order), is_active: !!edit.is_active };
    try { edit.id ? await put(`/admin/faqs/${edit.id}`, body) : await post("/admin/faqs", body); toast("FAQ saved"); setEdit(null); run("r", async () => {}, "Updated"); } catch (e) { handle(e); }
  };
  return (
    <Card title="FAQs" padded={false} action={<Button size="sm" onClick={() => setEdit({ question_en: "", question_bn: "", answer_en: "", answer_bn: "", display_order: 0, is_active: true })}>Add FAQ</Button>}>
      <Table rows={r.data?.faqs} columns={[
        { key: "display_order", header: "#" }, { key: "question_en", header: "Question", render: (f) => <div><p>{f.question_en}</p><p className="text-xs text-slate-500">{f.question_bn}</p></div> },
        { key: "is_active", header: "Status", render: (f) => <StatusBadge status={f.is_active ? "active" : "inactive"} /> },
        { key: "a", header: "", render: (f) => <div className="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => setEdit({ ...f, is_active: !!f.is_active })}>Edit</Button><Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: "Delete FAQ?", danger: true })) run("d", () => del(`/admin/faqs/${f.id}`), "Deleted"); }}>Delete</Button></div> },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title="FAQ" footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        {edit && <div className="grid gap-4 md:grid-cols-2">
          <Field label="Question (English)" error={errors.question_en}><Input value={edit.question_en} onChange={(e) => setEdit({ ...edit, question_en: e.target.value })} /></Field>
          <Field label="Question (বাংলা)" error={errors.question_bn}><Input value={edit.question_bn} onChange={(e) => setEdit({ ...edit, question_bn: e.target.value })} /></Field>
          <Field label="Answer (English)" error={errors.answer_en}><Textarea value={edit.answer_en} onChange={(e) => setEdit({ ...edit, answer_en: e.target.value })} /></Field>
          <Field label="Answer (বাংলা)" error={errors.answer_bn}><Textarea value={edit.answer_bn} onChange={(e) => setEdit({ ...edit, answer_bn: e.target.value })} /></Field>
          <Field label="Order"><Input type="number" value={edit.display_order} onChange={(e) => setEdit({ ...edit, display_order: e.target.value })} /></Field>
          <Toggle checked={edit.is_active} onChange={(v) => setEdit({ ...edit, is_active: v })} label="Visible" />
        </div>}
      </Modal>
    </Card>
  );
}

export function Content() {
  const pages = useAdminQuery<any>("/pages");
  const s = useSettings();
  const [tab, setTab] = useState("homepage");
  if (!pages.data || !s.data) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title="Website content" subtitle="Everything customers see is stored in the database and editable here." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: "homepage", label: "Homepage" }, { value: "contact", label: "Contact info" }, { value: "faqs", label: "FAQs" }, ...pages.data.pages.map((p: any) => ({ value: p.slug, label: p.title_en }))]} />
      {tab === "homepage" && <SettingsForm key="hp" settingKey="homepage" value={s.data.settings.homepage} title="Homepage" />}
      {tab === "contact" && <SettingsForm key="ct" settingKey="contact" value={s.data.settings.contact} title="Contact & support information" />}
      {tab === "faqs" && <Faqs />}
      {pages.data.pages.filter((p: any) => p.slug === tab).map((p: any) => <PageEditor key={p.slug} page={p} />)}
    </div>
  );
}

export function Referrals() {
  const s = useSettings();
  const r = useAdminQuery<any>("/referrals");
  if (!s.data) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title="Referral settings" />
      <Alert tone="warning">This platform deliberately pays <b>no referral commissions</b>: paying people for recruiting others turns a rewards platform into a pyramid structure. Enabling referrals only shows the referral code field and tracks who invited whom.</Alert>
      <SettingsForm settingKey="referral" value={s.data.settings.referral} title="Referral program" />
      <Card title="Top referrers" padded={false}>
        <Table rowKey="user_code" rows={r.data?.referrers} columns={[{ key: "user_code", header: "User" }, { key: "full_name", header: "Name" }, { key: "referred", header: "Referred" }, { key: "last_referral", header: "Last", render: (x) => dateTime(x.last_referral) }]} />
      </Card>
    </div>
  );
}

export function Gateways() {
  const r = useAdminQuery<any>("/gateways");
  const { run } = useAction();
  const [u, setU] = useState<any>(null);
  const [m, setM] = useState<any>(null);
  useEffect(() => {
    if (!r.data) return;
    const g = Object.fromEntries(r.data.gateways.map((x: any) => [x.provider, x]));
    setU({ provider: "uddoktapay", enabled: !!g.uddoktapay.enabled, mode: g.uddoktapay.mode, config: { base_url: g.uddoktapay.config.base_url ?? "" } });
    setM({ provider: "manual", enabled: !!g.manual.enabled, mode: g.manual.mode, config: { instructions_en: "", instructions_bn: "", accounts: [], ...g.manual.config } });
  }, [r.data]);
  if (!r.data || !u || !m) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title="Payment gateway settings" subtitle="API keys are Cloudflare secrets and never stored here or sent to the browser." />
      <Card title="Secrets status">
        <div className="flex flex-wrap gap-2">{Object.entries(r.data.secrets).map(([k, v]) => <Badge key={k} tone={v ? "green" : "gray"}>{k}: {v ? "set" : "not set"}</Badge>)}</div>
        <p className="mt-3 text-xs text-slate-500">Set with <code>npx wrangler secret put UDDOKTAPAY_API_KEY --env production</code>.</p>
      </Card>
      <Card title="UddoktaPay" action={<Button size="sm" onClick={() => run("u", () => put("/admin/gateways", u), "Saved")}>Save</Button>}>
        <div className="grid gap-4 md:grid-cols-3">
          <Toggle checked={u.enabled} onChange={(v) => setU({ ...u, enabled: v })} label="Enabled" />
          <Field label="Mode"><Select value={u.mode} onChange={(e) => setU({ ...u, mode: e.target.value })}><option value="sandbox">Sandbox</option><option value="live">Live</option></Select></Field>
          <Field label="Base URL"><Input value={u.config.base_url} onChange={(e) => setU({ ...u, config: { base_url: e.target.value } })} /></Field>
        </div>
        <p className="mt-3 text-xs text-slate-500">Webhook URL to configure in UddoktaPay: <code>{window.location.origin}/api/payments/uddoktapay/webhook</code></p>
      </Card>
      <Card title="Manual payments (Send Money + admin verification)" action={<Button size="sm" onClick={() => run("m", () => put("/admin/gateways", m), "Saved")}>Save</Button>}>
        <div className="space-y-4">
          <Toggle checked={m.enabled} onChange={(v) => setM({ ...m, enabled: v })} label="Enabled" />
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Instructions (English)"><Textarea value={m.config.instructions_en} onChange={(e) => setM({ ...m, config: { ...m.config, instructions_en: e.target.value } })} /></Field>
            <Field label="Instructions (বাংলা)"><Textarea value={m.config.instructions_bn} onChange={(e) => setM({ ...m, config: { ...m.config, instructions_bn: e.target.value } })} /></Field>
          </div>
          {m.config.accounts.map((a: any, i: number) => (
            <div key={i} className="grid gap-2 md:grid-cols-4">
              <Select value={a.method} onChange={(e) => { const accounts = [...m.config.accounts]; accounts[i] = { ...a, method: e.target.value }; setM({ ...m, config: { ...m.config, accounts } }); }}><option value="bkash">bKash</option><option value="nagad">Nagad</option><option value="rocket">Rocket</option></Select>
              <Input value={a.number} placeholder="Number" onChange={(e) => { const accounts = [...m.config.accounts]; accounts[i] = { ...a, number: e.target.value }; setM({ ...m, config: { ...m.config, accounts } }); }} />
              <Input value={a.type} placeholder="Merchant / Personal" onChange={(e) => { const accounts = [...m.config.accounts]; accounts[i] = { ...a, type: e.target.value }; setM({ ...m, config: { ...m.config, accounts } }); }} />
              <Button variant="ghost" onClick={() => setM({ ...m, config: { ...m.config, accounts: m.config.accounts.filter((_: any, j: number) => j !== i) } })}>Remove</Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => setM({ ...m, config: { ...m.config, accounts: [...m.config.accounts, { method: "bkash", number: "", type: "Merchant" }] } })}>Add account</Button>
        </div>
      </Card>
    </div>
  );
}

export function Settings() {
  const s = useSettings();
  const { can } = useAdmin();
  if (!s.data) return <PageLoader />;
  const st = s.data.settings;
  return (
    <div className="space-y-6">
      <PageHeader title="General settings" subtitle="All values persist in the database. Changes are audit-logged with before/after values." />
      <SettingsForm settingKey="site" value={st.site} title="Website identity & branding" description="Logo and favicon accept an https URL or an uploaded image path (/api/public/files/…). Currency is fixed to BDT." />
      <SettingsForm settingKey="registration" value={st.registration} title="Registration" />
      <SettingsForm settingKey="rewards" value={st.rewards} title="Reward engine" description="Per-ad rewards, durations and limits are set on each advertisement; daily ad limits come from the member's package." />
      <SettingsForm settingKey="withdrawal" value={st.withdrawal} title="Withdrawals" description="Dual control requires a second admin to confirm payment after approval." />
      <SettingsForm settingKey="maintenance" value={st.maintenance} title="Maintenance mode" description="Blocks customer actions; admin panel stays available." />
      {!can("security.manage") && <Alert tone="info">Login and security settings require the security.manage permission.</Alert>}
    </div>
  );
}

export function Security() {
  const s = useSettings();
  if (!s.data) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title="Security settings" />
      <SettingsForm settingKey="login" value={s.data.settings.login} title="Login & sessions" />
      <SettingsForm settingKey="security" value={s.data.settings.security} title="Bot protection & rate limits" description="Turnstile needs TURNSTILE_SECRET_KEY set as a secret. In production, if enabled without a secret, protected forms fail closed." />
      <Card title="Built-in protections">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>PBKDF2-SHA256 password hashing (100k iterations), account lockout after repeated failures.</li>
          <li>HttpOnly, Secure, SameSite session cookies; only token hashes stored server-side; admin sessions on a separate cookie.</li>
          <li>Same-origin + JSON-only requirement on all state-changing requests (CSRF).</li>
          <li>Parameterised SQL everywhere; Zod validation on every input; React output escaping and a strict CSP.</li>
          <li>Immutable ledger, reward and audit tables enforced by database triggers; balances can't go negative (CHECK constraints).</li>
        </ul>
      </Card>
    </div>
  );
}

export function Roles() {
  const r = useAdminQuery<any>("/roles");
  const admins = useAdminQuery<any>("/admins");
  const { run } = useAction();
  const { errors, handle } = useApiErrors();
  const { toast } = useUi();
  const [role, setRole] = useState<any>(null);
  const [adm, setAdm] = useState<any>(null);
  if (!r.data) return <PageLoader />;
  const saveRole = async () => {
    try { const body = { name: role.name, description: role.description ?? "", permissions: role.permissions }; role.id ? await put(`/admin/roles/${role.id}`, body) : await post("/admin/roles", body); toast("Role saved"); setRole(null); run("x", async () => {}, "Updated"); } catch (e) { handle(e); }
  };
  const saveAdmin = async () => {
    try { await post("/admin/admins", adm); toast("Admin created"); setAdm(null); run("x", async () => {}, "Updated"); } catch (e) { handle(e); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Admin roles & accounts" action={<><Button variant="outline" onClick={() => setRole({ name: "", description: "", permissions: [] })}>New role</Button><Button onClick={() => setAdm({ email: "", full_name: "", password: "", role_id: "moderator" })}>New admin</Button></>} />
      <Card title="Admins" padded={false}>
        <Table rows={admins.data?.admins} columns={[
          { key: "full_name", header: "Name", render: (a) => <div><p className="font-medium">{a.full_name}</p><p className="text-xs text-slate-500">{a.email}</p></div> },
          { key: "role_id", header: "Role", render: (a) => <Select className="!w-40 !py-1.5 text-xs" value={a.role_id} onChange={(e) => run("r" + a.id, () => put(`/admin/admins/${a.id}`, { role_id: e.target.value, status: a.status }), "Role updated")}>{r.data.roles.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select> },
          { key: "status", header: "Status", render: (a) => <StatusBadge status={a.status === "active" ? "active" : "disabled"} /> },
          { key: "last_login_at", header: "Last login", render: (a) => dateTime(a.last_login_at) },
          { key: "x", header: "", render: (a) => <Button size="sm" variant="ghost" onClick={() => run("s" + a.id, () => put(`/admin/admins/${a.id}`, { role_id: a.role_id, status: a.status === "active" ? "disabled" : "active" }), "Updated")}>{a.status === "active" ? "Disable" : "Enable"}</Button> },
        ]} />
      </Card>
      <Card title="Roles" padded={false}>
        <Table rows={r.data.roles} columns={[
          { key: "name", header: "Role", render: (x) => <div><p className="font-medium">{x.name}</p><p className="text-xs text-slate-500">{x.description}</p></div> },
          { key: "permissions", header: "Permissions", render: (x) => <p className="max-w-lg text-xs text-slate-500">{x.permissions.includes("*") ? "All permissions" : x.permissions.join(", ")}</p> },
          { key: "members", header: "Admins" },
          { key: "e", header: "", render: (x) => x.id !== "super_admin" && <Button size="sm" variant="outline" onClick={() => setRole({ ...x })}>Edit</Button> },
        ]} />
      </Card>
      <Modal open={!!role} onClose={() => setRole(null)} wide title={role?.id ? "Edit role" : "New role"} footer={<><Button variant="outline" onClick={() => setRole(null)}>Cancel</Button><Button onClick={saveRole}>Save</Button></>}>
        {role && <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2"><Field label="Name" error={errors.name}><Input value={role.name} onChange={(e) => setRole({ ...role, name: e.target.value })} /></Field><Field label="Description"><Input value={role.description ?? ""} onChange={(e) => setRole({ ...role, description: e.target.value })} /></Field></div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{r.data.all_permissions.map((p: string) => (
            <label key={p} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-emerald-500" checked={role.permissions.includes(p)} onChange={(e) => setRole({ ...role, permissions: e.target.checked ? [...role.permissions, p] : role.permissions.filter((x: string) => x !== p) })} /><code className="text-xs">{p}</code></label>
          ))}</div>
        </div>}
      </Modal>
      <Modal open={!!adm} onClose={() => setAdm(null)} title="New admin" footer={<><Button variant="outline" onClick={() => setAdm(null)}>Cancel</Button><Button onClick={saveAdmin}>Create</Button></>}>
        {adm && <div className="space-y-4">
          <Field label="Full name" error={errors.full_name}><Input value={adm.full_name} onChange={(e) => setAdm({ ...adm, full_name: e.target.value })} /></Field>
          <Field label="Email" error={errors.email}><Input type="email" value={adm.email} onChange={(e) => setAdm({ ...adm, email: e.target.value })} /></Field>
          <Field label="Temporary password" error={errors.password} hint="At least 8 characters with letters and numbers. Ask them to change it after first login."><Input type="password" value={adm.password} onChange={(e) => setAdm({ ...adm, password: e.target.value })} /></Field>
          <Field label="Role"><Select value={adm.role_id} onChange={(e) => setAdm({ ...adm, role_id: e.target.value })}>{r.data.roles.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        </div>}
      </Modal>
    </div>
  );
}

export function Audit() {
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const r = useAdminQuery<any>(`/audit-logs?page=${page}&limit=100&action=${encodeURIComponent(action)}`);
  return (
    <div className="space-y-6">
      <PageHeader title="Activity logs" subtitle="Append-only. Cannot be edited or deleted." />
      <Card padded={false}>
        <form className="flex gap-2 border-b border-slate-100 p-4 dark:border-white/5" onSubmit={(e) => { e.preventDefault(); setAction(q); setPage(1); }}>
          <Input className="!w-72" placeholder="Filter by action prefix, e.g. withdrawal. or wallet.adjust" value={q} onChange={(e) => setQ(e.target.value)} /><Button variant="outline" type="submit">Filter</Button>
        </form>
        {r.data?.logs.length === 0 ? <EmptyState title="No activity" /> : <Table rows={r.data?.logs} columns={[
          { key: "created_at", header: "Time", render: (l) => dateTime(l.created_at) },
          { key: "actor", header: "Actor", render: (l) => <span className="text-xs">{l.admin_name ?? l.actor_type} <span className="font-mono text-slate-400">{l.actor_id?.slice(0, 12)}</span></span> },
          { key: "action", header: "Action", render: (l) => <code className="text-xs">{l.action}</code> },
          { key: "target", header: "Target", render: (l) => <span className="font-mono text-xs">{l.target_type} {l.target_id?.slice(0, 16)}</span> },
          { key: "reason", header: "Reason", render: (l) => <span className="text-xs">{l.reason}</span> },
          { key: "metadata", header: "Details", render: (l) => <code className="block max-w-xs truncate text-[11px] text-slate-500" title={l.metadata}>{l.metadata}</code> },
          { key: "ip", header: "IP", render: (l) => <span className="font-mono text-xs">{l.ip}</span> },
        ]} />}
        <Pagination page={page} setPage={setPage} hasMore={(r.data?.logs.length ?? 0) === 100} />
      </Card>
    </div>
  );
}
