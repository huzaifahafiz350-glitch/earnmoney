import { useQuery } from "@tanstack/react-query";
import { ArrowUpFromLine, CalendarClock, Clock, Coins, PlaySquare, TrendingUp, Wallet } from "lucide-react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Card, EmptyState, ErrorState, PageHeader, PageLoader, Stat, StatusBadge } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app";
import { date, dateTime, money, num } from "../../lib/format";

export const TXN_LABEL: Record<string, string> = {
  ad_reward_pending: "Ad reward (pending)", ad_reward_credit: "Ad reward", ad_reward_reversal: "Reward reversed",
  membership_payment: "Membership payment", membership_refund: "Refund", withdrawal_reserve: "Withdrawal requested",
  withdrawal_release: "Withdrawal returned", withdrawal_payout: "Withdrawal paid", admin_adjustment: "Adjustment",
};

export default function Overview() {
  const { t, lang } = useApp();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api("/account/dashboard") });
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <PageLoader />;
  const d = q.data;
  const w = d.wallet ?? {};
  const pct = d.today.limit ? Math.min(100, (d.today.completed / d.today.limit) * 100) : 0;
  const chart = (d.earnings_chart as any[]).map((r) => ({ day: r.day.slice(5), credited: r.credited / 100, pending: r.pending / 100 }));
  return (
    <div className="space-y-6">
      <PageHeader title={`${t("welcome")}, ${d.user.full_name.split(" ")[0]} 👋`} subtitle={`ID: ${d.user.user_code}`} action={<Link to="/dashboard/ads"><Button><PlaySquare className="h-4 w-4" />{t("watch_ads")}</Button></Link>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("available_balance")} value={money(w.available, lang)} icon={<Wallet className="h-4 w-4" />} tone="brand" />
        <Stat label={t("pending_rewards")} value={money(w.pending, lang)} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <Stat label={t("total_earnings")} value={money(w.total_earned, lang)} icon={<TrendingUp className="h-4 w-4" />} tone="indigo" />
        <Stat label={t("total_withdrawn")} value={money(w.total_withdrawn, lang)} icon={<ArrowUpFromLine className="h-4 w-4" />} tone="sky" />
        <Stat label={t("todays_earnings")} value={money(d.today.earned, lang)} icon={<Coins className="h-4 w-4" />} />
        <Stat label={t("todays_ads")} value={`${num(d.today.completed, lang)} / ${num(d.today.limit, lang)}`} icon={<PlaySquare className="h-4 w-4" />} />
        <Stat label={t("active_membership")} value={d.membership?.package_name ?? "—"} icon={<CalendarClock className="h-4 w-4" />} />
        <Stat label={t("expires")} value={d.membership ? date(d.membership.expires_at, lang) : "—"} icon={<CalendarClock className="h-4 w-4" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={t("earnings_overview")}>
          {chart.length ? (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={chart} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-slate-200 dark:text-white/5" />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis tickLine={false} axisLine={false} fontSize={12} width={40} />
                  <Tooltip formatter={(v: any) => `৳${Number(v).toFixed(2)}`} cursor={{ fill: "rgba(148,163,184,0.1)" }} />
                  <Bar dataKey="credited" name={t("credited")} stackId="a" fill="#257de0" radius={[0, 0, 0, 0]} stroke="var(--color-white, #fff)" strokeWidth={1} />
                  <Bar dataKey="pending" name={t("pending")} stackId="a" fill="#00b894" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              <div className="mt-2 flex gap-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[#257de0]" />{t("credited")}</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[#00b894]" />{t("pending")}</span></div>
            </div>
          ) : <EmptyState title={t("nothing_here")} description={t("disclaimer")} />}
        </Card>

        <div className="space-y-6">
          <Card title={t("daily_progress")}>
            <p className="text-3xl font-bold">{num(d.today.completed, lang)}<span className="text-base font-medium text-slate-400"> / {num(d.today.limit, lang)}</span></p>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5"><div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} /></div>
            {!d.membership && <Link to="/dashboard/membership"><Button className="mt-4 w-full" variant="outline">{t("choose_plan")}</Button></Link>}
          </Card>
          <Card title={t("withdrawals")} action={<Link to="/dashboard/withdrawals" className="text-xs font-semibold text-brand-600">{t("view_all")}</Link>}>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">In progress</dt><dd className="font-semibold">{money(d.withdrawals?.in_progress, lang)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Paid</dt><dd className="font-semibold">{money(d.withdrawals?.paid, lang)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Requests</dt><dd className="font-semibold">{num(d.withdrawals?.total, lang)}</dd></div>
            </dl>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("recent_transactions")} padded={false} action={<Link to="/dashboard/wallet" className="text-xs font-semibold text-brand-600">{t("view_all")}</Link>}>
          {d.recent_transactions.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-white/5">
              {d.recent_transactions.map((x: any) => (
                <li key={x.id} className="flex items-center justify-between px-5 py-3 text-sm">
                  <div><p className="font-medium">{TXN_LABEL[x.txn_type] ?? x.txn_type}</p><p className="text-xs text-slate-500">{dateTime(x.created_at, lang)}</p></div>
                  <span className="font-semibold tabular-nums">{money(x.amount, lang)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title={t("nothing_here")} />}
        </Card>
        <Card title={t("notifications")} padded={false} action={<Link to="/dashboard/notifications" className="text-xs font-semibold text-brand-600">{t("view_all")}</Link>}>
          {d.notifications.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-white/5">
              {d.notifications.map((n: any) => (
                <li key={n.id} className="px-5 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2"><p className="font-medium">{n.title}</p>{!n.read_at && <StatusBadge status="new" />}</div>
                  <p className="text-slate-500">{n.body}</p>
                </li>
              ))}
            </ul>
          ) : <EmptyState title={t("nothing_here")} />}
        </Card>
      </div>
    </div>
  );
}
