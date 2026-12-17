import { useState } from "react";
import { Alert, Button, Card, Field, Input, Modal, PageHeader, Pagination, Select, StatusBadge, Table, Tabs, Textarea, Toggle, useApiErrors, useUi } from "../../components/ui";
import { api, del, post, put } from "../../lib/api";
import { dateTime, money, num } from "../../lib/format";
import { useAction, useAdminQuery, toPoishaInput } from "./common";
import { useQueryClient } from "@tanstack/react-query";

// ───────── Packages ─────────
const emptyPkg = { name: "", name_bn: "", description: "", description_bn: "", price: "", duration_days: 30, daily_ad_limit: 5, reward_eligible: true, is_active: true, display_order: 0 };

export function Packages() {
  const r = useAdminQuery<any>("/packages");
  const { run, confirm } = useAction();
  const { errors, handle, setErrors } = useApiErrors();
  const qc = useQueryClient();
  const { toast } = useUi();
  const [edit, setEdit] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErrors({});
    const body = { ...edit, price: toPoishaInput(String(edit.price)), duration_days: Number(edit.duration_days), daily_ad_limit: Number(edit.daily_ad_limit), display_order: Number(edit.display_order) };
    delete body.id;
    try { edit.id ? await put(`/admin/packages/${edit.id}`, body) : await post("/admin/packages", body); toast("Package saved"); setEdit(null); qc.invalidateQueries({ queryKey: ["admin"] }); qc.invalidateQueries({ queryKey: ["packages"] }); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Membership packages" subtitle="Prices are placeholders until you approve them. Existing memberships keep the terms they were bought with." action={<Button onClick={() => setEdit({ ...emptyPkg })}>New package</Button>} />
      <Card padded={false}>
        <Table rows={r.data?.packages} columns={[
          { key: "display_order", header: "#" },
          { key: "name", header: "Name", render: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-slate-500">{p.name_bn}</p></div> },
          { key: "price", header: "Price", render: (p) => money(p.price) },
          { key: "duration_days", header: "Duration", render: (p) => `${p.duration_days} days` },
          { key: "daily_ad_limit", header: "Daily ads" },
          { key: "reward_eligible", header: "Rewards", render: (p) => (p.reward_eligible ? "Eligible" : "No") },
          { key: "active_members", header: "Active members" },
          { key: "is_active", header: "Status", render: (p) => <StatusBadge status={p.is_active ? "active" : "inactive"} /> },
          { key: "actions", header: "", render: (p) => <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setEdit({ ...p, price: p.price / 100, reward_eligible: !!p.reward_eligible, is_active: !!p.is_active })}>Edit</Button>
            <Button size="sm" variant="outline" onClick={() => run("t" + p.id, () => put(`/admin/packages/${p.id}`, { ...p, name_bn: p.name_bn ?? "", reward_eligible: !!p.reward_eligible, is_active: !p.is_active }), p.is_active ? "Disabled" : "Enabled")}>{p.is_active ? "Disable" : "Enable"}</Button>
            <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: "Delete package?", body: "It's hidden from customers. Existing memberships and payment history are kept.", danger: true, confirmText: "Delete" })) run("d" + p.id, () => del(`/admin/packages/${p.id}`), "Deleted"); }}>Delete</Button>
          </div> },
        ]} />
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit package" : "New package"} wide footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
        {edit && <div className="grid gap-4 md:grid-cols-2">
          <Field label="Name (English)" error={errors.name}><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Name (বাংলা)"><Input value={edit.name_bn ?? ""} onChange={(e) => setEdit({ ...edit, name_bn: e.target.value })} /></Field>
          <Field label="Price (৳)" error={errors.price}><Input type="number" step="0.01" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></Field>
          <Field label="Duration (days)" error={errors.duration_days}><Input type="number" value={edit.duration_days} onChange={(e) => setEdit({ ...edit, duration_days: e.target.value })} /></Field>
          <Field label="Daily ad limit" error={errors.daily_ad_limit}><Input type="number" value={edit.daily_ad_limit} onChange={(e) => setEdit({ ...edit, daily_ad_limit: e.target.value })} /></Field>
          <Field label="Display order"><Input type="number" value={edit.display_order} onChange={(e) => setEdit({ ...edit, display_order: e.target.value })} /></Field>
          <Field label="Description (English)" className="md:col-span-2"><Textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Description (বাংলা)" className="md:col-span-2"><Textarea value={edit.description_bn} onChange={(e) => setEdit({ ...edit, description_bn: e.target.value })} /></Field>
          <Toggle checked={edit.reward_eligible} onChange={(v) => setEdit({ ...edit, reward_eligible: v })} label="Reward eligible" />
          <Toggle checked={edit.is_active} onChange={(v) => setEdit({ ...edit, is_active: v })} label="Active (visible for purchase)" />
        </div>}
      </Modal>
    </div>
  );
}

// ───────── Campaigns ─────────
const emptyCampaign = { advertiser_name: "", advertiser_email: "", advertiser_phone: "", title: "", description: "", platform_fee_bps: 3000, start_at: "", end_at: "" };
const toLocal = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() + 6 * 3600e3).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v + ":00+06:00").toISOString() : null);

export function Campaigns() {
  const r = useAdminQuery<any>("/campaigns");
  const { run } = useAction();
  const { errors, handle, setErrors } = useApiErrors();
  const { toast } = useUi();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<any>(null);
  const [fund, setFund] = useState<any>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const d = useAdminQuery<any>(`/campaigns/${detail}`, !!detail);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErrors({});
    const body = { ...edit, platform_fee_bps: Number(edit.platform_fee_bps), start_at: fromLocal(edit.start_at), end_at: fromLocal(edit.end_at) };
    delete body.id;
    try { edit.id ? await put(`/admin/campaigns/${edit.id}`, body) : await post("/admin/campaigns", body); toast("Campaign saved"); setEdit(null); qc.invalidateQueries({ queryKey: ["admin"] }); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  const doFund = async () => {
    setBusy(true); setErrors({});
    try { const res = await post(`/admin/campaigns/${fund.id}/fund`, { source: fund.source, gross_amount: toPoishaInput(fund.gross), payment_method: fund.payment_method, payment_reference: fund.payment_reference, note: fund.note || undefined, confirm_verified: fund.confirm });
      toast(`Funded: ${money(res.reward_budget)} reward budget, ${money(res.platform_fee)} ad revenue`); setFund(null); qc.invalidateQueries({ queryKey: ["admin"] }); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  const feePreview = fund ? Math.floor((toPoishaInput(fund.gross) * fund.fee_bps) / 10000) : 0;
  return (
    <div className="space-y-6">
      <PageHeader title="Advertiser campaigns" subtitle="Rewards can only be paid from a campaign's verified, funded budget." action={<Button onClick={() => setEdit({ ...emptyCampaign })}>New campaign</Button>} />
      <Card padded={false}>
        <Table rows={r.data?.campaigns} onRowClick={(c) => setDetail(c.id)} columns={[
          { key: "title", header: "Campaign", render: (c) => <div><p className="font-medium">{c.title}</p><p className="text-xs text-slate-500">{c.advertiser_name}</p></div> },
          { key: "status", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
          { key: "gross_funded", header: "Gross funded", render: (c) => money(c.gross_funded) },
          { key: "platform_revenue", header: "Ad revenue", render: (c) => money(c.platform_revenue) },
          { key: "budget_remaining", header: "Budget left", render: (c) => <span className="font-semibold">{money(c.budget_remaining)}</span> },
          { key: "ad_count", header: "Ads" },
          { key: "actions", header: "", render: (c) => <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" onClick={() => setFund({ id: c.id, title: c.title, fee_bps: c.platform_fee_bps, source: "advertiser", gross: "", payment_method: "bank", payment_reference: "", note: "", confirm: false })}>Add funding</Button>
            {c.status !== "active" ? <Button size="sm" variant="outline" onClick={() => run("a" + c.id, () => post(`/admin/campaigns/${c.id}/status`, { status: "active" }), "Activated")}>Activate</Button>
              : <Button size="sm" variant="outline" onClick={() => run("p" + c.id, () => post(`/admin/campaigns/${c.id}/status`, { status: "paused" }), "Paused")}>Pause</Button>}
            <Button size="sm" variant="ghost" onClick={() => setEdit({ ...c, start_at: toLocal(c.start_at), end_at: toLocal(c.end_at), advertiser_email: c.advertiser_email ?? "", advertiser_phone: c.advertiser_phone ?? "" })}>Edit</Button>
          </div> },
        ]} />
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit campaign" : "New campaign"} wide footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
        {edit && <div className="grid gap-4 md:grid-cols-2">
          <Field label="Advertiser name" error={errors.advertiser_name}><Input value={edit.advertiser_name} onChange={(e) => setEdit({ ...edit, advertiser_name: e.target.value })} /></Field>
          <Field label="Campaign title" error={errors.title}><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Advertiser email" error={errors.advertiser_email}><Input value={edit.advertiser_email} onChange={(e) => setEdit({ ...edit, advertiser_email: e.target.value })} /></Field>
          <Field label="Advertiser phone"><Input value={edit.advertiser_phone} onChange={(e) => setEdit({ ...edit, advertiser_phone: e.target.value })} /></Field>
          <Field label="Platform share (%)" hint="Share of each funding kept as advertising revenue. The rest becomes reward budget."><Input type="number" min={0} max={100} value={edit.platform_fee_bps / 100} onChange={(e) => setEdit({ ...edit, platform_fee_bps: Math.round(Number(e.target.value) * 100) })} /></Field>
          <div />
          <Field label="Start (Dhaka time)"><Input type="datetime-local" value={edit.start_at} onChange={(e) => setEdit({ ...edit, start_at: e.target.value })} /></Field>
          <Field label="End (Dhaka time)"><Input type="datetime-local" value={edit.end_at} onChange={(e) => setEdit({ ...edit, end_at: e.target.value })} /></Field>
          <Field label="Description" className="md:col-span-2"><Textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
        </div>}
      </Modal>

      <Modal open={!!fund} onClose={() => setFund(null)} title={`Record verified funding · ${fund?.title ?? ""}`} footer={<><Button variant="outline" onClick={() => setFund(null)}>Cancel</Button><Button loading={busy} disabled={!fund?.confirm} onClick={doFund}>Record funding</Button></>}>
        {fund && <div className="space-y-4">
          <Alert tone="warning">Only record money that has actually arrived in the business account. Never fund rewards with membership fees.</Alert>
          <Field label="Source"><Select value={fund.source} onChange={(e) => setFund({ ...fund, source: e.target.value })}><option value="advertiser">Advertiser payment</option><option value="business_funds">Independent business funds (e.g. investor or sponsorship)</option></Select></Field>
          <Field label="Gross amount received (৳)" error={errors.gross_amount}><Input type="number" step="0.01" value={fund.gross} onChange={(e) => setFund({ ...fund, gross: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Payment method" error={errors.payment_method}><Input value={fund.payment_method} onChange={(e) => setFund({ ...fund, payment_method: e.target.value })} /></Field>
            <Field label="Payment reference (bank/bKash Trx ID)" error={errors.payment_reference}><Input value={fund.payment_reference} onChange={(e) => setFund({ ...fund, payment_reference: e.target.value })} /></Field>
          </div>
          <Field label="Note"><Input value={fund.note} onChange={(e) => setFund({ ...fund, note: e.target.value })} /></Field>
          {Number(fund.gross) > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">Ad revenue: <b>{money(feePreview)}</b> · Reward budget: <b>{money(toPoishaInput(fund.gross) - feePreview)}</b></p>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 accent-emerald-500" checked={fund.confirm} onChange={(e) => setFund({ ...fund, confirm: e.target.checked })} />I confirm this payment has been received and verified.</label>
        </div>}
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={d.data?.campaign.title ?? "Campaign"} wide>
        {d.data && <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><p className="text-slate-500">Reward budget</p><p className="font-semibold">{money(d.data.campaign.budget_funded)}</p></div>
            <div><p className="text-slate-500">Used</p><p className="font-semibold">{money(d.data.campaign.budget_spent)}</p></div>
            <div><p className="text-slate-500">Remaining</p><p className="font-semibold">{money(d.data.campaign.budget_remaining)}</p></div>
            <div><p className="text-slate-500">Ledger balance</p><p className="font-semibold">{money(d.data.ledger_budget_balance)}</p></div>
          </div>
          <p className="font-semibold">Fundings</p>
          <Table rows={d.data.fundings} columns={[
            { key: "created_at", header: "Date", render: (f) => dateTime(f.created_at) }, { key: "source", header: "Source" }, { key: "gross_amount", header: "Gross", render: (f) => money(f.gross_amount) },
            { key: "platform_fee", header: "Ad revenue", render: (f) => money(f.platform_fee) }, { key: "reward_budget", header: "Reward budget", render: (f) => money(f.reward_budget) },
            { key: "payment_reference", header: "Reference" }, { key: "verified_by_name", header: "Verified by" },
          ]} />
        </div>}
      </Modal>
    </div>
  );
}

// ───────── Advertisements ─────────
const emptyAd = { campaign_id: "", ad_type: "sponsored", network_provider: "", title: "", title_bn: "", description: "", image_url: "", target_url: "", video_url: "", duration_seconds: 30, reward: "", daily_view_limit: 1000, per_user_daily_limit: 1, eligible_package_ids: [] as string[], start_at: "", end_at: "", status: "active" };

export function Ads() {
  const r = useAdminQuery<any>("/ads");
  const camps = useAdminQuery<any>("/campaigns");
  const pkgs = useAdminQuery<any>("/packages");
  const { run, confirm } = useAction();
  const { errors, handle, setErrors } = useApiErrors();
  const { toast } = useUi();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    const fd = new FormData(); fd.append("file", file);
    try { const res = await api("/admin/uploads", { method: "POST", form: fd }); setEdit((e: any) => ({ ...e, image_url: res.url })); toast("Image uploaded"); }
    catch (e: any) { toast(e.message, "error"); }
  };
  const save = async () => {
    setBusy(true); setErrors({});
    const body = { ...edit, reward_amount: toPoishaInput(edit.reward), duration_seconds: Number(edit.duration_seconds), daily_view_limit: Number(edit.daily_view_limit), per_user_daily_limit: Number(edit.per_user_daily_limit), start_at: fromLocal(edit.start_at), end_at: fromLocal(edit.end_at), network_provider: edit.network_provider || null };
    delete body.id; delete body.reward;
    try { edit.id ? await put(`/admin/ads/${edit.id}`, body) : await post("/admin/ads", body); toast("Advertisement saved"); setEdit(null); qc.invalidateQueries({ queryKey: ["admin"] }); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Advertisements" action={<Button onClick={() => setEdit({ ...emptyAd, campaign_id: camps.data?.campaigns[0]?.id ?? "" })}>New advertisement</Button>} />
      <Alert tone="info">Don't reward clicks or views on third-party ad networks (including Google AdSense) unless that network explicitly allows rewarded views. Use "network" type only for approved rewarded-ad partners with signed callbacks.</Alert>
      <Card padded={false}>
        <Table rows={r.data?.ads} columns={[
          { key: "title", header: "Advertisement", render: (a) => <div className="flex items-center gap-3">{a.image_url && <img src={a.image_url} className="h-10 w-16 rounded object-cover" alt="" />}<div><p className="font-medium">{a.title}</p><p className="text-xs text-slate-500">{a.campaign_title} · {a.ad_type}</p></div></div> },
          { key: "reward_amount", header: "Reward", render: (a) => money(a.reward_amount) },
          { key: "duration_seconds", header: "Duration", render: (a) => `${a.duration_seconds}s` },
          { key: "limits", header: "Limits", render: (a) => <span className="text-xs">{num(a.daily_view_limit)}/day · {a.per_user_daily_limit}/user</span> },
          { key: "completions", header: "Completions", render: (a) => num(a.completions) },
          { key: "budget_remaining", header: "Campaign budget", render: (a) => <div><p>{money(a.budget_remaining)}</p><StatusBadge status={a.campaign_status} /></div> },
          { key: "status", header: "Status", render: (a) => <StatusBadge status={a.status} /> },
          { key: "actions", header: "", render: (a) => <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setEdit({ ...a, reward: a.reward_amount / 100, eligible_package_ids: JSON.parse(a.eligible_package_ids || "[]"), start_at: toLocal(a.start_at), end_at: toLocal(a.end_at), title_bn: a.title_bn ?? "", image_url: a.image_url ?? "", target_url: a.target_url ?? "", video_url: a.video_url ?? "", network_provider: a.network_provider ?? "" })}>Edit</Button>
            <Button size="sm" variant="outline" onClick={() => run("t" + a.id, () => post(`/admin/ads/${a.id}/toggle`), "Updated")}>{a.status === "active" ? "Disable" : "Enable"}</Button>
            <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: "Delete advertisement?", body: "Viewing and reward history is kept.", danger: true, confirmText: "Delete" })) run("d" + a.id, () => del(`/admin/ads/${a.id}`), "Deleted"); }}>Delete</Button>
          </div> },
        ]} />
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? "Edit advertisement" : "New advertisement"} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
        {edit && <div className="grid gap-4 md:grid-cols-2">
          <Field label="Campaign" error={errors.campaign_id}><Select value={edit.campaign_id} onChange={(e) => setEdit({ ...edit, campaign_id: e.target.value })}><option value="">Select…</option>{camps.data?.campaigns.map((c: any) => <option key={c.id} value={c.id}>{c.title} ({money(c.budget_remaining)} left)</option>)}</Select></Field>
          <Field label="Type"><Select value={edit.ad_type} onChange={(e) => setEdit({ ...edit, ad_type: e.target.value })}><option value="sponsored">Advertiser-sponsored</option><option value="admin">Admin-created</option><option value="network">Approved rewarded-ad network</option></Select></Field>
          {edit.ad_type === "network" && <Field label="Network provider id" error={errors.network_provider} hint="Used in the callback URL /api/ads/network-callback/<id>"><Input value={edit.network_provider} onChange={(e) => setEdit({ ...edit, network_provider: e.target.value })} /></Field>}
          <Field label="Title (English)" error={errors.title}><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Title (বাংলা)"><Input value={edit.title_bn} onChange={(e) => setEdit({ ...edit, title_bn: e.target.value })} /></Field>
          <Field label="Description" className="md:col-span-2"><Textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Image URL" error={errors.image_url} hint={<label className="cursor-pointer text-brand-600">Upload image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>}><Input value={edit.image_url} onChange={(e) => setEdit({ ...edit, image_url: e.target.value })} /></Field>
          <Field label="Video URL (YouTube or https mp4)" error={errors.video_url}><Input value={edit.video_url} onChange={(e) => setEdit({ ...edit, video_url: e.target.value })} /></Field>
          <Field label="Advertiser URL" error={errors.target_url}><Input value={edit.target_url} onChange={(e) => setEdit({ ...edit, target_url: e.target.value })} /></Field>
          <Field label="Watch duration (seconds)" error={errors.duration_seconds}><Input type="number" value={edit.duration_seconds} onChange={(e) => setEdit({ ...edit, duration_seconds: e.target.value })} /></Field>
          <Field label="Reward per completion (৳)" error={errors.reward_amount}><Input type="number" step="0.01" value={edit.reward} onChange={(e) => setEdit({ ...edit, reward: e.target.value })} /></Field>
          <Field label="Daily view limit (all users)" error={errors.daily_view_limit}><Input type="number" value={edit.daily_view_limit} onChange={(e) => setEdit({ ...edit, daily_view_limit: e.target.value })} /></Field>
          <Field label="Max completions per user per day"><Input type="number" min={1} max={10} value={edit.per_user_daily_limit} onChange={(e) => setEdit({ ...edit, per_user_daily_limit: e.target.value })} /></Field>
          <Field label="Status"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
          <Field label="Start (Dhaka time)"><Input type="datetime-local" value={edit.start_at} onChange={(e) => setEdit({ ...edit, start_at: e.target.value })} /></Field>
          <Field label="End (Dhaka time)"><Input type="datetime-local" value={edit.end_at} onChange={(e) => setEdit({ ...edit, end_at: e.target.value })} /></Field>
          <Field label="Eligible packages (none selected = all reward-eligible packages)" className="md:col-span-2">
            <div className="flex flex-wrap gap-3">{pkgs.data?.packages.map((p: any) => (
              <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-emerald-500" checked={edit.eligible_package_ids.includes(p.id)} onChange={(e) => setEdit({ ...edit, eligible_package_ids: e.target.checked ? [...edit.eligible_package_ids, p.id] : edit.eligible_package_ids.filter((x: string) => x !== p.id) })} />{p.name}</label>
            ))}</div>
          </Field>
        </div>}
      </Modal>
    </div>
  );
}

export function AdViews() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const r = useAdminQuery<any>(`/ad-views?page=${page}&limit=50${status ? `&status=${status}` : ""}`);
  return (
    <div className="space-y-6">
      <PageHeader title="Ad viewing history" />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: "", label: "All" }, { value: "completed", label: "Completed" }, { value: "started", label: "In progress" }, { value: "rejected", label: "Rejected" }, { value: "expired", label: "Expired" }]} />
      <Card padded={false}>
        <Table rows={r.data?.views} columns={[
          { key: "started_at", header: "Started", render: (v) => dateTime(v.started_at) },
          { key: "user", header: "User", render: (v) => <div><p className="font-medium">{v.full_name}</p><p className="font-mono text-xs text-slate-500">{v.user_code}</p></div> },
          { key: "title", header: "Ad" },
          { key: "status", header: "Status", render: (v) => <StatusBadge status={v.status} /> },
          { key: "heartbeats", header: "Presence", render: (v) => `${v.heartbeats} hb / ${v.required_seconds}s` },
          { key: "verification_method", header: "Verified by", render: (v) => v.verification_method ?? "—" },
          { key: "ip", header: "IP", render: (v) => <span className="font-mono text-xs">{v.ip}</span> },
          { key: "reject_reason", header: "Reason", render: (v) => v.reject_reason ?? "" },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(r.data?.views.length ?? 0) === 50} />
      </Card>
    </div>
  );
}
