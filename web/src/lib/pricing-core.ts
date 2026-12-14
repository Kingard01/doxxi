import type { Grade } from "./types";

export type Series = [number, number][]; // [unix ms, price], ascending

const MAX_GAP_MS = 2 * 86400 * 1000;

/** Price at `tsSec`: the closest point in an ascending series, or null if none within 2 days. */
export function priceAt(series: Series, tsSec: number, maxGapMs = MAX_GAP_MS): number | null {
  if (series.length === 0) return null;
  const t = tsSec * 1000;
  let lo = 0;
  let hi = series.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid][0] < t) lo = mid + 1;
    else hi = mid;
  }
  let best = lo;
  if (lo > 0 && Math.abs(series[lo - 1][0] - t) <= Math.abs(series[lo][0] - t)) best = lo - 1;
  const [pt, price] = series[best];
  if (Math.abs(pt - t) > maxGapMs || !Number.isFinite(price) || price <= 0) return null;
  return price;
}

/** Liquidity-based grade for onchain pool prices. Thin pools are easy to manipulate. */
export function gradeForLiquidity(reserveUsd: number): Exclude<Grade, "A" | "U"> {
  if (reserveUsd >= 50_000) return "B";
  if (reserveUsd >= 5_000) return "C";
  return "D";
}

export const GRADE_INFO: Record<Grade, { label: string; detail: string }> = {
  A: { label: "Listed coin", detail: "CoinGecko aggregated market price at time of receipt" },
  B: { label: "Deep pool", detail: "Onchain DEX pool price, pool liquidity ≥ $50k" },
  C: { label: "Thin pool", detail: "Onchain DEX pool price, pool liquidity $5k–$50k" },
  D: { label: "Very thin pool", detail: "Onchain DEX pool price, liquidity < $5k — treat with caution" },
  U: { label: "Unpriced", detail: "No reliable price; excluded from totals" },
};
