import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpFromLine, Clock, Lock, TrendingUp, Wallet as WalletIcon } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Modal, PageHeader, PageLoader, Pagination, Select, Stat, StatusBadge, Table, useApiErrors, useUi } from "../../components/ui";
import { api, newIdempotencyKey, post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { dateTime, money, toPoisha } from "../../lib/format";
import { Turnstile } from "../../lib/turnstile";
import { TXN_LABEL } from "./Overview";

const SIGN: Record<string, string> = { ad_reward_credit: "+", withdrawal_release: "+", withdrawal_reserve: "−", admin_adjustment: "±", ad_reward_pending: "", ad_reward_reversal: "", membership_payment: "", membership_refund: "", withdrawal_payout: "" };

export default function Wallet() {
  const { t, lang } = useApp();
  const [page, setPage] = useState(1);
  const [type, setType] = useState("");
  const w = useQuery({ queryKey: ["wallet"], queryFn: () => api("/wallet").then((r) => r.wallet) });
  const tx = useQuery({ queryKey: ["wallet-tx", page, type], queryFn: () => api(`/wallet/transactions?page=${page}&limit=20${type ? `&type=${type}` : ""}`).then((r) => r.transactions as any[]) });
  if (!w.data) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title={t("wallet")} action={<WithdrawButton available={w.data.available} />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("available_balance")} value={money(w.data.available, lang)} icon={<WalletIcon className="h-4 w-4" />} tone="brand" />
        <Stat label={t("pending_rewards")} value={money(w.data.pending, lang)} icon={<Clock className="h-4 w-4" />} tone="amber" hint="Awaiting review" />
        <Stat label="Reserved for withdrawal" value={money(w.data.reserved, lang)} icon={<Lock className="h-4 w-4" />} tone="sky" />
        <Stat label={t("total_earnings")} value={money(w.data.total_earned, lang)} icon={<TrendingUp className="h-4 w-4" />} tone="indigo" hint={`${t("total_withdrawn")}: ${money(w.data.total_withdrawn, lang)}`} />
      </div>
      <Card title="Transaction history" padded={false} action={
        <Select className="!w-auto !py-1.5 text-xs" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
          <option value="">All types</option>
          {Object.entries(TXN_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>}>
        <Table rows={tx.data} columns={[
          { key: "id", header: "Transaction ID", render: (r) => <span className="font-mono text-xs">{r.id.slice(0, 16)}…</span> },
          { key: "txn_type", header: t("type"), render: (r) => TXN_LABEL[r.txn_type] ?? r.txn_type },
          { key: "amount", header: "Amount", render: (r) => <span className="font-semibold tabular-nums">{SIGN[r.txn_type] ?? ""}{money(r.amount, lang)}</span> },
          { key: "status", header: t("status"), render: (r) => <StatusBadge status={r.status} /> },
          { key: "reference_id", header: "Reference", render: (r) => <span className="font-mono text-xs">{r.reference_id?.slice(0, 14) ?? "—"}</span> },
          { key: "created_at", header: t("date"), render: (r) => dateTime(r.created_at, lang) },
        ]} />
        <Pagination page={page} setPage={setPage} hasMore={(tx.data?.length ?? 0) === 20} />
      </Card>
    </div>
  );
}

export function WithdrawButton({ available }: { available: number }) {
  const { t, lang } = useApp();
  const { toast } = useUi();
  const qc = useQueryClient();
  const { errors, handle } = useApiErrors();
  const cfg = useQuery({ queryKey: ["withdrawals"], queryFn: () => api("/wallet/withdrawals") });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ method: "bkash", account_name: "", account_number: "", amount: "" });
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [key, setKey] = useState(newIdempotencyKey());
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const s = cfg.data?.settings;
  const submit = async () => {
    setBusy(true);
    try {
      await post("/wallet/withdrawals", { ...f, amount: toPoisha(f.amount), confirm: true, turnstile_token: token }, { "Idempotency-Key": key });
      toast("Withdrawal requested. The amount has been reserved.");
      setOpen(false); setStep("form"); setKey(newIdempotencyKey()); setF({ method: "bkash", account_name: "", account_number: "", amount: "" });
      ["wallet", "withdrawals", "wallet-tx", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e) { handle(e); setStep("form"); } finally { setBusy(false); }
  };
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={s && !s.enabled}><ArrowUpFromLine className="h-4 w-4" />{t("request_withdrawal")}</Button>
      <Modal open={open} onClose={() => { setOpen(false); setStep("form"); }} title={t("request_withdrawal")}
        footer={step === "form"
          ? <><Button variant="outline" onClick={() => setOpen(false)}>{t("cancel")}</Button><Button onClick={() => setStep("confirm")} disabled={!f.amount || !f.account_name || !f.account_number}>Review</Button></>
          : <><Button variant="outline" onClick={() => setStep("form")}>Back</Button><Button loading={busy} onClick={submit}>Confirm request</Button></>}>
        {step === "form" ? (
          <div className="space-y-4">
            <Alert tone="info">{t("available_balance")}: <b>{money(available, lang)}</b>{s && <> · Min {money(s.min_amount, lang)} · Max {money(s.max_amount, lang)}</>}</Alert>
            <Field label={t("method")}><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{(s?.methods ?? ["bkash", "nagad", "rocket"]).map((m: string) => <option key={m} value={m} className="capitalize">{m}</option>)}</Select></Field>
            <Field label={t("account_name")} error={errors.account_name}><Input value={f.account_name} onChange={(e) => setF({ ...f, account_name: e.target.value })} /></Field>
            <Field label={t("mobile_number")} error={errors.account_number}><Input inputMode="tel" placeholder="01XXXXXXXXX" value={f.account_number} onChange={(e) => setF({ ...f, account_number: e.target.value })} /></Field>
            <Field label={t("amount")} error={errors.amount}><Input type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <dl className="space-y-2 rounded-xl bg-slate-50 p-4 dark:bg-white/5">
              <div className="flex justify-between"><dt className="text-slate-500">{t("method")}</dt><dd className="font-semibold capitalize">{f.method}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">{t("account_name")}</dt><dd className="font-semibold">{f.account_name}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">{t("mobile_number")}</dt><dd className="font-mono font-semibold">{f.account_number}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Amount</dt><dd className="text-lg font-bold">{money(toPoisha(f.amount || 0), lang)}</dd></div>
            </dl>
            <p className="text-slate-500">The amount will be reserved immediately and sent after admin review. Double-check the number — payouts can't be reversed.</p>
            <Turnstile onToken={setToken} action="withdraw" />
          </div>
        )}
      </Modal>
    </>
  );
}
