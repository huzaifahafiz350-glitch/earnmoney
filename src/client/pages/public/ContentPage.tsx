import { useQuery } from "@tanstack/react-query";
import { ErrorState, Skeleton } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app";
import { date } from "../../lib/format";
import { Markdown } from "../../lib/markdown";

export default function ContentPage({ slug }: { slug: string }) {
  const { pick, lang } = useApp();
  const q = useQuery({ queryKey: ["page", slug], queryFn: () => api(`/public/pages/${slug}`).then((r) => r.page) });
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Skeleton className="h-96" /> : (
        <article className="animate-fade-in">
          <h1 className="text-4xl font-bold tracking-tight">{pick(q.data, "title")}</h1>
          <p className="mt-2 text-xs text-slate-400">Updated {date(q.data.updated_at, lang)}</p>
          <div className="mt-8"><Markdown source={pick(q.data, "body")} /></div>
        </article>
      )}
    </div>
  );
}
