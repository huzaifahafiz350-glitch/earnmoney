import { Menu, X } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { Brand, Prefs } from "../components/Brand";
import { Alert, Button } from "../components/ui";
import { useApp } from "../lib/app";

export function PublicLayout() {
  const { t, user, bootstrap, pick } = useApp();
  const [open, setOpen] = useState(false);
  const nav = [
    ["/", t("home")], ["/how-it-works", t("how")], ["/packages", t("plans")], ["/advertisers", t("advertisers")], ["/faq", t("faq")], ["/contact", t("contact")],
  ] as const;
  const maint = bootstrap?.settings.maintenance;
  const contact = bootstrap?.settings.contact ?? {};
  return (
    <div className="flex min-h-screen flex-col">
      {maint?.enabled && <div className="p-2"><Alert tone="warning">{pick(maint, "message")}</Alert></div>}
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl dark:border-white/5 dark:bg-ink-950/80">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <nav className="hidden items-center gap-1 lg:flex">
            {nav.map(([to, label]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => `rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? "text-brand-600 dark:text-brand-400" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"}`}>{label}</NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Prefs />
            <div className="hidden items-center gap-2 sm:flex">
              {user ? <Link to="/dashboard"><Button size="sm">{t("dashboard")}</Button></Link> : <>
                <Link to="/login"><Button size="sm" variant="ghost">{t("login")}</Button></Link>
                <Link to="/register"><Button size="sm">{t("register")}</Button></Link>
              </>}
            </div>
            <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          </div>
        </div>
        {open && (
          <div className="animate-fade-in border-t border-slate-200 px-4 py-3 lg:hidden dark:border-white/5">
            {nav.map(([to, label]) => <NavLink key={to} to={to} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-slate-100 dark:hover:bg-white/5">{label}</NavLink>)}
            <div className="mt-2 grid grid-cols-2 gap-2">
              {user ? <Link to="/dashboard" className="col-span-2" onClick={() => setOpen(false)}><Button className="w-full">{t("dashboard")}</Button></Link> : <>
                <Link to="/login" onClick={() => setOpen(false)}><Button variant="outline" className="w-full">{t("login")}</Button></Link>
                <Link to="/register" onClick={() => setOpen(false)}><Button className="w-full">{t("register")}</Button></Link>
              </>}
            </div>
          </div>
        )}
      </header>
      <main className="flex-1"><Outlet /></main>
      <footer className="border-t border-slate-200 bg-white dark:border-white/5 dark:bg-ink-900">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-4">
          <div className="md:col-span-2">
            <Brand />
            <p className="mt-3 max-w-md text-sm text-slate-500 dark:text-slate-400">{pick(bootstrap?.settings.site, "description")}</p>
            <p className="mt-4 max-w-md text-xs text-slate-400">{t("disclaimer")}</p>
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold">Legal</p>
            <ul className="space-y-2 text-sm text-slate-500 dark:text-slate-400">
              <li><Link to="/about" className="hover:text-brand-600">{t("about")}</Link></li>
              <li><Link to="/privacy" className="hover:text-brand-600">{t("privacy")}</Link></li>
              <li><Link to="/terms" className="hover:text-brand-600">{t("terms")}</Link></li>
              <li><Link to="/refund" className="hover:text-brand-600">{t("refund")}</Link></li>
              <li><Link to="/responsible-rewards" className="hover:text-brand-600">{t("responsible")}</Link></li>
            </ul>
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold">{t("contact")}</p>
            <ul className="space-y-2 text-sm text-slate-500 dark:text-slate-400">
              {contact.email && <li>{contact.email}</li>}
              {contact.phone && <li>{contact.phone}</li>}
              {contact.address && <li>{contact.address}</li>}
              {pick(contact, "support_hours") && <li>{pick(contact, "support_hours")}</li>}
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-100 py-5 text-center text-xs text-slate-400 dark:border-white/5">© {new Date().getFullYear()} {bootstrap?.settings.site?.name}</div>
      </footer>
    </div>
  );
}
