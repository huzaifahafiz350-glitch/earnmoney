import { AlertTriangle, Banknote, CreditCard, Gift, Megaphone, TrendingDown, TrendingUp, Users, Wallet } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Alert, Card, ErrorState, Input, PageHeader, PageLoader, Stat } from "../../components/ui";
import { money, num } from "../../lib/format";
import { useAdminQuery } from "./common";

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (f: string, t: string) => void }) {
  const preset = (days: number) => {
    const end = new Date(Date.now() + 6 * 3600e3);
    const start = new Date(end.getTime() - (days - 1) * 86400e3);
    onChange(start.toISOString().slice(0, 10), end.toISOString().slice(0, 10));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {[["Today", 1], ["7d", 7], ["30d", 30], ["90d", 90]].map(([l, d]) => <button key={l} onClick={() => preset(d as number)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5">{l}</button>)}
      <Input type="date" className="!w-auto !py-1.5 text-xs" value={from} onChange={(e) => onChange(e.target.value, to)} />
      <span className="text-xs text-slate-400">to</span>
      <Input type="date" className="!w-auto !py-1.5 text-xs" value={to} onChange={(e) => onChange(from, e.target.value)} />
    </div>
  );
}

export const defaultRange = () => {
  const end = new Date(Date.now() + 6 * 3600e3);
  return { from: new Date(end.getTime() - 29 * 86400e3).toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
};

export default function AdminDashboard() {
  const [r, setR] = useState(defaultRange());
  const q = useAdminQuery<any>(`/reports/dashboard?from=${r.from}&to=${r.to}`);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <PageLoader />;
  const d = q.data;
  const net = d.profit.net;
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle={`${d.range.from} → ${d.range.to} (Asia/Dhaka)`} action={<DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} />} />
      {(d.alerts.manual_payments_to_verify > 0 || d.rewards_pending_count > 0 || d.withdrawals.open_count > 0 || d.alerts.open_fraud_events > 0) && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {d.alerts.manual_payments_to_verify > 0 && <Link to="/admin/payments?status=pending"><Alert tone="warning">{d.alerts.manual_payments_to_verify} manual payment(s) to verify</Alert></Link>}
          {d.rewards_pending_count > 0 && <Link to="/admin/rewards"><Alert tone="info">{d.rewards_pending_count} reward(s) awaiting review</Alert></Link>}
          {d.withdrawals.open_count > 0 && <Link to="/admin/withdrawals"><Alert tone="info">{d.withdrawals.open_count} open withdrawal(s) · {money(d.withdrawals.open_amount)}</Alert></Link>}
          {d.alerts.open_fraud_events > 0 && <Link to="/admin/fraud"><Alert tone="error">{d.alerts.open_fraud_events} open fraud alert(s)</Alert></Link>}
        </div>
      )}
      {d.alerts.business_funding_warning && <Alert tone="warning"><AlertTriangle className="mr-1 inline h-4 w-4" />Reward budgets funded from business money exceed advertiser funding in this period. Make sure rewards are not being paid from membership fees.</Alert>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Registered users" value={num(d.users.total)} hint={`${num(d.users.new_in_range)} new in range`} icon={<Users className="h-4 w-4" />} tone="indigo" />
        <Stat label="Active users" value={num(d.users.active)} hint={`${num(d.users.suspended)} suspended`} icon={<Users className="h-4 w-4" />} tone="brand" />
        <Stat label="Active memberships" value={num(d.active_memberships)} icon={<CreditCard className="h-4 w-4" />} tone="sky" />
        <Stat label="Active campaigns" value={num(d.active_campaigns)} hint={`Budget available ${money(d.available_campaign_budget)}`} icon={<Megaphone className="h-4 w-4" />} tone="amber" />
        <Stat label="Membership sales" value={money(d.membership_sales)} hint={`Refunds ${money(d.membership_refunds)}`} icon={<CreditCard className="h-4 w-4" />} />
        <Stat label="Verified advertising revenue" value={money(d.verified_ad_revenue)} hint={`Platform share of ${money(d.advertiser_funding_gross)} advertiser funding`} icon={<Megaphone className="h-4 w-4" />} tone="brand" />
        <Stat label="Rewards credited" value={money(d.rewards_credited)} hint={`Pending ${money(d.rewards_pending)}`} icon={<Gift className="h-4 w-4" />} tone="indigo" />
        <Stat label="Paid withdrawals" value={money(d.withdrawals.paid)} hint={`${num(d.withdrawals.requests)} requests in range`} icon={<Banknote className="h-4 w-4" />} tone="sky" />
      </div>
      <Card title="Actual business profit / loss">
        <div className="grid gap-6 md:grid-cols-4">
          <div><p className="text-xs uppercase text-slate-500">Revenue</p><p className="text-2xl font-bold">{money(d.profit.revenue)}</p></div>
          <div><p className="text-xs uppercase text-slate-500">Business expenses</p><p className="text-2xl font-bold">{money(d.business_expenses)}</p></div>
          <div><p className="text-xs uppercase text-slate-500">Manual adjustments</p><p className="text-2xl font-bold">{money(d.adjustment_expense)}</p></div>
          <div><p className="text-xs uppercase text-slate-500">Net</p><p className={`flex items-center gap-2 text-2xl font-bold ${net >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{net >= 0 ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}{money(net)}</p></div>
        </div>
        <p className="mt-4 text-xs text-slate-500">{d.profit.note}</p>
        <p className="mt-1 text-xs text-slate-500"><Wallet className="mr-1 inline h-3 w-3" />Advertiser-funded reward budgets are money held for members (a liability), so rewards are not counted as profit or expense.</p>
      </Card>
    </div>
  );
}
