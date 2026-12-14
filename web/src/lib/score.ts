import type { Grade, IncomeSummary, Trust } from "./types";

const TRUST_WEIGHT: Record<Trust, number> = { payer_confirmed: 1, known_payer: 0.8, self_declared: 0.4 };
const GRADE_WEIGHT: Record<Grade, number> = { A: 1, B: 0.9, C: 0.7, D: 0.4, U: 0 };

/**
 * Confidence score 0–100 for an income summary.
 *   60% trust mix   (value-weighted: confirmed 1.0, known payer 0.8, self-declared 0.4)
 *   20% price quality (value-weighted: A 1.0, B 0.9, C 0.7, D 0.4)
 *   20% consistency (share of months in the period with any income)
 */
export function confidenceScore(s: IncomeSummary): number {
  if (s.total <= 0) return 0;
  const trust = (Object.keys(s.byTrust) as Trust[]).reduce((a, k) => a + (s.byTrust[k] / s.total) * TRUST_WEIGHT[k], 0);
  const grade = (Object.keys(s.gradeMix) as Grade[]).reduce((a, k) => a + (s.gradeMix[k] / s.total) * GRADE_WEIGHT[k], 0);
  const consistency = s.months.length ? s.months.filter((m) => m.count > 0).length / s.months.length : 0;
  return Math.round(100 * (0.6 * trust + 0.2 * grade + 0.2 * consistency));
}

export function scoreLabel(score: number): string {
  if (score >= 80) return "High";
  if (score >= 60) return "Moderate";
  if (score >= 40) return "Low";
  return "Very low";
}
