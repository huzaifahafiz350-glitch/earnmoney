/** All money is handled as integer poisha (1 BDT = 100 poisha). */
export const POISHA_PER_TAKA = 100;

export function takaToPoisha(taka: number | string): number {
  const n = typeof taka === "string" ? Number(taka) : taka;
  if (!Number.isFinite(n)) throw new Error("invalid amount");
  return Math.round(n * POISHA_PER_TAKA);
}

export function poishaToTaka(poisha: number): number {
  return poisha / POISHA_PER_TAKA;
}

export function formatBDT(poisha: number, locale: "en" | "bn" = "en"): string {
  const value = poisha / POISHA_PER_TAKA;
  const fmt = new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-BD", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `৳${fmt.format(value)}`;
}

/** Split a gross amount by a basis-point share, rounding the share down so the remainder is never over-allocated. */
export function splitBps(gross: number, bps: number): { share: number; rest: number } {
  const share = Math.floor((gross * bps) / 10000);
  return { share, rest: gross - share };
}
