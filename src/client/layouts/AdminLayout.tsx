import { useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import {
  Activity, BadgeDollarSign, Banknote, BarChart3, Bell, BookOpen, CreditCard, FileText, Gauge, Gift, HeadphonesIcon, KeyRound, LogOut,
  Megaphone, Menu, PlaySquare, Receipt, Settings, Share2, ShieldAlert, ShieldCheck, Users, Wallet, X, ScrollText, Landmark,
} from "lucide-react";
import { useState } from "react";
import { NavLink, Navigate, Outlet, useNavigate } from "react-router";
import { Brand, Prefs } from "../components/Brand";
import { PageLoader } from "../components/ui";
import { post } from "../lib/api";
import { AdminProvider, useAdmin } from "../lib/admin";

export const ADMIN_NAV = [
  { group: "Overview", items: [
    { to: "/admin", label: "Dashboard", icon: Gauge, perm: "dashboard.view", end: true },
    { to: "/admin/reports", label: "Reports & Analytics", icon: BarChart3, perm: "reports.view" },
  ] },
  { group: "Customers", items: [
    { to: "/admin/users", label: "Users", icon: Users, perm: "users.view" },
    { to: "/admin/support", label: "Customer Support", icon: HeadphonesIcon, perm: "support.manage" },
    { to: "/admin/notifications", label: "Notifications", icon: Bell, perm: "notifications.send" },
    { to: "/admin/fraud", label: "Fraud Alerts", icon: ShieldAlert, perm: "fraud.review" },
  ] },
  { group: "Catalog", items: [
    { to: "/admin/packages", label: "Membership Packages", icon: CreditCard, perm: "packages.manage" },
    { to: "/admin/campaigns", label: "Advertiser Campaigns", icon: Megaphone, perm: "campaigns.manage" },
    { to: "/admin/ads", label: "Advertisements", icon: PlaySquare, perm: "ads.manage" },
    { to: "/admin/ad-views", label: "Ad Viewing History", icon: Activity, perm: "ad_history.view" },
  ] },
  { group: "Finance", items: [
    { to: "/admin/rewards", label: "Reward Management", icon: Gift, perm: "rewards.review" },
    { to: "/admin/withdrawals", label: "Withdrawals", icon: Banknote, perm: "withdrawals.view" },
    { to: "/admin/payments", label: "Payments", icon: BadgeDollarSign, perm: "payments.view" },
    { to: "/admin/transactions", label: "Transactions", icon: Receipt, perm: "transactions.view" },
    { to: "/admin/wallets", label: "Wallet Management", icon: Wallet, perm: "transactions.view" },
    { to: "/admin/expenses", label: "Business Expenses", icon: Landmark, perm: "expenses.manage" },
  ] },
  { group: "Website", items: [
    { to: "/admin/content", label: "Website Content", icon: FileText, perm: "content.manage" },
    { to: "/admin/referrals", label: "Referral Settings", icon: Share2, perm: "referrals.manage" },
  ] },
  { group: "System", items: [
    { to: "/admin/gateways", label: "Payment Gateway", icon: KeyRound, perm: "gateway.manage" },
    { to: "/admin/settings", label: "General Settings", icon: Settings, perm: "settings.manage" },
    { to: "/admin/security", label: "Security Settings", icon: ShieldCheck, perm: "security.manage" },
    { to: "/admin/roles", label: "Admin Roles", icon: BookOpen, perm: "admins.manage" },
    { to: "/admin/audit", label: "Activity Logs", icon: ScrollText, perm: "audit.view" },
  ] },
];

function Shell() {
  const { admin, can, refresh } = useAdmin();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  if (admin === undefined) return <div className="p-8"><PageLoader /></div>;
  if (!admin) return <Navigate to="/admin/login" replace />;
  const logout = async () => { await post("/admin/auth/logout").catch(() => {}); qc.removeQueries({ queryKey: ["admin"] }); refresh(); nav("/admin/login"); };

  const sidebar = (
    <nav className="flex-1 space-y-5 overflow-y-auto pr-1">
      {ADMIN_NAV.map((g) => {
        const items = g.items.filter((i) => can(i.perm));
        if (!items.length) return null;
        return (
          <div key={g.group}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g.group}</p>
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} onClick={() => setOpen(false)}
                className={({ isActive }) => clsx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition", isActive ? "bg-brand-500/10 text-brand-700 dark:text-brand-400" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5")}>
                <i.icon className="h-4 w-4" />{i.label}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white px-3 py-5 lg:flex dark:border-white/5 dark:bg-ink-900">
        <div className="mb-6 px-2"><Brand to="/admin" /><p className="mt-1 text-xs font-semibold uppercase tracking-wider text-brand-600">Admin panel</p></div>
        {sidebar}
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 animate-slide-up flex-col bg-white px-3 py-5 dark:bg-ink-900">
            <div className="mb-4 flex items-center justify-between px-2"><Brand to="/admin" /><button onClick={() => setOpen(false)}><X className="h-5 w-5" /></button></div>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/85 px-4 backdrop-blur-xl lg:px-8 dark:border-white/5 dark:bg-ink-950/85">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Menu"><Menu className="h-5 w-5" /></button>
          <div className="text-sm text-slate-500">{admin.full_name} · <span className="font-medium capitalize">{admin.role_id.replace("_", " ")}</span></div>
          <div className="flex items-center gap-1"><Prefs /><button onClick={logout} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Log out"><LogOut className="h-5 w-5" /></button></div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8"><Outlet /></main>
      </div>
    </div>
  );
}

export function AdminLayout() {
  return <AdminProvider><Shell /></AdminProvider>;
}

/** Guard for individual admin pages. */
export function RequirePerm({ perm, children }: { perm: string; children: React.ReactNode }) {
  const { can } = useAdmin();
  if (!can(perm)) return <div className="card p-8 text-center text-sm text-slate-500">You don't have permission to view this page ({perm}).</div>;
  return <>{children}</>;
}
