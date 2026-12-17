import { clsx } from "clsx";
import { AlertTriangle, CheckCircle2, Info, Inbox, Loader2, X, XCircle } from "lucide-react";
import {
  createContext, forwardRef, useCallback, useContext, useEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from "react";
import { ApiError } from "../lib/api";

// ───────── Button ─────────
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" | "outline"; size?: "sm" | "md" | "lg"; loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4",
        size === "sm" && "px-3 py-1.5 text-xs", size === "md" && "px-4 py-2.5 text-sm", size === "lg" && "px-6 py-3.5 text-base",
        variant === "primary" && "bg-brand-500 text-white shadow-lg shadow-brand-500/25 hover:brightness-110 focus-visible:ring-brand-500/30",
        variant === "secondary" && "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 focus-visible:ring-slate-500/30",
        variant === "outline" && "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-transparent dark:text-slate-200 dark:hover:bg-white/5",
        variant === "ghost" && "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5",
        variant === "danger" && "bg-rose-600 text-white hover:bg-rose-500 focus-visible:ring-rose-500/30",
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
});

// ───────── Form fields ─────────
export function Field({ label, error, hint, children, className }: { label?: ReactNode; error?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ className, invalid, ...p }, ref) {
  return <input ref={ref} className={clsx("input", invalid && "border-rose-500 focus:border-rose-500 focus:ring-rose-500/15", className)} {...p} />;
});
export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx("input min-h-[110px]", className)} {...p} />;
}
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={clsx("input pr-8", className)} {...p}>{children}</select>;
}
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex items-center gap-3 text-sm">
      <span className={clsx("relative h-6 w-11 rounded-full transition", checked ? "bg-brand-500" : "bg-slate-300 dark:bg-white/15")}>
        <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition", checked ? "left-[22px]" : "left-0.5")} />
      </span>
      {label && <span className="text-slate-700 dark:text-slate-300">{label}</span>}
    </button>
  );
}

// ───────── Layout primitives ─────────
export function Card({ className, children, title, action, padded = true }: { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode; padded?: boolean }) {
  return (
    <section className={clsx("card animate-fade-in", className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-white/5">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h2>
          {action}
        </header>
      )}
      <div className={clsx(padded && "p-5")}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, icon, hint, tone = "slate" }: { label: ReactNode; value: ReactNode; icon?: ReactNode; hint?: ReactNode; tone?: "slate" | "brand" | "amber" | "indigo" | "rose" | "sky" }) {
  const tones = {
    slate: "bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300",
    brand: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    amber: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    indigo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
    rose: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    sky: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  };
  return (
    <div className="card animate-fade-in p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
        {icon && <span className={clsx("rounded-xl p-2", tones[tone])}>{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

const BADGE: Record<string, string> = {
  green: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  red: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  blue: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  gray: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
};
const STATUS_TONE: Record<string, keyof typeof BADGE> = {
  active: "green", completed: "green", credited: "green", paid: "green", answered: "green", verified: "green", reviewed: "green",
  pending: "amber", pending_payment: "amber", initiated: "amber", open: "amber", processing: "blue", approved: "blue", awaiting_customer: "violet", started: "blue", draft: "gray",
  rejected: "red", failed: "red", suspended: "red", cancelled: "gray", expired: "gray", refunded: "violet", exhausted: "red", ended: "gray", paused: "amber",
  inactive: "gray", closed: "gray", dismissed: "gray", disabled: "red", high: "red", medium: "amber", low: "gray",
};
export function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: keyof typeof BADGE }) {
  return <span className={clsx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize", BADGE[tone])}>{children}</span>;
}
export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-slate-400">—</span>;
  return <Badge tone={STATUS_TONE[status] ?? "gray"}>{status.replace(/_/g, " ")}</Badge>;
}

// ───────── States ─────────
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("h-5 w-5 animate-spin text-brand-500", className)} />;
}
export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-xl bg-slate-200/70 dark:bg-white/5", className)} />;
}
export function PageLoader() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-64" />
    </div>
  );
}
export function EmptyState({ title, description, action, icon }: { title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 rounded-2xl bg-slate-100 p-3 text-slate-400 dark:bg-white/5">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <p className="font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong";
  return (
    <div className="card flex flex-col items-center px-6 py-10 text-center">
      <XCircle className="mb-2 h-8 w-8 text-rose-500" />
      <p className="font-semibold">Couldn't load this</p>
      <p className="mt-1 text-sm text-slate-500">{msg}</p>
      {onRetry && <Button className="mt-4" variant="outline" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
export function Alert({ tone = "info", children }: { tone?: "info" | "warning" | "success" | "error"; children: ReactNode }) {
  const map = {
    info: ["border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-200", Info],
    warning: ["border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200", AlertTriangle],
    success: ["border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200", CheckCircle2],
    error: ["border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200", XCircle],
  } as const;
  const [cls, Icon] = map[tone];
  return <div className={clsx("flex gap-3 rounded-xl border px-4 py-3 text-sm", cls)}><Icon className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div></div>;
}

// ───────── Table ─────────
export type Column<T> = { key: string; header: ReactNode; render?: (row: T) => ReactNode; className?: string };
export function Table<T extends Record<string, any>>({ columns, rows, empty, onRowClick, rowKey = "id" }: { columns: Column<T>[]; rows: T[] | undefined; empty?: ReactNode; onRowClick?: (r: T) => void; rowKey?: string }) {
  if (!rows) return <div className="p-5"><Skeleton className="h-40" /></div>;
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500 dark:border-white/5 dark:text-slate-400">
            {columns.map((c) => <th key={c.key} className={clsx("px-5 py-3 font-medium", c.className)}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r[rowKey] ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={clsx("border-b border-slate-100 last:border-0 dark:border-white/5", onRowClick && "cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]")}>
              {columns.map((c) => <td key={c.key} className={clsx("px-5 py-3 align-middle", c.className)}>{c.render ? c.render(r) : (r[c.key] ?? "—")}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, setPage, hasMore }: { page: number; setPage: (p: number) => void; hasMore: boolean }) {
  return (
    <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3 text-sm dark:border-white/5">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="text-slate-500">Page {page}</span>
      <Button size="sm" variant="outline" disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-white/5">
      {tabs.map((t) => (
        <button key={t.value} onClick={() => onChange(t.value)}
          className={clsx("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition", value === t.value ? "bg-white shadow-sm dark:bg-ink-700" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ───────── Modal ─────────
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 animate-fade-in bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />
      <div className={clsx("relative max-h-[92vh] w-full animate-slide-up overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl dark:bg-ink-900", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur dark:border-white/5 dark:bg-ink-900/95">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4 dark:border-white/5">{footer}</div>}
      </div>
    </div>
  );
}

// ───────── Toasts & confirm ─────────
type Toast = { id: number; tone: "success" | "error" | "info"; text: string };
type Confirm = { title: string; body?: ReactNode; confirmText?: string; danger?: boolean; requireReason?: boolean; resolve: (v: false | { reason: string }) => void };
const UiCtx = createContext<{ toast: (text: string, tone?: Toast["tone"]) => void; confirm: (o: Omit<Confirm, "resolve">) => Promise<false | { reason: string }> }>(null as any);
export const useUi = () => useContext(UiCtx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirm] = useState<Confirm | null>(null);
  const [reason, setReason] = useState("");
  const idRef = useRef(0);
  const toast = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const confirm = useCallback((o: Omit<Confirm, "resolve">) => new Promise<false | { reason: string }>((resolve) => { setReason(""); setConfirm({ ...o, resolve }); }), []);
  const close = (v: false | { reason: string }) => { confirmState?.resolve(v); setConfirm(null); };
  return (
    <UiCtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3 sm:items-end sm:pr-5">
        {toasts.map((t) => (
          <div key={t.id} className={clsx("pointer-events-auto flex w-full max-w-sm animate-slide-up items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur",
            t.tone === "success" && "border-emerald-200 bg-white/95 dark:border-emerald-500/30 dark:bg-ink-800/95",
            t.tone === "error" && "border-rose-200 bg-white/95 dark:border-rose-500/30 dark:bg-ink-800/95",
            t.tone === "info" && "border-slate-200 bg-white/95 dark:border-white/10 dark:bg-ink-800/95")}>
            {t.tone === "success" ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : t.tone === "error" ? <XCircle className="h-5 w-5 text-rose-500" /> : <Info className="h-5 w-5 text-sky-500" />}
            <span className="flex-1">{t.text}</span>
          </div>
        ))}
      </div>
      <Modal open={!!confirmState} onClose={() => close(false)} title={confirmState?.title ?? ""}
        footer={<>
          <Button variant="outline" onClick={() => close(false)}>Cancel</Button>
          <Button variant={confirmState?.danger ? "danger" : "primary"} disabled={!!confirmState?.requireReason && reason.trim().length < 5} onClick={() => close({ reason })}>
            {confirmState?.confirmText ?? "Confirm"}
          </Button>
        </>}>
        <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
          {confirmState?.body}
          {confirmState?.requireReason && (
            <Field label="Reason (required, recorded in the audit log)">
              <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 5 characters" />
            </Field>
          )}
        </div>
      </Modal>
    </UiCtx.Provider>
  );
}

/** Turns an ApiError into field errors + toast. */
export function useApiErrors() {
  const { toast } = useUi();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const handle = useCallback((e: unknown) => {
    if (e instanceof ApiError) {
      setErrors(e.details && typeof e.details === "object" ? e.details : {});
      toast(e.message, "error");
    } else toast("Something went wrong", "error");
  }, [toast]);
  return { errors, setErrors, handle };
}
