import { useQuery } from "@tanstack/react-query";
import { Card, PageHeader, PageLoader, StatusBadge, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app";
import { dateTime, money } from "../../lib/format";
import { WithdrawButton } from "./Wallet";

export default function Withdrawals() {
  const { t, lang } = useApp();
  const w = useQuery({ queryKey: ["wallet"], queryFn: () => api("/wallet").then((r) => r.wallet) });
  const q = useQuery({ queryKey: ["withdrawals"], queryFn: () => api("/wallet/withdrawals") });
  if (!q.data || !w.data) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title={t("withdrawals")} subtitle={`${t("available_balance")}: ${money(w.data.available, lang)}`} action={<WithdrawButton available={w.data.available} />} />
      <Card padded={false}>
        <Table rows={q.data.withdrawals} columns={[
          { key: "created_at", header: t("date"), render: (r) => dateTime(r.created_at, lang) },
          { key: "method", header: t("method"), render: (r) => <span className="capitalize">{r.method}</span> },
          { key: "account_number", header: t("mobile_number"), render: (r) => <span className="font-mono">{r.account_number}</span> },
          { key: "amount", header: "Amount", render: (r) => <span className="font-semibold">{money(r.amount, lang)}</span> },
          { key: "status", header: t("status"), render: (r) => <StatusBadge status={r.status} /> },
          { key: "payout_reference", header: "Payment reference", render: (r) => r.payout_reference ? <span className="font-mono text-xs">{r.payout_reference}</span> : r.reject_reason ? <span className="text-xs text-rose-600">{r.reject_reason}</span> : "—" },
        ]} />
      </Card>
    </div>
  );
}
