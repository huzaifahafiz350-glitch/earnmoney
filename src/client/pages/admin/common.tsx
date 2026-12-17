import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Card, Field, Input, Textarea, Toggle, useApiErrors, useUi } from "../../components/ui";
import { api, post, put } from "../../lib/api";
import { titleCase } from "../../lib/format";

export const useAdminQuery = <T = any,>(path: string, enabled = true) =>
  useQuery<T>({ queryKey: ["admin", path], queryFn: () => api<T>(`/admin${path}`), enabled });

/** Run an admin action, toast the result and refresh all admin queries. */
export function useAction() {
  const qc = useQueryClient();
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, success = "Saved") => {
    setBusy(key);
    try { await fn(); toast(success); await qc.invalidateQueries({ queryKey: ["admin"] }); return true; }
    catch (e: any) { toast(e?.message ?? "Failed", "error"); return false; }
    finally { setBusy(null); }
  };
  return { run, busy, confirm, post, put };
}

const MONEY_KEYS = new Set(["min_amount", "max_amount", "max_daily_reward"]);
const LONG_KEYS = /subtitle|description|disclaimer|message|note|instructions/;

/** Generic editor for one website_settings key. Field types follow the stored value. */
export function SettingsForm({ settingKey, value, title, description }: { settingKey: string; value: Record<string, any>; title: string; description?: string }) {
  const [v, setV] = useState<Record<string, any>>(value);
  const { errors, handle, setErrors } = useApiErrors();
  const { toast } = useUi();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErrors({});
    try { await put(`/admin/settings/${settingKey}`, v); toast(`${title} saved`); qc.invalidateQueries({ queryKey: ["admin"] }); qc.invalidateQueries({ queryKey: ["bootstrap"] }); }
    catch (e) { handle(e); } finally { setBusy(false); }
  };
  return (
    <Card title={title} action={<Button size="sm" loading={busy} onClick={save}>Save</Button>}>
      {description && <p className="mb-4 text-sm text-slate-500">{description}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {Object.entries(v).map(([k, val]) => {
          const label = titleCase(k) + (MONEY_KEYS.has(k) ? " (৳)" : "");
          if (typeof val === "boolean") return <div key={k} className="flex items-center"><Toggle checked={val} onChange={(b) => setV({ ...v, [k]: b })} label={label} /></div>;
          if (typeof val === "number") {
            const shown = MONEY_KEYS.has(k) ? val / 100 : val;
            return <Field key={k} label={label} error={errors[k]}><Input type="number" step={MONEY_KEYS.has(k) ? "0.01" : "1"} value={shown} onChange={(e) => setV({ ...v, [k]: MONEY_KEYS.has(k) ? Math.round(Number(e.target.value) * 100) : Number(e.target.value) })} /></Field>;
          }
          if (Array.isArray(val)) {
            const all = k === "methods" ? ["bkash", "nagad", "rocket"] : val;
            return (
              <Field key={k} label={label} error={errors[k]}>
                <div className="flex flex-wrap gap-3">{all.map((o: string) => (
                  <label key={o} className="flex items-center gap-2 text-sm capitalize"><input type="checkbox" className="accent-emerald-500" checked={val.includes(o)} onChange={(e) => setV({ ...v, [k]: e.target.checked ? [...val, o] : val.filter((x: string) => x !== o) })} />{o}</label>
                ))}</div>
              </Field>
            );
          }
          if (k === "approval_mode") return <Field key={k} label={label} hint="manual: every reward reviewed; auto: credited unless risk signals"><select className="input" value={val} onChange={(e) => setV({ ...v, [k]: e.target.value })}><option value="manual">manual</option><option value="auto">auto</option></select></Field>;
          if (k === "default_language") return <Field key={k} label={label}><select className="input" value={val} onChange={(e) => setV({ ...v, [k]: e.target.value })}><option value="bn">বাংলা</option><option value="en">English</option></select></Field>;
          if (k.endsWith("_color")) return <Field key={k} label={label} error={errors[k]}><div className="flex gap-2"><input type="color" value={val} onChange={(e) => setV({ ...v, [k]: e.target.value })} className="h-10 w-14 rounded-lg border border-slate-300 dark:border-white/10" /><Input value={val} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div></Field>;
          if (LONG_KEYS.test(k)) return <Field key={k} label={label} error={errors[k]} className="md:col-span-2"><Textarea value={val} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>;
          return <Field key={k} label={label} error={errors[k]}><Input value={val} readOnly={k === "currency"} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>;
        })}
      </div>
    </Card>
  );
}

export function useSettings() {
  return useAdminQuery<{ settings: Record<string, any> }>("/settings");
}

export const toPoishaInput = (s: string) => Math.round(Number(s || 0) * 100);
