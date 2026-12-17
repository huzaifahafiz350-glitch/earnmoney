import { Link } from "react-router";
import { useApp } from "../lib/app";

export function Brand({ to = "/" }: { to?: string }) {
  const { bootstrap, lang } = useApp();
  const site = bootstrap?.settings.site;
  const name = (lang === "bn" && site?.name_bn) || site?.name || "AdReward BD";
  return (
    <Link to={to} className="flex items-center gap-2.5 font-bold tracking-tight">
      {site?.logo_url ? <img src={site.logo_url} alt="" className="h-8 w-8 rounded-lg object-cover" /> : <img src="/icon.svg" alt="" className="h-8 w-8" />}
      <span className="text-lg">{name}</span>
    </Link>
  );
}

export function Prefs() {
  const { lang, setLang, theme, toggleTheme } = useApp();
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => setLang(lang === "bn" ? "en" : "bn")} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5" aria-label="Switch language">
        {lang === "bn" ? "EN" : "বাং"}
      </button>
      <button onClick={toggleTheme} className="rounded-lg px-2.5 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Toggle theme">
        {theme === "dark" ? "☀️" : "🌙"}
      </button>
    </div>
  );
}
