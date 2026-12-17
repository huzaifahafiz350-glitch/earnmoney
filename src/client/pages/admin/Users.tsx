import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, PageLoader, Pagination, Select, Stat, StatusBadge, Table, Tabs, Textarea } from "../../components/ui";
import { newIdempotencyKey } from "../../lib/api";
import { useAdmin } from "../../lib/admin";
import { date, dateTime, money } from "../../lib/format";
import { useAction, useAdminQuery, toPoishaInput } from "./common";

export default function Users() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const r = useAdminQuery<any>(`/users?page=${page}&limit=25&q=${encodeURIComponent(search)}&status=${status}`);
  return (
    <div className="space-y-6">
      <PageHeader title="Users" subtitle={r.data ? `${r.data.total} total` : undefined} />
      <Card padded={false}>
        <form className="flex flex-wrap gap-2 border-b border-slate-100 p-4 dark:border-white/5" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(q); }}>
          <Input className="!w-72" placeholder="Name, email, phone or user ID" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="!w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></Select>
          <Button type="submit" variant="outline">Search</Button>
        </form>
        <Table rows={r.data?.users} onRowClick={(u) => nav(`/admin/users/${u.id}`)} columns={[
          { key: "user_code", header: "ID", render: (u) => <span className="font-mono text-xs">{u.user_code}</span> },
          { key: "full_name", header: "Name", render: (u) => <div><p className="font-medium">{u.full_name}</p><p className="text-xs text-slate-500">{u.email}</p></div> },
          { key: "phone", header: "Phone" },
          { key: "active_package", header: "Membership", render: (u) => u.active_package ?? "—" },
          { key: "available", header: "Available", render: (u) => money(u.available) },
          { key: "status", header: "Status", render: (u) => <div className="flex gap-1"><StatusBadge status={u.status} />{u.open_fraud > 0 && <Badge tone="red">fraud {u.open_fraud}</Badge>}</div> },
          { key: "created_at", header: "Joined", render: (u) => date(u.created_at) },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(r.data?.users.length ?? 0) === 25} />
      </Card>
    </div>
  );
}

export function UserDetail() {
  const { id } = useParams();
  const { can } = useAdmin();
  const { run, busy, confirm, post } = useAction();
  const r = useAdminQuery<any>(`/users/${id}`);
  const [tab, setTab] = useState("ads");
  const [note, setNote] = useState("");
  const [adj, setAdj] = useState<null | { direction: "credit" | "debit"; amount: string; reason: string }>(null);
  if (!r.data) return <PageLoader />;
  const { user, wallet } = r.data;
  const toggleStatus = async () => {
    const suspend = user.status === "active";
    const c = await confirm({ title: suspend ? "Suspend account" : "Restore account", body: suspend ? "The customer is signed out and can't log in. Financial history is kept." : "The customer will be able to log in again.", danger: suspend, requireReason: true, confirmText: suspend ? "Suspend" : "Restore" });
    if (c) run("status", () => post(`/admin/users/${id}/status`, { status: suspend ? "suspended" : "active", reason: c.reason }), suspend ? "Account suspended" : "Account restored");
  };
  return (
    <div className="space-y-6">
      <PageHeader title={user.full_name} subtitle={<span className="font-mono">{user.user_code} · {user.email} · {user.phone}</span>} action={<>
        <StatusBadge status={user.status} />
        {can("users.manage") && <Button size="sm" variant={user.status === "active" ? "danger" : "primary"} loading={busy === "status"} onClick={toggleStatus}>{user.status === "active" ? "Suspend" : "Activate"}</Button>}
        {can("users.manage") && user.locked_until && <Button size="sm" variant="outline" onClick={() => run("unlock", () => post(`/admin/users/${id}/unlock`), "Unlocked")}>Unlock login</Button>}
        {can("wallet.adjust") && <Button size="sm" variant="outline" onClick={() => setAdj({ direction: "credit", amount: "", reason: "" })}>Adjust balance</Button>}
        <Link to="/admin/users"><Button size="sm" variant="ghost">Back</Button></Link>
      </>} />
      {user.suspended_reason && <Alert tone="warning">Suspended: {user.suspended_reason}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Available" value={money(wallet?.available)} tone="brand" />
        <Stat label="Pending" value={money(wallet?.pending)} tone="amber" />
        <Stat label="Reserved" value={money(wallet?.reserved)} tone="sky" />
        <Stat label="Total earned" value={money(wallet?.total_earned)} tone="indigo" />
        <Stat label="Withdrawn" value={money(wallet?.total_withdrawn)} />
      </div>
      <Card>
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-slate-500">Joined</dt><dd>{dateTime(user.created_at)}</dd></div>
          <div><dt className="text-slate-500">Last login</dt><dd>{dateTime(user.last_login_at)}</dd></div>
          <div><dt className="text-slate-500">Email verified</dt><dd>{user.email_verified_at ? "Yes" : "No"}</dd></div>
          <div><dt className="text-slate-500">Phone verified</dt><dd>{user.phone_verified_at ? "Yes" : "No"}</dd></div>
          <div><dt className="text-slate-500">Referral code</dt><dd className="font-mono">{user.referral_code}</dd></div>
          <div><dt className="text-slate-500">Referred users</dt><dd>{r.data.referrals}</dd></div>
          <div><dt className="text-slate-500">Failed logins</dt><dd>{user.failed_logins}</dd></div>
          <div><dt className="text-slate-500">Language</dt><dd>{user.language}</dd></div>
        </dl>
      </Card>
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: "ads", label: "Ad history" }, { value: "wallet", label: "Wallet history" }, { value: "memberships", label: "Memberships" },
        { value: "payments", label: "Payments" }, { value: "withdrawals", label: "Withdrawals" }, { value: "notes", label: `Notes (${r.data.notes.length})` }, { value: "fraud", label: `Fraud (${r.data.fraud_events.length})` },
      ]} />
      <Card padded={false}>
        {tab === "ads" && <Table rows={r.data.ad_history} columns={[
          { key: "started_at", header: "Started", render: (x) => dateTime(x.started_at) }, { key: "title", header: "Ad" },
          { key: "status", header: "Session", render: (x) => <StatusBadge status={x.status} /> }, { key: "heartbeats", header: "Heartbeats" },
          { key: "amount", header: "Reward", render: (x) => x.amount ? money(x.amount) : "—" }, { key: "reward_status", header: "Reward status", render: (x) => <StatusBadge status={x.reward_status} /> },
          { key: "ip", header: "IP", render: (x) => <span className="font-mono text-xs">{x.ip}</span> }, { key: "reject_reason", header: "Note", render: (x) => x.reject_reason ?? "" },
        ]} />}
        {tab === "wallet" && <Table rows={r.data.transactions} columns={[
          { key: "created_at", header: "Date", render: (x) => dateTime(x.created_at) }, { key: "txn_type", header: "Type" },
          { key: "amount", header: "Amount", render: (x) => money(x.amount) }, { key: "description", header: "Description" }, { key: "created_by", header: "By", render: (x) => <span className="font-mono text-xs">{x.created_by}</span> },
        ]} />}
        {tab === "memberships" && <Table rows={r.data.memberships} columns={[
          { key: "package_name", header: "Package" }, { key: "price", header: "Price", render: (x) => money(x.price) }, { key: "status", header: "Status", render: (x) => <StatusBadge status={x.status} /> },
          { key: "starts_at", header: "Starts", render: (x) => date(x.starts_at) }, { key: "expires_at", header: "Expires", render: (x) => date(x.expires_at) },
        ]} />}
        {tab === "payments" && <Table rows={r.data.payments} columns={[
          { key: "created_at", header: "Date", render: (x) => dateTime(x.created_at) }, { key: "provider", header: "Provider" }, { key: "amount", header: "Amount", render: (x) => money(x.amount) },
          { key: "provider_txn_id", header: "Trx ID", render: (x) => <span className="font-mono text-xs">{x.provider_txn_id ?? "—"}</span> }, { key: "status", header: "Status", render: (x) => <StatusBadge status={x.status} /> },
        ]} />}
        {tab === "withdrawals" && <Table rows={r.data.withdrawals} columns={[
          { key: "created_at", header: "Date", render: (x) => dateTime(x.created_at) }, { key: "method", header: "Method" }, { key: "account_number", header: "Number" },
          { key: "amount", header: "Amount", render: (x) => money(x.amount) }, { key: "status", header: "Status", render: (x) => <StatusBadge status={x.status} /> }, { key: "payout_reference", header: "Reference" },
        ]} />}
        {tab === "notes" && (
          <div className="p-5">
            {can("users.notes") && <div className="mb-4 flex gap-2"><Textarea className="min-h-[60px]" placeholder="Internal note (not visible to customer)" value={note} onChange={(e) => setNote(e.target.value)} /><Button disabled={note.trim().length < 2} loading={busy === "note"} onClick={async () => { if (await run("note", () => post(`/admin/users/${id}/notes`, { note }), "Note added")) setNote(""); }}>Add</Button></div>}
            <ul className="space-y-3">{r.data.notes.map((n: any) => <li key={n.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5"><p className="whitespace-pre-wrap">{n.note}</p><p className="mt-1 text-xs text-slate-500">{n.admin_name} · {dateTime(n.created_at)}</p></li>)}</ul>
          </div>
        )}
        {tab === "fraud" && <Table rows={r.data.fraud_events} columns={[
          { key: "created_at", header: "Date", render: (x) => dateTime(x.created_at) }, { key: "event_type", header: "Type" }, { key: "severity", header: "Severity", render: (x) => <StatusBadge status={x.severity} /> },
          { key: "details", header: "Details", render: (x) => <code className="text-xs">{x.details}</code> }, { key: "status", header: "Status", render: (x) => <StatusBadge status={x.status} /> },
        ]} />}
      </Card>
      <Modal open={!!adj} onClose={() => setAdj(null)} title="Manual balance adjustment" footer={<>
        <Button variant="outline" onClick={() => setAdj(null)}>Cancel</Button>
        <Button loading={busy === "adj"} disabled={!adj || adj.reason.trim().length < 10 || !Number(adj.amount)} onClick={async () => {
          if (await run("adj", () => post(`/admin/users/${id}/adjust`, { direction: adj!.direction, amount: toPoishaInput(adj!.amount), reason: adj!.reason }, { "Idempotency-Key": newIdempotencyKey() }), "Adjustment recorded")) setAdj(null);
        }}>Record adjustment</Button>
      </>}>
        {adj && <div className="space-y-4">
          <Alert tone="warning">Adjustments are permanent ledger entries, are counted as a business expense, and are written to the audit log with your name.</Alert>
          <Field label="Direction"><Select value={adj.direction} onChange={(e) => setAdj({ ...adj, direction: e.target.value as any })}><option value="credit">Credit (add to balance)</option><option value="debit">Debit (remove from balance)</option></Select></Field>
          <Field label="Amount (৳)"><Input type="number" step="0.01" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} /></Field>
          <Field label="Reason (min 10 characters)"><Textarea value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}
