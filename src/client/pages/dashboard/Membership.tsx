import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Alert, Button, Card, Field, Input, Modal, PageHeader, PageLoader, Select, StatusBadge, Table, Tabs, useApiErrors, useUi } from "../../components/ui";
import { api, post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { date, dateTime, money, num } from "../../lib/format";
import { PackageCard } from "../public/Packages";

export default function Membership() {
  const { t, lang, pick, bootstrap } = useApp();
  const qc = useQueryClient();
  const { toast } = useUi();
  const [sp] = useSearchParams();
  const m = useQuery({ queryKey: ["membership"], queryFn: () => api("/memberships") });
  const pkgs = useQuery({ queryKey: ["packages"], queryFn: () => api("/public/packages").then((r) => r.packages as any[]) });
  const methods = useQuery({ queryKey: ["payment-methods"], queryFn: () => api("/public/payment-methods").then((r) => r.methods as any[]) });
  const payments = useQuery({ queryKey: ["my-payments"], queryFn: () => api("/memberships/payments").then((r) => r.payments as any[]) });
  const [buying, setBuying] = useState<any>(null);
  const [provider, setProvider] = useState<"manual" | "uddoktapay">("manual");
  const [f, setF] = useState({ method: "bkash", sender_number: "", transaction_id: "" });
  const [busy, setBusy] = useState(false);
  const { errors, handle } = useApiErrors();
  const manual = methods.data?.find((x) => x.provider === "manual");
  const online = bootstrap?.online_payment_enabled;
  const status = sp.get("payment");

  const submit = async () => {
    setBusy(true);
    try {
      const r = await post("/memberships/purchase", provider === "manual" ? { provider, package_id: buying.id, ...f } : { provider, package_id: buying.id });
      if (r.payment_url) { window.location.href = r.payment_url; return; }
      toast(r.message ?? "Payment submitted for verification");
      setBuying(null); setF({ method: "bkash", sender_number: "", transaction_id: "" });
      qc.invalidateQueries({ queryKey: ["membership"] }); qc.invalidateQueries({ queryKey: ["my-payments"] });
    } catch (e) { handle(e); } finally { setBusy(false); }
  };

  if (!m.data) return <PageLoader />;
  const cur = m.data.current;
  return (
    <div className="space-y-6">
      <PageHeader title={t("membership")} subtitle={t("disclaimer")} />
      {status === "success" && <Alert tone="success">Payment verified. Your membership is active.</Alert>}
      {status === "pending" && <Alert tone="info">We're still confirming your payment with the gateway. This page will update once it's verified.</Alert>}
      {(status === "failed" || status === "cancelled") && <Alert tone="error">The payment was not completed. You have not been charged for a membership.</Alert>}
      {cur ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 via-emerald-600 to-indigo-700 p-6 text-white shadow-xl">
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
          <p className="text-sm text-white/70">{t("active_membership")}</p>
          <p className="mt-1 text-3xl font-bold">{cur.package_name}</p>
          <div className="mt-6 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div><p className="text-white/60">{t("daily_ads")}</p><p className="font-semibold">{num(cur.daily_ad_limit, lang)}</p></div>
            <div><p className="text-white/60">Started</p><p className="font-semibold">{date(cur.starts_at, lang)}</p></div>
            <div><p className="text-white/60">{t("expires")}</p><p className="font-semibold">{date(cur.expires_at, lang)}</p></div>
          </div>
        </div>
      ) : <Alert tone="info">{t("no_membership")}. {t("choose_plan")} below.</Alert>}

      <div className="grid gap-6 md:grid-cols-3">
        {pkgs.data?.map((p, i) => <PackageCard key={p.id} pkg={p} highlight={i === 1} action={<Button className="w-full" variant={i === 1 ? "primary" : "outline"} onClick={() => setBuying(p)}>{t("buy")} · {money(p.price, lang)}</Button>} />)}
      </div>

      <Card title="Membership & payment history" padded={false}>
        <Table rows={m.data.history} columns={[
          { key: "package_name", header: "Package" },
          { key: "price", header: "Price", render: (r) => money(r.price, lang) },
          { key: "status", header: t("status"), render: (r) => <StatusBadge status={r.status} /> },
          { key: "payment_status", header: "Payment", render: (r) => <StatusBadge status={r.payment_status} /> },
          { key: "expires_at", header: t("expires"), render: (r) => date(r.expires_at, lang) },
          { key: "created_at", header: t("date"), render: (r) => dateTime(r.created_at, lang) },
        ]} />
      </Card>
      {payments.data && payments.data.some((p) => p.refund_status) && <Alert tone="info">Refunds are shown with the status “refunded” above.</Alert>}

      <Modal open={!!buying} onClose={() => setBuying(null)} title={`${t("buy")} ${pick(buying, "name")} · ${money(buying?.price ?? 0, lang)}`}
        footer={<><Button variant="outline" onClick={() => setBuying(null)}>{t("cancel")}</Button><Button loading={busy} onClick={submit}>{provider === "manual" ? t("submit") : "Continue to payment"}</Button></>}>
        <div className="space-y-4">
          {online && <Tabs value={provider} onChange={setProvider} tabs={[{ value: "manual", label: "Send Money (manual)" }, { value: "uddoktapay", label: "Pay online" }]} />}
          {provider === "manual" ? (
            <>
              <Alert tone="info">{pick(manual, "instructions")}</Alert>
              {manual?.accounts?.length > 0 && (
                <ul className="space-y-1 text-sm">{manual.accounts.map((a: any) => <li key={a.method} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-white/5"><span className="capitalize">{a.method} ({a.type})</span><span className="font-mono font-semibold">{a.number}</span></li>)}</ul>
              )}
              <Field label={t("method")}><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="bkash">bKash</option><option value="nagad">Nagad</option><option value="rocket">Rocket</option></Select></Field>
              <Field label="Your sending number" error={errors.sender_number}><Input inputMode="tel" placeholder="01XXXXXXXXX" value={f.sender_number} onChange={(e) => setF({ ...f, sender_number: e.target.value })} /></Field>
              <Field label="Transaction ID (TrxID)" error={errors.transaction_id}><Input className="font-mono uppercase" value={f.transaction_id} onChange={(e) => setF({ ...f, transaction_id: e.target.value })} /></Field>
              <p className="text-xs text-slate-500">Your membership activates only after an admin confirms the money arrived.</p>
            </>
          ) : <Alert tone="info">You'll be redirected to the secure payment page. Your membership activates after our server verifies the payment with the gateway.</Alert>}
        </div>
      </Modal>
    </div>
  );
}
