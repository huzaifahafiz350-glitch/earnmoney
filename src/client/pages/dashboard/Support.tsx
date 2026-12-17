import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, PageLoader, Select, StatusBadge, Table, Textarea, useApiErrors, useUi } from "../../components/ui";
import { api, post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { dateTime } from "../../lib/format";

const CATS = ["account", "payment", "membership", "ads", "withdrawal", "technical", "other"];

export default function Support() {
  const { t, lang } = useApp();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useUi();
  const { errors, handle } = useApiErrors();
  const q = useQuery({ queryKey: ["tickets"], queryFn: () => api("/support/tickets").then((r) => r.tickets as any[]) });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ category: "account", subject: "", message: "" });
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try { const r = await post("/support/tickets", f); toast("Ticket created"); setOpen(false); qc.invalidateQueries({ queryKey: ["tickets"] }); nav(`/dashboard/support/${r.id}`); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title={t("support")} action={<Button onClick={() => setOpen(true)}>{t("new_ticket")}</Button>} />
      <Card padded={false}>
        <Table rows={q.data} onRowClick={(r) => nav(`/dashboard/support/${r.id}`)} empty={<EmptyState title={t("nothing_here")} action={<Button onClick={() => setOpen(true)}>{t("new_ticket")}</Button>} />} columns={[
          { key: "ticket_no", header: "#", render: (r) => `#${r.ticket_no}` },
          { key: "subject", header: t("subject") },
          { key: "category", header: t("category"), render: (r) => <span className="capitalize">{r.category}</span> },
          { key: "status", header: t("status"), render: (r) => <StatusBadge status={r.status} /> },
          { key: "updated_at", header: "Updated", render: (r) => dateTime(r.updated_at, lang) },
        ]} />
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={t("new_ticket")} footer={<><Button variant="outline" onClick={() => setOpen(false)}>{t("cancel")}</Button><Button loading={busy} onClick={create}>{t("submit")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("category")}><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c} className="capitalize">{c}</option>)}</Select></Field>
          <Field label={t("subject")} error={errors.subject}><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label={t("message")} error={errors.message}><Textarea value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

export function TicketDetail() {
  const { id } = useParams();
  const { t, lang } = useApp();
  const qc = useQueryClient();
  const { handle } = useApiErrors();
  const q = useQuery({ queryKey: ["ticket", id], queryFn: () => api(`/support/tickets/${id}`) });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  if (!q.data) return <PageLoader />;
  const send = async () => {
    setBusy(true);
    try { await post(`/support/tickets/${id}/reply`, { message: msg }); setMsg(""); qc.invalidateQueries({ queryKey: ["ticket", id] }); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  const close = async () => { await post(`/support/tickets/${id}/close`); qc.invalidateQueries({ queryKey: ["ticket", id] }); };
  const tk = q.data.ticket;
  return (
    <div className="space-y-6">
      <PageHeader title={`#${tk.ticket_no} · ${tk.subject}`} subtitle={<span className="capitalize">{tk.category}</span>}
        action={<><StatusBadge status={tk.status} />{tk.status !== "closed" && <Button size="sm" variant="outline" onClick={close}>{t("close_ticket")}</Button>}<Link to="/dashboard/support"><Button size="sm" variant="ghost">Back</Button></Link></>} />
      <Card>
        <div className="space-y-4">
          {q.data.messages.map((m: any) => (
            <div key={m.id} className={clsx("max-w-[85%] rounded-2xl px-4 py-3 text-sm", m.sender_type === "user" ? "ml-auto bg-brand-500 text-white" : "bg-slate-100 dark:bg-white/5")}>
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p className={clsx("mt-1 text-[11px]", m.sender_type === "user" ? "text-white/70" : "text-slate-400")}>{m.sender_type === "admin" ? "Support · " : ""}{dateTime(m.created_at, lang)}</p>
            </div>
          ))}
        </div>
        {tk.status !== "closed" && (
          <div className="mt-6 flex gap-2">
            <Textarea className="min-h-[60px]" placeholder={t("message")} value={msg} onChange={(e) => setMsg(e.target.value)} />
            <Button loading={busy} disabled={!msg.trim()} onClick={send}>{t("send")}</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
