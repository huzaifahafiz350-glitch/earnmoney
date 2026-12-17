import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import { dictionaries, type Key, type Lang } from "./i18n";

export type Bootstrap = {
  settings: Record<string, any>;
  turnstile_site_key: string;
  online_payment_enabled: boolean;
  environment: string;
};

type Ctx = {
  bootstrap?: Bootstrap;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key) => string;
  /** pick the bn/en variant of a field: pick(obj, "title") → obj.title_bn | obj.title_en */
  pick: (obj: any, field: string) => string;
  theme: "light" | "dark";
  toggleTheme: () => void;
  user: any | null | undefined;
  refreshUser: () => void;
};

const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ["bootstrap"], queryFn: () => api<Bootstrap>("/public/bootstrap"), staleTime: 60_000 });
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<{ user: any }>("/auth/me").then((r) => r.user).catch(() => null),
    staleTime: 30_000,
  });
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem("lang") as Lang) || "bn");
  const [theme, setTheme] = useState<"light" | "dark">(() => (document.documentElement.classList.contains("dark") ? "dark" : "light"));

  useEffect(() => {
    if (!localStorage.getItem("lang") && boot.data?.settings.site?.default_language) setLangState(boot.data.settings.site.default_language);
  }, [boot.data]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    const site = boot.data?.settings.site;
    if (!site) return;
    document.title = lang === "bn" && site.name_bn ? site.name_bn : site.name;
    if (site.primary_color) document.documentElement.style.setProperty("--brand", site.primary_color);
    if (site.favicon_url) {
      const link = document.querySelector<HTMLLinkElement>("link[rel=icon]");
      if (link) link.href = site.favicon_url;
    }
  }, [boot.data, lang]);

  const setLang = useCallback((l: Lang) => { localStorage.setItem("lang", l); setLangState(l); }, []);
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      localStorage.setItem("theme", next);
      return next;
    });
  }, []);

  const value = useMemo<Ctx>(() => ({
    bootstrap: boot.data,
    lang, setLang, theme, toggleTheme,
    t: (k) => dictionaries[lang][k] ?? k,
    pick: (obj, field) => (obj ? (lang === "bn" ? obj[`${field}_bn`] || obj[`${field}_en`] || obj[field] : obj[`${field}_en`] || obj[field] || obj[`${field}_bn`]) ?? "" : ""),
    user: me.data,
    refreshUser: () => qc.invalidateQueries({ queryKey: ["me"] }),
  }), [boot.data, lang, theme, me.data, qc, setLang, toggleTheme]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
