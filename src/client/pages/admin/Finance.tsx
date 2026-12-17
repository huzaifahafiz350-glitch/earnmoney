import { useState } from "react";
import { useSearchParams } from "react-router";
import { Alert, Button, Card, Field, Input, Modal, PageHeader, Pagination, Select, Stat, StatusBadge, Table, Tabs } from "../../components/ui";
import { useAdmin } from "../../lib/admin";
import { dateTime, money, num } from "../../lib/format";
import { useAction, useAdminQuery, toPoishaInput } from "./common";

function Summary({ rows }: { rows?: { status: string; n: number; amount: number }[] }) {
  if (!rows?.length) return null;
  return <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">{rows.map((s) => <Stat key={s.status} label={s.status} value={money(s.amount)} hint={`${num(s.n)} items`} />)}</div>;
}

export function Rewards() {
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string[]>([]);
  const r = useAdminQuery<any>(`/rewards?status=${status}&page=${page}&limit=50`);
  const { run, confirm, post } = useAction();
  const rows = r.data?.rewards as any[] | undefined;
  return (
    <div className="space-y-6">
      <PageHeader title="Reward management" subtitle="Approve to credit the customer's available balance; reject to return the amount to the campaign budget. Historical records can't be edited." action={status === "pending" && sel.length > 0 && <Button onClick={async () => { await run("bulk", () => post("/admin/rewards/bulk-approve", { ids: sel }), `Processed ${sel.length}`); setSel([]); }}>Approve {sel.length} selected</Button>} />
      <Summary rows={r.data?.summary} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); setSel([]); }} tabs={["pending", "credited", "rejected", "all"].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} />
      <Card padded={false}>
        <Table rows={rows} columns={[
          ...(status === "pending" ? [{ key: "sel", header: <input type="checkbox" className="accent-emerald-500" checked={!!rows?.length && sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows!.map((x) => x.id) : [])} />, render: (x: any) => <input type="checkbox" className="accent-emerald-500" checked={sel.includes(x.id)} onChange={(e) => setSel(e.target.checked ? [...sel, x.id] : sel.filter((s) => s !== x.id))} /> }] : []),
          { key: "created_at", header: "Date", render: (x) => dateTime(x.created_at) },
          { key: "user", header: "User", render: (x) => <div><p className="font-medium">{x.full_name}</p><p className="font-mono text-xs text-slate-500">{x.user_code}</p></div> },
          { key: "ad_title", header: "Ad" },
          { key: "amount", header: "Amount", render: (x) => <b>{money(x.amount)}</b> },
          { key: "evidence", header: "Evidence", render: (x) => <span className="text-xs">{x.verification_method} · {x.heartbeats} hb / {x.required_seconds}s · <span className="font-mono">{x.ip}</span></span> },
          { key: "review_note", header: "Note", render: (x) => x.review_note ? <span className="text-xs text-amber-600">{x.review_note}</span> : "" },
          { key: "status", header: "Status", render: (x) => <StatusBadge status={x.status} /> },
          { key: "actions", header: "", render: (x) => x.status === "pending" && <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => run("a" + x.id, () => post(`/admin/rewards/${x.id}/approve`), "Reward credited")}>Approve</Button>
            <Button size="sm" variant="outline" onClick={async () => { const c = await confirm({ title: "Reject reward", danger: true, requireReason: true, confirmText: "Reject" }); if (c) run("r" + x.id, () => post(`/admin/rewards/${x.id}/reject`, { reason: c.reason }), "Rejected"); }}>Reject</Button>
          </div> },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(rows?.length ?? 0) === 50} />
      </Card>
    </div>
  );
}

export function Withdrawals() {
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const r = useAdminQuery<any>(`/withdrawals?page=${page}&limit=50${status ? `&status=${status}` : ""}`);
  const { can } = useAdmin();
  const { run, confirm, post, busy } = useAction();
  const [pay, setPay] = useState<any>(null);
  return (
    <div className="space-y-6">
      <PageHeader title="Withdrawals" subtitle="Funds are reserved when requested. Mark as paid only after the bKash/Nagad/Rocket transfer has actually been sent." />
      <Summary rows={r.data?.summary} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[["pending", "Pending"], ["approved", "Approved"], ["processing", "Processing"], ["paid", "Paid"], ["rejected", "Rejected"], ["", "All"]].map(([v, l]) => ({ value: v, label: l }))} />
      <Card padded={false}>
        <Table rows={r.data?.withdrawals} columns={[
          { key: "created_at", header: "Requested", render: (w) => dateTime(w.created_at) },
          { key: "user", header: "User", render: (w) => <div><p className="font-medium">{w.full_name}</p><p className="font-mono text-xs text-slate-500">{w.user_code}</p></div> },
          { key: "payout", header: "Payout to", render: (w) => <div><p className="capitalize">{w.method} · <span className="font-mono">{w.account_number}</span></p><p className="text-xs text-slate-500">{w.account_name}</p></div> },
          { key: "amount", header: "Amount", render: (w) => <b>{money(w.amount)}</b> },
          { key: "status", header: "Status", render: (w) => <div><StatusBadge status={w.status} />{w.approved_by_name && <p className="mt-0.5 text-[11px] text-slate-500">appr. {w.approved_by_name}</p>}</div> },
          { key: "payout_reference", header: "Reference / note", render: (w) => <div className="text-xs">{w.payout_reference && <p className="font-mono">{w.payout_reference}</p>}{w.reject_reason && <p className="text-rose-600">{w.reject_reason}</p>}{w.admin_note && <p className="text-slate-500">{w.admin_note}</p>}</div> },
          { key: "actions", header: "", render: (w) => <div className="flex flex-wrap justify-end gap-2">
            {can("withdrawals.process") && w.status === "pending" && <Button size="sm" loading={busy === "ap" + w.id} onClick={() => run("ap" + w.id, () => post(`/admin/withdrawals/${w.id}/approve`, {}), "Approved")}>Approve</Button>}
            {can("withdrawals.process") && w.status === "approved" && <Button size="sm" variant="outline" onClick={() => run("pr" + w.id, () => post(`/admin/withdrawals/${w.id}/processing`, {}), "Marked processing")}>Processing</Button>}
            {can("withdrawals.pay") && ["approved", "processing"].includes(w.status) && <Button size="sm" onClick={() => setPay({ id: w.id, ref: "", note: "", confirm: false, w })}>Mark paid</Button>}
            {can("withdrawals.process") && ["pending", "approved", "processing"].includes(w.status) && <Button size="sm" variant="ghost" onClick={async () => { const c = await confirm({ title: "Reject withdrawal", body: "The reserved amount returns to the customer's available balance.", requireReason: true, danger: true, confirmText: "Reject" }); if (c) run("rj" + w.id, () => post(`/admin/withdrawals/${w.id}/reject`, { reason: c.reason }), "Rejected and refunded to balance"); }}>Reject</Button>}
            {can("withdrawals.process") && <Button size="sm" variant="ghost" onClick={async () => { const c = await confirm({ title: "Add admin note", requireReason: true, confirmText: "Save note" }); if (c) run("n" + w.id, () => post(`/admin/withdrawals/${w.id}/note`, { note: c.reason }), "Note saved"); }}>Note</Button>}
          </div> },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(r.data?.withdrawals.length ?? 0) === 50} />
      </Card>
      <Modal open={!!pay} onClose={() => setPay(null)} title="Confirm payout" footer={<><Button variant="outline" onClick={() => setPay(null)}>Cancel</Button>
        <Button loading={busy === "pay"} disabled={!pay?.confirm || (pay?.ref ?? "").length < 6} onClick={async () => { if (await run("pay", () => post(`/admin/withdrawals/${pay.id}/paid`, { payout_reference: pay.ref, note: pay.note || undefined, confirm: true }), "Marked as paid")) setPay(null); }}>Mark paid</Button></>}>
        {pay && <div className="space-y-4 text-sm">
          <Alert tone="warning">Send <b>{money(pay.w.amount)}</b> to <b className="capitalize">{pay.w.method}</b> <b className="font-mono">{pay.w.account_number}</b> ({pay.w.account_name}) first, then enter the transaction ID from that transfer.</Alert>
          <Field label="Payout transaction ID"><Input className="font-mono uppercase" value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value })} /></Field>
          <Field label="Note (optional)"><Input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 accent-emerald-500" checked={pay.confirm} onChange={(e) => setPay({ ...pay, confirm: e.target.checked })} />I confirm the money was sent and the reference is correct.</label>
        </div>}
      </Modal>
    </div>
  );
}

export function Payments() {
  const [sp] = useSearchParams();
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [page, setPage] = useState(1);
  const r = useAdminQuery<any>(`/payments?page=${page}&limit=50${status ? `&status=${status}` : ""}`);
  const { can } = useAdmin();
  const { run, confirm, post } = useAction();
  const [refund, setRefund] = useState<any>(null);
  return (
    <div className="space-y-6">
      <PageHeader title="Payments" subtitle="Membership fees. Booked as membership revenue only, never as advertising revenue." />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[["", "All"], ["pending", "Pending"], ["completed", "Completed"], ["failed", "Failed"], ["refunded", "Refunded"], ["cancelled", "Cancelled"]].map(([v, l]) => ({ value: v, label: l }))} />
      <Card padded={false}>
        <Table rows={r.data?.payments} columns={[
          { key: "created_at", header: "Date", render: (p) => dateTime(p.created_at) },
          { key: "user", header: "User", render: (p) => <div><p className="font-medium">{p.full_name}</p><p className="font-mono text-xs text-slate-500">{p.user_code}</p></div> },
          { key: "package_name", header: "Package" },
          { key: "amount", header: "Amount", render: (p) => <b>{money(p.amount)}</b> },
          { key: "provider", header: "Provider", render: (p) => <div><p className="capitalize">{p.provider}</p><p className="text-xs text-slate-500">{p.payment_method} {p.sender_number}</p></div> },
          { key: "provider_txn_id", header: "Transaction ref", render: (p) => <span className="font-mono text-xs">{p.provider_txn_id ?? p.provider_ref ?? "—"}</span> },
          { key: "status", header: "Status", render: (p) => <div><StatusBadge status={p.status} />{p.admin_note && <p className="mt-0.5 text-[11px] text-slate-500">{p.admin_note}</p>}</div> },
          { key: "actions", header: "", render: (p) => <div className="flex justify-end gap-2">
            {can("payments.verify") && p.provider === "manual" && p.status === "pending" && <Button size="sm" onClick={async () => { if (await confirm({ title: "Verify manual payment", body: <>Confirm you found <b>{money(p.amount)}</b> from <b>{p.sender_number}</b> with Trx ID <b className="font-mono">{p.provider_txn_id}</b> in the {p.payment_method} merchant statement. This activates the membership.</>, confirmText: "Verified — activate" })) run("v" + p.id, () => post(`/admin/payments/${p.id}/verify`, { confirm: true }), "Payment verified, membership active"); }}>Verify</Button>}
            {can("payments.verify") && p.provider === "uddoktapay" && p.status === "pending" && p.provider_ref && <Button size="sm" variant="outline" onClick={() => run("rc" + p.id, () => post(`/admin/payments/${p.id}/recheck`), "Re-checked with gateway")}>Re-check</Button>}
            {can("payments.verify") && ["pending", "initiated"].includes(p.status) && <Button size="sm" variant="ghost" onClick={async () => { const c = await confirm({ title: "Reject payment", requireReason: true, danger: true, confirmText: "Reject" }); if (c) run("rj" + p.id, () => post(`/admin/payments/${p.id}/reject`, { reason: c.reason }), "Rejected"); }}>Reject</Button>}
            {can("payments.refund") && p.status === "completed" && <Button size="sm" variant="ghost" onClick={() => setRefund({ p, reason: "", ref: "", confirm: false })}>Refund</Button>}
          </div> },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(r.data?.payments.length ?? 0) === 50} />
      </Card>
      <Modal open={!!refund} onClose={() => setRefund(null)} title="Record refund" footer={<><Button variant="outline" onClick={() => setRefund(null)}>Cancel</Button>
        <Button variant="danger" disabled={!refund?.confirm || refund?.reason.length < 5 || refund?.ref.length < 4} onClick={async () => { if (await run("rf", () => post(`/admin/payments/${refund.p.id}/refund`, { reason: refund.reason, refund_reference: refund.ref, confirm: true }), "Refund recorded")) setRefund(null); }}>Record refund</Button></>}>
        {refund && <div className="space-y-4 text-sm">
          <Alert tone="warning">Send {money(refund.p.amount)} back to the customer first. Recording the refund ends the membership and reverses the revenue.</Alert>
          <Field label="Refund transaction ID"><Input value={refund.ref} onChange={(e) => setRefund({ ...refund, ref: e.target.value })} /></Field>
          <Field label="Reason"><Input value={refund.reason} onChange={(e) => setRefund({ ...refund, reason: e.target.value })} /></Field>
          <label className="flex gap-2"><input type="checkbox" className="accent-emerald-500" checked={refund.confirm} onChange={(e) => setRefund({ ...refund, confirm: e.target.checked })} />The refund has been sent.</label>
        </div>}
      </Modal>
    </div>
  );
}

const TYPES = ["", "ad_reward_pending", "ad_reward_credit", "ad_reward_reversal", "membership_payment", "membership_refund", "withdrawal_reserve", "withdrawal_release", "withdrawal_payout", "admin_adjustment", "campaign_funding", "business_expense"];

export function Transactions() {
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const r = useAdminQuery<any>(`/transactions?page=${page}&limit=50&type=${type}&q=${encodeURIComponent(search)}`);
  const d = useAdminQuery<any>(`/transactions/${open}`, !!open);
  return (
    <div className="space-y-6">
      <PageHeader title="Transactions" subtitle="Immutable journal. Corrections are new entries, never edits." />
      <Card padded={false}>
        <form className="flex flex-wrap gap-2 border-b border-slate-100 p-4 dark:border-white/5" onSubmit={(e) => { e.preventDefault(); setSearch(q); setPage(1); }}>
          <Select className="!w-56" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>{TYPES.map((t) => <option key={t} value={t}>{t || "All types"}</option>)}</Select>
          <Input className="!w-64" placeholder="Transaction ID, reference or user ID" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button variant="outline" type="submit">Search</Button>
        </form>
        <Table rows={r.data?.transactions} onRowClick={(t) => setOpen(t.id)} columns={[
          { key: "created_at", header: "Date", render: (t) => dateTime(t.created_at) },
          { key: "id", header: "Transaction ID", render: (t) => <span className="font-mono text-xs">{t.id}</span> },
          { key: "user", header: "User", render: (t) => t.user_code ? <span className="font-mono text-xs">{t.user_code}</span> : "system" },
          { key: "txn_type", header: "Type" },
          { key: "amount", header: "Amount", render: (t) => <b>{money(t.amount)}</b> },
          { key: "status", header: "Status", render: (t) => <StatusBadge status={t.status} /> },
          { key: "reference_id", header: "Reference", render: (t) => <span className="font-mono text-xs">{t.reference_id}</span> },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(r.data?.transactions.length ?? 0) === 50} />
      </Card>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Ledger entries" wide>
        {d.data && <div className="space-y-3 text-sm">
          <p className="text-slate-500">{d.data.transaction.description}</p>
          <Table rowKey="account_id" rows={d.data.entries} columns={[
            { key: "account_id", header: "Account", render: (e) => <div><p className="font-mono text-xs">{e.account_id}</p><p className="text-xs text-slate-500">{e.account_name}</p></div> },
            { key: "debit", header: "Debit", render: (e) => (e.debit ? money(e.debit) : "") },
            { key: "credit", header: "Credit", render: (e) => (e.credit ? money(e.credit) : "") },
          ]} />
        </div>}
      </Modal>
    </div>
  );
}

export function Wallets() {
  const h = useAdminQuery<any>("/ledger/health");
  return (
    <div className="space-y-6">
      <PageHeader title="Wallet management" subtitle="Balances are changed only by verified rewards, withdrawals or audited adjustments (from a user's profile)." />
      {h.data && <>
        <Alert tone={h.data.balanced && !h.data.wallet_mismatches.length ? "success" : "error"}>
          {h.data.balanced ? "Ledger is balanced" : "Ledger is NOT balanced"} · total debits {money(h.data.total_debits)} = credits {money(h.data.total_credits)} · {h.data.wallet_mismatches.length} wallet mismatches
        </Alert>
        <Card title="System accounts" padded={false}>
          <Table rows={h.data.system_accounts} columns={[
            { key: "id", header: "Account", render: (a) => <span className="font-mono text-xs">{a.id}</span> }, { key: "name", header: "Name" }, { key: "account_type", header: "Type" },
            { key: "balance", header: "Balance", render: (a) => <b>{money(a.account_type === "asset" || a.account_type === "expense" ? a.dr - a.cr : a.cr - a.dr)}</b> },
          ]} />
        </Card>
      </>}
    </div>
  );
}

export function Expenses() {
  const r = useAdminQuery<any>("/expenses");
  const { run, post } = useAction();
  const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
  const [f, setF] = useState({ category: "hosting", amount: "", incurred_on: today, description: "" });
  return (
    <div className="space-y-6">
      <PageHeader title="Business expenses" subtitle="Used for actual profit / loss. Entries are permanent." />
      <Card title="Record expense">
        <div className="grid gap-3 md:grid-cols-5">
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["hosting", "salaries", "marketing", "payment_fees", "office", "legal", "other"].map((c) => <option key={c} value={c}>{c}</option>)}</Select>
          <Input type="number" step="0.01" placeholder="Amount ৳" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <Input type="date" value={f.incurred_on} onChange={(e) => setF({ ...f, incurred_on: e.target.value })} />
          <Input placeholder="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <Button disabled={!Number(f.amount) || f.description.length < 3} onClick={async () => { if (await run("exp", () => post("/admin/expenses", { ...f, amount: toPoishaInput(f.amount) }), "Expense recorded")) setF({ ...f, amount: "", description: "" }); }}>Add</Button>
        </div>
      </Card>
      <Card padded={false}>
        <Table rows={r.data?.expenses} columns={[
          { key: "incurred_on", header: "Date" }, { key: "category", header: "Category" }, { key: "description", header: "Description" },
          { key: "amount", header: "Amount", render: (e) => <b>{money(e.amount)}</b> }, { key: "created_by_name", header: "Recorded by" },
        ]} />
      </Card>
    </div>
  );
}
