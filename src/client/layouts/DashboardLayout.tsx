import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Bell, CreditCard, Gauge, HeadphonesIcon, LogOut, PlaySquare, User, Wallet, ArrowUpFromLine } from "lucide-react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { Brand, Prefs } from "../components/Brand";
import { Alert, PageLoader } from "../components/ui";
import { api, post } from "../lib/api";
import { useApp } from "../lib/app";

export function DashboardLayout() {
  const { t, user, refreshUser, bootstrap, pick } = useApp();
  const loc = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const unread = useQuery({ queryKey: ["notif-count"], queryFn: () => api("/account/notifications").then((r) => r.unread as number), enabled: !!user, refetchInterval: 60_000 });
  if (user === undefined) return <div className="p-8"><PageLoader /></div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;

  const items = [
    { to: "/dashboard", label: t("overview"), icon: Gauge, end: true },
    { to: "/dashboard/ads", label: t("watch_ads"), icon: PlaySquare },
    { to: "/dashboard/membership", label: t("membership"), icon: CreditCard },
    { to: "/dashboard/wallet", label: t("wallet"), icon: Wallet },
    { to: "/dashboard/withdrawals", label: t("withdrawals"), icon: ArrowUpFromLine },
    { to: "/dashboard/notifications", label: t("notifications"), icon: Bell, badge: unread.data },
    { to: "/dashboard/support", label: t("support"), icon: HeadphonesIcon },
    { to: "/dashboard/profile", label: t("profile"), icon: User },
  ];
  const logout = async () => { await post("/auth/logout").catch(() => {}); qc.clear(); refreshUser(); nav("/login"); };
  const maint = bootstrap?.settings.maintenance;

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white px-4 py-5 lg:flex dark:border-white/5 dark:bg-ink-900">
        <Brand to="/dashboard" />
        <nav className="mt-8 flex-1 space-y-1">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => clsx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition", isActive ? "bg-brand-500/10 text-brand-700 dark:text-brand-400" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5")}>
              <i.icon className="h-4.5 w-4.5 h-[18px] w-[18px]" /> <span className="flex-1">{i.label}</span>
              {!!i.badge && <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{i.badge}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-white/5">
          <p className="font-semibold">{user.full_name}</p>
          <p className="text-slate-500">ID: {user.user_code}</p>
        </div>
        <button onClick={logout} className="mt-2 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"><LogOut className="h-[18px] w-[18px]" />{t("logout")}</button>
      </aside>
      <div className="min-w-0 flex-1 pb-24 lg:pb-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/85 px-4 backdrop-blur-xl lg:px-8 dark:border-white/5 dark:bg-ink-950/85">
          <div className="lg:hidden"><Brand to="/dashboard" /></div>
          <div className="hidden text-sm text-slate-500 lg:block">{t("welcome")}, <span className="font-semibold text-slate-800 dark:text-slate-100">{user.full_name}</span></div>
          <div className="flex items-center gap-1">
            <Prefs />
            <Link to="/dashboard/notifications" className="relative rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/5" aria-label={t("notifications")}>
              <Bell className="h-5 w-5" />{!!unread.data && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500" />}
            </Link>
            <button onClick={logout} className="rounded-lg p-2 hover:bg-slate-100 lg:hidden dark:hover:bg-white/5" aria-label={t("logout")}><LogOut className="h-5 w-5" /></button>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
          {maint?.enabled && <div className="mb-4"><Alert tone="warning">{pick(maint, "message")}</Alert></div>}
          <Outlet />
        </main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-white/10 dark:bg-ink-900/95">
        {[items[0], items[1], items[3], items[4], items[7]].map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => clsx("flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium", isActive ? "text-brand-600 dark:text-brand-400" : "text-slate-500")}>
            <i.icon className="h-5 w-5" />{i.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
