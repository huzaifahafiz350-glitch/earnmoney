import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, ExternalLink, PlayCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, StatusBadge, useUi } from "../../components/ui";
import { ApiError, api, post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { dateTime, money, num } from "../../lib/format";
import { Turnstile } from "../../lib/turnstile";

const REASON_TEXT: Record<string, string> = {
  already_completed_today: "Completed today", daily_limit_reached: "Daily limit reached", ad_daily_limit_reached: "Fully viewed today",
  no_active_membership: "Membership required", campaign_inactive: "Paused", ad_inactive: "Paused", no_reward: "No reward",
};

function youtubeEmbed(url: string) {
  const m = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/.exec(url);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0` : null;
}

type Session = { session_id: string; token: string; required_seconds: number; heartbeat_interval_seconds: number; ad: any };

function Player({ session, onDone }: { session: Session; onDone: (result: any) => void }) {
  const { pick, lang } = useApp();
  const { toast } = useUi();
  const [elapsed, setElapsed] = useState(0);
  const [visible, setVisible] = useState(!document.hidden);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const ticks = useRef(0);
  const done = elapsed >= session.required_seconds;

  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // The countdown is only a UI hint: the server measures time itself and requires periodic heartbeats.
  useEffect(() => {
    if (done || !visible) return;
    const id = setInterval(() => {
      setElapsed((e) => e + 1);
      ticks.current += 1;
      if (ticks.current % session.heartbeat_interval_seconds === 0) {
        post(`/ads/sessions/${session.session_id}/heartbeat`, { token: session.token }).catch(() => {});
      }
    }, 1000);
    return () => clearInterval(id);
  }, [done, visible, session]);

  const claim = async () => {
    setBusy(true); setError(undefined);
    try {
      const r = await post(`/ads/sessions/${session.session_id}/complete`, { token: session.token, turnstile_token: token });
      onDone(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not verify");
      if (e instanceof ApiError && e.code !== "turnstile_failed" && e.code !== "too_early") toast(e.message, "error");
    } finally { setBusy(false); }
  };

  const ad = session.ad;
  const yt = ad.video_url ? youtubeEmbed(ad.video_url) : null;
  const pct = Math.min(100, (elapsed / session.required_seconds) * 100);
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl bg-black">
        {yt ? <iframe title={ad.title} src={yt} className="aspect-video w-full" allow="autoplay; encrypted-media" />
          : ad.video_url ? <video src={ad.video_url} className="aspect-video w-full" autoPlay controls playsInline />
          : ad.image_url ? <img src={ad.image_url} alt={ad.title} className="max-h-[50vh] w-full object-contain" />
          : <div className="flex aspect-video items-center justify-center text-slate-400">{ad.title}</div>}
      </div>
      <div>
        <p className="font-semibold">{pick(ad, "title")}</p>
        {ad.description && <p className="text-sm text-slate-500">{ad.description}</p>}
        {ad.target_url && <a href={ad.target_url} target="_blank" rel="noopener noreferrer sponsored" className="mt-1 inline-flex items-center gap-1 text-xs text-brand-600">Visit advertiser <ExternalLink className="h-3 w-3" /></a>}
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs text-slate-500">
          <span>{done ? "Done — complete the check below" : visible ? `Keep this page open… ${num(session.required_seconds - elapsed, lang)}s` : "Paused while the page is hidden"}</span>
          <span>{Math.round(pct)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5"><div className="h-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} /></div>
      </div>
      {done && <Turnstile onToken={setToken} action="ad_complete" />}
      {error && <Alert tone="error">{error}</Alert>}
      <Button className="w-full" disabled={!done} loading={busy} onClick={claim}><CheckCircle2 className="h-4 w-4" />Confirm view</Button>
    </div>
  );
}

export default function Ads() {
  const { t, pick, lang } = useApp();
  const qc = useQueryClient();
  const { toast } = useUi();
  const q = useQuery({ queryKey: ["ads"], queryFn: () => api("/ads") });
  const history = useQuery({ queryKey: ["ad-history"], queryFn: () => api("/ads/history").then((r) => r.history as any[]) });
  const [session, setSession] = useState<Session | null>(null);
  const start = useMutation({
    mutationFn: (id: string) => post(`/ads/${id}/start`),
    onSuccess: (s) => setSession(s),
    onError: (e: any) => toast(e.message, "error"),
  });
  const finish = (r: any) => {
    setSession(null);
    toast(r.status === "credited" ? `${money(r.amount, lang)} added to your wallet` : `${money(r.amount, lang)} reward pending review`);
    qc.invalidateQueries({ queryKey: ["ads"] }); qc.invalidateQueries({ queryKey: ["ad-history"] }); qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <PageLoader />;
  const d = q.data;
  const pct = d.today.limit ? (d.today.completed / d.today.limit) * 100 : 0;
  return (
    <div className="space-y-6">
      <PageHeader title={t("watch_ads")} subtitle={t("disclaimer")} />
      {!d.membership ? (
        <Card><EmptyState title={t("no_membership")} description="An active, verified membership is required to earn ad rewards." action={<Link to="/dashboard/membership"><Button>{t("choose_plan")}</Button></Link>} /></Card>
      ) : (
        <Card>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="text-sm text-slate-500">{t("daily_progress")}</p><p className="text-2xl font-bold">{num(d.today.completed, lang)} / {num(d.today.limit, lang)}</p></div>
            <div className="flex-1 sm:max-w-md"><div className="h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-indigo-500" style={{ width: `${pct}%` }} /></div></div>
            <Badge tone="blue">{d.membership.package_name}</Badge>
          </div>
        </Card>
      )}
      {d.ads.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {d.ads.map((ad: any) => (
            <div key={ad.id} className="card overflow-hidden">
              <div className="relative aspect-video bg-slate-100 dark:bg-white/5">
                {ad.image_url ? <img src={ad.image_url} alt="" className="h-full w-full object-cover" loading="lazy" /> : <PlayCircle className="absolute inset-0 m-auto h-10 w-10 text-slate-300" />}
                <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">Sponsored</span>
              </div>
              <div className="p-4">
                <p className="line-clamp-1 font-semibold">{pick(ad, "title")}</p>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-1 text-slate-500"><Clock className="h-3.5 w-3.5" />{ad.duration_seconds}s</span>
                  <span className="font-semibold text-brand-600">{t("reward")}: {money(ad.reward_amount, lang)}</span>
                </div>
                <Button className="mt-4 w-full" disabled={!ad.available} loading={start.isPending && start.variables === ad.id} onClick={() => start.mutate(ad.id)}>
                  {ad.available ? t("watch") : REASON_TEXT[ad.reason] ?? ad.reason}
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Card><EmptyState title="No sponsored ads right now" description="Ads appear when advertisers fund campaigns. Please check back later." /></Card>
      )}
      <Card title="Viewing history" padded={false}>
        {history.data?.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {history.data.slice(0, 20).map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <div><p className="font-medium">{h.title}</p><p className="text-xs text-slate-500">{dateTime(h.started_at, lang)}{h.reject_reason ? ` · ${h.reject_reason.replace(/_/g, " ")}` : ""}</p></div>
                <div className="flex items-center gap-2">{h.amount ? <span className="font-semibold">{money(h.amount, lang)}</span> : null}<StatusBadge status={h.reward_status ?? h.status} /></div>
              </li>
            ))}
          </ul>
        ) : <EmptyState title={t("nothing_here")} />}
      </Card>
      <Modal open={!!session} onClose={() => setSession(null)} title="Sponsored ad">
        {session && <Player session={session} onDone={finish} />}
      </Modal>
    </div>
  );
}
