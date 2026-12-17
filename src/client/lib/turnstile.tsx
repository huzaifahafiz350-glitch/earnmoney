import { useEffect, useRef } from "react";
import { useApp } from "./app";

declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id: string) => void; remove: (id: string) => void } }
}

let loader: Promise<void> | null = null;
function load() {
  loader ??= new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    document.head.appendChild(s);
  });
  return loader;
}

/** Renders a Cloudflare Turnstile widget when a site key is configured; reports the token via onToken. */
export function Turnstile({ onToken, action }: { onToken: (t: string) => void; action?: string }) {
  const { bootstrap, theme } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const key = bootstrap?.turnstile_site_key;
  useEffect(() => {
    if (!key || !ref.current) return;
    let id: string | undefined;
    let cancelled = false;
    load().then(() => {
      if (cancelled || !ref.current || !window.turnstile) return;
      id = window.turnstile.render(ref.current, {
        sitekey: key, action, theme, callback: onToken, "expired-callback": () => onToken(""), "error-callback": () => onToken(""),
      });
    });
    return () => { cancelled = true; if (id) window.turnstile?.remove(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, theme]);
  if (!key) return null;
  return <div ref={ref} className="min-h-[65px]" />;
}
