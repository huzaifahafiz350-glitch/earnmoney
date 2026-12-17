import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { Skeleton } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app";

export function FaqList() {
  const { pick } = useApp();
  const q = useQuery({ queryKey: ["faqs"], queryFn: () => api("/public/faqs").then((r) => r.faqs as any[]) });
  if (!q.data) return <Skeleton className="h-60" />;
  return (
    <div className="space-y-3">
      {q.data.map((f) => (
        <details key={f.id} className="card group p-5 open:shadow-md">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
            {pick(f, "question")}<ChevronDown className="h-4 w-4 shrink-0 transition group-open:rotate-180" />
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{pick(f, "answer")}</p>
        </details>
      ))}
    </div>
  );
}

export default function Faq() {
  const { t } = useApp();
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <h1 className="mb-10 text-center text-4xl font-bold tracking-tight">{t("faq")}</h1>
      <FaqList />
    </div>
  );
}
