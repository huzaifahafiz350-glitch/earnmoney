import { formatBDT } from "../../shared/money";

export const money = (poisha: number | null | undefined, lang: "en" | "bn" = "en") => formatBDT(poisha ?? 0, lang);
export const takaInput = (poisha: number) => (poisha / 100).toString();
export const toPoisha = (taka: string | number) => Math.round(Number(taka) * 100);

export function dateTime(iso: string | null | undefined, lang: "en" | "bn" = "en") {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(lang === "bn" ? "bn-BD" : "en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" });
}
export function date(iso: string | null | undefined, lang: "en" | "bn" = "en") {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium" });
}
export const num = (n: number | null | undefined, lang: "en" | "bn" = "en") => new Intl.NumberFormat(lang === "bn" ? "bn-BD" : "en-US").format(n ?? 0);
export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
