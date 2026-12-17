import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, BarChart3, Lock, Megaphone, ShieldCheck, Wallet } from "lucide-react";
import { Link } from "react-router";
import { Button, Skeleton } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app";
import { PackageCard } from "./Packages";
import { FaqList } from "./Faq";

export default function Home() {
  const { bootstrap, pick, t, lang } = useApp();
  const hp = bootstrap?.settings.homepage;
  const pkgs = useQuery({ queryKey: ["packages"], queryFn: () => api("/public/packages").then((r) => r.packages as any[]) });
  const bn = lang === "bn";
  const features = [
    { icon: ShieldCheck, t: bn ? "বাজেট-সমর্থিত পুরস্কার" : "Budget-backed rewards", d: bn ? "প্রতিটি পুরস্কার যাচাইকৃত বিজ্ঞাপন বাজেট থেকে আসে।" : "Every reward is paid from a verified advertiser budget — never from other members' fees." },
    { icon: Lock, t: bn ? "নিরাপদ ওয়ালেট" : "Secure wallet", d: bn ? "নিরীক্ষাযোগ্য লেজার, প্রতিটি লেনদেনের রেকর্ড।" : "Double-entry ledger with an immutable record of every taka." },
    { icon: Wallet, t: bn ? "বিকাশ, নগদ, রকেট" : "bKash, Nagad, Rocket", d: bn ? "পছন্দের মোবাইল ব্যাংকিংয়ে উত্তোলন।" : "Withdraw to the mobile wallet you already use." },
    { icon: BarChart3, t: bn ? "স্বচ্ছ সীমা" : "Transparent limits", d: bn ? "দৈনিক সীমা ও পুরস্কার আগেই দেখানো হয়।" : "Daily limits and reward amounts are shown up front." },
  ];
  return (
    <div>
      <section className="relative overflow-hidden">
        <div className="hero-grid absolute inset-0" />
        <div className="absolute -top-40 left-1/2 h-[500px] w-[900px] -translate-x-1/2 rounded-full bg-gradient-to-r from-brand-500/25 via-indigo-500/20 to-sky-500/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:py-28">
          <div className="animate-slide-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-500/30 bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-700 dark:text-brand-400">
              <BadgeCheck className="h-3.5 w-3.5" /> {bn ? "দায়িত্বশীল রিওয়ার্ড প্ল্যাটফর্ম" : "Responsible rewards platform"}
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              {pick(hp, "hero_title") || "Get rewarded for your attention."}
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600 dark:text-slate-300">{pick(hp, "hero_subtitle")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register"><Button size="lg">{pick(hp, "cta_primary") || t("register")} <ArrowRight className="h-4 w-4" /></Button></Link>
              <Link to="/how-it-works"><Button size="lg" variant="outline">{pick(hp, "cta_secondary") || t("how")}</Button></Link>
            </div>
            <p className="mt-6 max-w-xl text-xs text-slate-500">{pick(hp, "disclaimer")}</p>
          </div>
          <div className="relative hidden lg:block">
            <div className="card relative rotate-1 p-6 shadow-2xl shadow-indigo-500/10">
              <div className="flex items-center justify-between"><p className="text-sm text-slate-500">{t("available_balance")}</p><Wallet className="h-5 w-5 text-brand-500" /></div>
              <p className="mt-2 text-4xl font-bold">৳ 0.00</p>
              <div className="mt-6 space-y-3">
                {[["Sponsored · Telecom offer", "৳5"], ["Sponsored · Fintech app", "৳4"], ["Sponsored · E-commerce", "৳3"]].map(([a, b]) => (
                  <div key={a} className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-sm dark:bg-white/5"><span>{a}</span><span className="font-semibold text-brand-600">{b}</span></div>
                ))}
              </div>
              <p className="mt-4 text-[11px] text-slate-400">{bn ? "উদাহরণ মাত্র। প্রকৃত পুরস্কার ক্যাম্পেইনের উপর নির্ভরশীল।" : "Illustration only. Actual rewards depend on live campaigns."}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <div key={f.t} className="card p-6">
              <span className="inline-flex rounded-xl bg-brand-500/10 p-2.5 text-brand-600 dark:text-brand-400"><f.icon className="h-5 w-5" /></span>
              <h3 className="mt-4 font-semibold">{f.t}</h3>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white py-16 dark:border-white/5 dark:bg-ink-900">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-center text-3xl font-bold tracking-tight">{t("how")}</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-4">
            {(bn
              ? ["অ্যাকাউন্ট খুলুন", "মেম্বারশিপ নিন — সার্ভার পেমেন্ট যাচাই করে", "যোগ্য বিজ্ঞাপন পুরোটা দেখুন", "যাচাইয়ের পর পুরস্কার ওয়ালেটে, তারপর উত্তোলন"]
              : ["Create your free account", "Pick a membership — the server verifies payment", "Watch eligible ads in full", "Verified rewards land in your wallet; withdraw anytime"]
            ).map((s, i) => (
              <div key={i} className="relative rounded-2xl border border-slate-200 p-6 dark:border-white/10">
                <span className="text-4xl font-black text-brand-500/30">0{i + 1}</span>
                <p className="mt-2 font-medium">{s}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {hp?.show_plans !== false && (
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <h2 className="text-center text-3xl font-bold tracking-tight">{t("plans")}</h2>
          <p className="mx-auto mt-2 max-w-2xl text-center text-sm text-slate-500">{t("disclaimer")}</p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {pkgs.data ? pkgs.data.map((p, i) => <PackageCard key={p.id} pkg={p} highlight={i === 1} />) : [0, 1, 2].map((i) => <Skeleton key={i} className="h-80" />)}
          </div>
        </section>
      )}

      {hp?.show_advertisers !== false && (
        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-ink-800 to-indigo-950 p-10 text-white">
            <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-brand-500/20 blur-3xl" />
            <Megaphone className="h-8 w-8 text-brand-400" />
            <h2 className="mt-4 text-3xl font-bold">{bn ? "বিজ্ঞাপনদাতা? আসল দর্শকের কাছে পৌঁছান।" : "Advertiser? Reach real, verified viewers."}</h2>
            <p className="mt-2 max-w-2xl text-slate-300">{bn ? "আপনার বাজেট শুধু যাচাইকৃত ভিউয়ে খরচ হয় এবং শেষ হলে ক্যাম্পেইন নিজে থেকেই থামে।" : "Your budget is spent only on server-verified views, and the campaign stops automatically when it runs out."}</p>
            <Link to="/advertisers"><Button className="mt-6" variant="secondary">{t("advertisers")} <ArrowRight className="h-4 w-4" /></Button></Link>
          </div>
        </section>
      )}

      {hp?.show_faq !== false && (
        <section className="mx-auto max-w-3xl px-4 pb-20 sm:px-6">
          <h2 className="mb-8 text-center text-3xl font-bold tracking-tight">{t("faq")}</h2>
          <FaqList />
        </section>
      )}
    </div>
  );
}
