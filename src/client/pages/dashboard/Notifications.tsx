import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Link } from "react-router";
import { Button, Card, EmptyState, PageHeader, PageLoader } from "../../components/ui";
import { api, post } from "../../lib/api";
import { useApp } from "../../lib/app";
import { dateTime } from "../../lib/format";

export default function Notifications() {
  const { t, lang } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications"], queryFn: () => api("/account/notifications") });
  if (!q.data) return <PageLoader />;
  const markAll = async () => { await post("/account/notifications/read-all"); qc.invalidateQueries({ queryKey: ["notifications"] }); qc.invalidateQueries({ queryKey: ["notif-count"] }); };
  return (
    <div className="space-y-6">
      <PageHeader title={t("notifications")} action={q.data.unread > 0 && <Button variant="outline" onClick={markAll}>{t("mark_all_read")}</Button>} />
      <Card padded={false}>
        {q.data.notifications.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {q.data.notifications.map((n: any) => (
              <li key={n.id} className={clsx("flex gap-3 px-5 py-4", !n.read_at && "bg-brand-500/[0.04]")}>
                <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : n.kind === "warning" || n.kind === "alert" ? "bg-amber-500" : "bg-brand-500")} />
                <div className="flex-1">
                  <p className="font-medium">{n.title}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{n.body}</p>
                  <div className="mt-1 flex gap-3 text-xs text-slate-400"><span>{dateTime(n.created_at, lang)}</span>{n.link?.startsWith("/") && <Link to={n.link} className="font-medium text-brand-600">Open</Link>}</div>
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState title={t("nothing_here")} />}
      </Card>
    </div>
  );
}
