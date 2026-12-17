import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Check } from "lucide-react";
import { Link } from "react-router";
import { Button, ErrorState, Skeleton } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app";
import { money, num } from "../../lib/format";

export function PackageCard({ pkg, highlight, action }: { pkg: any; highlight?: boolean; action?: React.ReactNode }) {
  const { lang, t, pick } = useApp();
  return (
    <div className={clsx("card relative flex flex-col p-7", highlight && "ring-2 ring-brand-500")}>
      {highlight && <span className="absolute -top-3 left-6 rounded-full bg-brand-500 px-3 py-0.5 text-xs font-semibold text-white">{lang === "bn" ? "জনপ্রিয়" : "Popular"}</span>}
      <h3 className="text-lg font-semibold">{pick(pkg, "name")}</h3>
      <p className="mt-3 text-4xl font-extrabold tracking-tight">{money(pkg.price, lang)}</p>
      <p className="text-sm text-slate-500">{num(pkg.duration_days, lang)} {t("per_month")}</p>
      <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">{pick(pkg, "description")}</p>
      <ul className="mt-5 flex-1 space-y-2.5 text-sm">
        <li className="flex gap-2"><Check className="h-4 w-4 text-brand-500" />{num(pkg.daily_ad_limit, lang)} {t("daily_ads")}</li>
        <li className="flex gap-2"><Check className="h-4 w-4 text-brand-500" />{pkg.reward_eligible ? (lang === "bn" ? "যোগ্য বিজ্ঞাপনে পুরস্কার" : "Eligible for sponsored-ad rewards") : (lang === "bn" ? "পুরস্কার নেই" : "No reward eligibility")}</li>
        <li className="flex gap-2"><Check className="h-4 w-4 text-brand-500" />{lang === "bn" ? "বিকাশ/নগদ/রকেটে উত্তোলন" : "Withdraw to bKash / Nagad / Rocket"}</li>
      </ul>
      <div className="mt-6">{action ?? <Link to="/dashboard/membership"><Button className="w-full" variant={highlight ? "primary" : "outline"}>{t("get_started")}</Button></Link>}</div>
    </div>
  );
}

export default function Packages() {
  const { t } = useApp();
  const q = useQuery({ queryKey: ["packages"], queryFn: () => api("/public/packages").then((r) => r.packages as any[]) });
  return (
    <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
      <h1 className="text-center text-4xl font-bold tracking-tight">{t("plans")}</h1>
      <p className="mx-auto mt-3 max-w-2xl text-center text-slate-500">{t("disclaimer")}</p>
      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data ? q.data.map((p, i) => <PackageCard key={p.id} pkg={p} highlight={i === 1} />) : [0, 1, 2].map((i) => <Skeleton key={i} className="h-80" />)}
      </div>
    </div>
  );
}
