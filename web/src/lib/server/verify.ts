import "server-only";
import { monthsInPeriod } from "@/lib/classify";
import { confidenceScore, scoreLabel } from "@/lib/score";
import type { ChainId } from "@/lib/chains";
import type { Trust } from "@/lib/types";
import { scanIncome, type ScanParams } from "./scan";

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Paid: verified income summary for a wallet. */
export async function incomeReport(p: ScanParams, detail: boolean) {
  const scan = await scanIncome(p);
  const s = scan.summary;
  const score = confidenceScore(s);
  return {
    chain: scan.chain,
    wallet: p.address,
    period: { from: p.from, to: p.to },
    currency: p.currency,
    dataSource: scan.dataSource,
    income: {
      total: r2(s.total),
      monthlyAverage: r2(s.monthlyAverage),
      months: s.months.map((m) => ({ month: m.month, total: r2(m.total), payments: m.count })),
      payments: s.lineCount,
      distinctPayers: s.payerCount,
    },
    trust: {
      payerConfirmedPct: pct(s.byTrust.payer_confirmed, s.total),
      knownPayerPct: pct(s.byTrust.known_payer, s.total),
      selfDeclaredPct: pct(s.byTrust.self_declared, s.total),
    },
    priceQuality: Object.fromEntries(Object.entries(s.gradeMix).map(([g, v]) => [g, pct(v, s.total)])),
    confidence: { score, label: scoreLabel(score) },
    excluded: s.excludedCount,
    warnings: scan.warnings,
    lines: detail
      ? scan.lines
          .filter((l) => l.included)
          .map((l) => ({
            signature: l.signature,
            timestamp: l.timestamp,
            payer: l.payer,
            payerLabel: l.payerLabel,
            symbol: l.symbol,
            mint: l.mint,
            amount: l.amount,
            value: r2(l.value),
            grade: l.grade,
            trust: l.trust,
          }))
      : undefined,
  };
}

/** Paid: does this wallet earn at least `monthlyMin` in each of the last `months` full calendar months? */
export async function thresholdCheck(o: {
  chain?: ChainId;
  wallet: string;
  currency: string;
  monthlyMin: number;
  months: number;
  minTrust: "any" | "known_payer" | "payer_confirmed";
  ownWallets: string[];
  demo: boolean;
}) {
  const now = new Date();
  const to = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000) - 1; // end of last month
  const fromD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - o.months, 1));
  const from = Math.floor(fromD.getTime() / 1000);
  const scan = await scanIncome({ chain: o.chain, address: o.wallet, from, to, currency: o.currency, ownWallets: o.ownWallets, demo: o.demo });
  const allowed: Trust[] =
    o.minTrust === "payer_confirmed" ? ["payer_confirmed"] : o.minTrust === "known_payer" ? ["payer_confirmed", "known_payer"] : ["payer_confirmed", "known_payer", "self_declared"];
  const totals = new Map(monthsInPeriod(from, to).map((m) => [m, 0]));
  for (const l of scan.lines) {
    if (!l.included || !allowed.includes(l.trust)) continue;
    const k = new Date(l.timestamp * 1000).toISOString().slice(0, 7);
    if (totals.has(k)) totals.set(k, (totals.get(k) ?? 0) + l.value);
  }
  const months = [...totals.entries()].map(([month, v]) => ({ month, meets: v >= o.monthlyMin }));
  const score = confidenceScore(scan.summary);
  return {
    chain: scan.chain,
    wallet: o.wallet,
    pass: months.length > 0 && months.every((m) => m.meets),
    monthsMeeting: months.filter((m) => m.meets).length,
    monthsEvaluated: months.length,
    monthlyMin: o.monthlyMin,
    currency: o.currency,
    minTrust: o.minTrust,
    months, // pass/fail per month only — amounts are never disclosed by this endpoint
    confidence: { score, label: scoreLabel(score) },
    dataSource: scan.dataSource,
  };
}
