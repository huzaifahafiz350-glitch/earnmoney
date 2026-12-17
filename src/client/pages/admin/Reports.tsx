import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart } from "recharts";
import { Card, PageHeader, PageLoader, StatusBadge, Table, Tabs } from "../../components/ui";
import { money, num } from "../../lib/format";
import { useAdminQuery } from "./common";
import { DateRange, defaultRange } from "./Dashboard";

const S1 = "#257de0", S2 = "#00b894"; // validated categorical slots 1 & 3

function Legend({ items }: { items: [string, string][] }) {
  return <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500">{items.map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}</div>;
}

export default function Reports() {
  const [r, setR] = useState(defaultRange());
  const [g, setG] = useState<"day" | "week" | "month">("day");
  const [view, setView] = useState<"chart" | "table">("chart");
  const q = useAdminQuery<any>(`/reports/analytics?from=${r.from}&to=${r.to}&granularity=${g}`);
  if (!q.data) return <PageLoader />;
  const rows = (q.data.series as any[]).map((x) => ({ ...x, membership: x.membership_revenue / 100, ad: x.ad_revenue / 100, rewards: x.rewards_credited / 100, withdrawals: x.withdrawals_paid / 100 }));
  const tip = (v: any) => `৳${Number(v).toLocaleString()}`;
  return (
    <div className="space-y-6">
      <PageHeader title="Reports & Analytics" action={<DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} />} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={g} onChange={setG} tabs={[{ value: "day", label: "Daily" }, { value: "week", label: "Weekly" }, { value: "month", label: "Monthly" }]} />
        <Tabs value={view} onChange={setView} tabs={[{ value: "chart", label: "Charts" }, { value: "table", label: "Table" }]} />
      </div>
      {view === "chart" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Revenue: membership vs verified advertising">
            <div className="h-64"><ResponsiveContainer><LineChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b833" /><XAxis dataKey="period" fontSize={11} tickLine={false} axisLine={false} /><YAxis fontSize={11} tickLine={false} axisLine={false} width={48} /><Tooltip formatter={tip} />
              <Line type="monotone" dataKey="membership" name="Membership" stroke={S1} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="ad" name="Advertising" stroke={S2} strokeWidth={2} dot={false} activeDot={{ r: 4 }} /></LineChart></ResponsiveContainer></div>
            <Legend items={[[S1, "Membership"], [S2, "Advertising (platform share)"]]} />
          </Card>
          <Card title="User growth (sign-ups)">
            <div className="h-64"><ResponsiveContainer><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b833" /><XAxis dataKey="period" fontSize={11} tickLine={false} axisLine={false} /><YAxis fontSize={11} tickLine={false} axisLine={false} width={32} allowDecimals={false} /><Tooltip cursor={{ fill: "#94a3b81a" }} /><Bar dataKey="signups" name="Sign-ups" fill={S1} radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
          </Card>
          <Card title="Rewards credited vs withdrawals paid">
            <div className="h-64"><ResponsiveContainer><LineChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b833" /><XAxis dataKey="period" fontSize={11} tickLine={false} axisLine={false} /><YAxis fontSize={11} tickLine={false} axisLine={false} width={48} /><Tooltip formatter={tip} />
              <Line type="monotone" dataKey="rewards" name="Rewards" stroke={S1} strokeWidth={2} dot={false} /><Line type="monotone" dataKey="withdrawals" name="Withdrawals" stroke={S2} strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>
            <Legend items={[[S1, "Rewards credited"], [S2, "Withdrawals paid"]]} />
          </Card>
          <Card title="Verified ad completions">
            <div className="h-64"><ResponsiveContainer><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b833" /><XAxis dataKey="period" fontSize={11} tickLine={false} axisLine={false} /><YAxis fontSize={11} tickLine={false} axisLine={false} width={32} allowDecimals={false} /><Tooltip cursor={{ fill: "#94a3b81a" }} /><Bar dataKey="ad_completions" name="Completions" fill={S1} radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
          </Card>
        </div>
      ) : (
        <Card padded={false}>
          <Table rowKey="period" rows={q.data.series} columns={[
            { key: "period", header: "Period" }, { key: "signups", header: "Sign-ups", render: (x) => num(x.signups) },
            { key: "membership_revenue", header: "Membership", render: (x) => money(x.membership_revenue) }, { key: "ad_revenue", header: "Ad revenue", render: (x) => money(x.ad_revenue) },
            { key: "rewards_credited", header: "Rewards", render: (x) => money(x.rewards_credited) }, { key: "withdrawals_paid", header: "Withdrawals", render: (x) => money(x.withdrawals_paid) },
            { key: "ad_completions", header: "Completions", render: (x) => num(x.ad_completions) },
          ]} />
        </Card>
      )}
      <Card title="Campaign performance" padded={false}>
        <Table rows={q.data.campaigns} columns={[
          { key: "title", header: "Campaign", render: (c) => <div><p className="font-medium">{c.title}</p><p className="text-xs text-slate-500">{c.advertiser_name}</p></div> },
          { key: "status", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
          { key: "budget_funded", header: "Reward budget", render: (c) => money(c.budget_funded) },
          { key: "budget_spent", header: "Used", render: (c) => money(c.budget_spent) },
          { key: "remaining", header: "Remaining", render: (c) => money(c.remaining) },
          { key: "completions", header: "Completions", render: (c) => num(c.completions) },
          { key: "credited", header: "Credited", render: (c) => money(c.credited) },
        ]} />
      </Card>
    </div>
  );
}
