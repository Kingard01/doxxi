import type {
  Category,
  ExclusionReason,
  Grade,
  IncomeLine,
  IncomeSummary,
  PriceQuote,
  RawTransfer,
  Trust,
} from "./types";

export interface ConfirmationHit {
  address: string;
  payer: string;
  category: Category;
}

export interface ClassifyInput {
  address: string;
  incoming: RawTransfer[];
  outgoing: RawTransfer[];
  ownWallets: Set<string>;
  quote: (mint: string, ts: number) => PriceQuote | null;
  /** keyed by transaction signature */
  confirmations: Map<string, ConfirmationHit>;
  knownPayers: Map<string, string>;
}

const SWAP_TYPES = new Set(["SWAP", "BUY", "SELL", "ADD_LIQUIDITY", "WITHDRAW_LIQUIDITY"]);
const ROUND_TRIP_WINDOW = 14 * 86400;
const DUST_USD = 1;

export function classify(input: ClassifyInput): IncomeLine[] {
  const { address, incoming, outgoing, ownWallets, quote, confirmations, knownPayers } = input;

  const outgoingSigs = new Set(outgoing.map((o) => o.signature));
  const outgoingByCounterparty = new Map<string, RawTransfer[]>();
  for (const o of outgoing) {
    const arr = outgoingByCounterparty.get(o.to) ?? [];
    arr.push(o);
    outgoingByCounterparty.set(o.to, arr);
  }
  const usdOf = (t: RawTransfer) => {
    const q = quote(t.mint, t.timestamp);
    return q?.unitPriceUsd != null ? q.unitPriceUsd * t.amount : null;
  };

  const sorted = [...incoming].sort((a, b) => b.timestamp - a.timestamp || a.signature.localeCompare(b.signature));
  const seen = new Map<string, number>();

  return sorted
    .filter((t) => t.to === address && t.from !== address)
    .map((t) => {
      const n = seen.get(t.signature) ?? 0;
      seen.set(t.signature, n + 1);
      const q = quote(t.mint, t.timestamp);
      const value = q ? q.unitPrice * t.amount : 0;
      const valueUsd = q?.unitPriceUsd != null ? q.unitPriceUsd * t.amount : null;

      let exclusion: ExclusionReason | null = null;
      if (t.decimals === 0 && t.amount === 1) exclusion = "nft";
      else if (ownWallets.has(t.from)) exclusion = "own_wallet";
      else if (SWAP_TYPES.has(t.txType) || outgoingSigs.has(t.signature)) exclusion = "swap";
      else if (!q) exclusion = "unpriced";
      else if (valueUsd != null && valueUsd < DUST_USD) exclusion = "dust";
      else {
        const prior = (outgoingByCounterparty.get(t.from) ?? []).filter(
          (o) => o.timestamp < t.timestamp && o.timestamp >= t.timestamp - ROUND_TRIP_WINDOW,
        );
        const sentUsd = prior.reduce((s, o) => s + (usdOf(o) ?? 0), 0);
        const sentSameMint = prior.filter((o) => o.mint === t.mint).reduce((s, o) => s + o.amount, 0);
        if ((valueUsd != null && sentUsd >= 0.5 * valueUsd) || sentSameMint >= 0.5 * t.amount) exclusion = "round_trip";
      }

      const conf = confirmations.get(t.signature);
      const confirmed = conf && conf.payer === t.from ? conf : null;
      const knownLabel =
        knownPayers.get(t.from) ?? (t.source === "SQUADS" ? "Squads multisig" : t.source === "SAFE" ? "Safe multisig" : null);
      const trust: Trust = confirmed ? "payer_confirmed" : knownLabel ? "known_payer" : "self_declared";

      const line: IncomeLine = {
        id: `${t.signature}:${n}`,
        signature: t.signature,
        timestamp: t.timestamp,
        payer: t.from,
        payerLabel: knownLabel,
        mint: t.mint,
        symbol: q?.symbol ?? "?",
        tokenName: q?.name ?? "Unknown token",
        image: q?.image ?? null,
        amount: t.amount,
        decimals: t.decimals,
        rawAmount: t.rawAmount,
        unitPrice: q?.unitPrice ?? 0,
        value: exclusion === "unpriced" ? 0 : value,
        valueUsd,
        grade: (q?.grade ?? "U") as Grade,
        priceSource: q?.source ?? "none",
        liquidityUsd: q?.liquidityUsd ?? null,
        trust,
        confirmation: confirmed?.address ?? null,
        category: confirmed?.category ?? "other",
        included: exclusion === null,
        exclusion,
      };
      return line;
    });
}

export interface Selection {
  included?: boolean;
  category?: Category;
}

/** Apply the earner's choices. System exclusions are final; the earner can only remove lines or set categories. */
export function applySelections(lines: IncomeLine[], selections: Record<string, Selection>): IncomeLine[] {
  return lines.map((l) => {
    const s = selections[l.id];
    if (!s) return l;
    const next = { ...l };
    if (s.category) next.category = s.category;
    if (s.included === false && l.exclusion === null) {
      next.included = false;
      next.exclusion = "user_excluded";
    }
    return next;
  });
}

export function monthKey(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 7);
}

export function monthsInPeriod(from: number, to: number): string[] {
  const out: string[] = [];
  const d = new Date(from * 1000);
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  const end = monthKey(to);
  while (true) {
    const k = d.toISOString().slice(0, 7);
    out.push(k);
    if (k >= end || out.length > 60) break;
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

export function summarize(lines: IncomeLine[], currency: string, from: number, to: number): IncomeSummary {
  const inc = lines.filter((l) => l.included);
  const total = inc.reduce((s, l) => s + l.value, 0);
  const months = monthsInPeriod(from, to).map((m) => ({ month: m, total: 0, count: 0 }));
  const idx = new Map(months.map((m, i) => [m.month, i]));
  const byTrust: Record<Trust, number> = { payer_confirmed: 0, known_payer: 0, self_declared: 0 };
  const byCategory: Partial<Record<Category, number>> = {};
  const gradeMix: Record<Grade, number> = { A: 0, B: 0, C: 0, D: 0, U: 0 };
  for (const l of inc) {
    const i = idx.get(monthKey(l.timestamp));
    if (i !== undefined) {
      months[i].total += l.value;
      months[i].count += 1;
    }
    byTrust[l.trust] += l.value;
    byCategory[l.category] = (byCategory[l.category] ?? 0) + l.value;
    gradeMix[l.grade] += l.value;
  }
  const periodMonths = Math.max(1, Math.round((to - from) / (30.4375 * 86400)));
  return {
    currency,
    total,
    monthlyAverage: total / periodMonths,
    months,
    byTrust,
    byCategory,
    payerCount: new Set(inc.map((l) => l.payer)).size,
    lineCount: inc.length,
    confirmedCount: inc.filter((l) => l.trust === "payer_confirmed").length,
    excludedCount: lines.length - inc.length,
    gradeMix,
  };
}
