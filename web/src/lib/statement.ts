import type { ChainId } from "./chains";
import { summarize } from "./classify";
import type { IncomeLine, StatementDocument, StatementLine, StatementSubject } from "./types";

/** Deterministic JSON: object keys sorted recursively, no whitespace. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const hashDocument = (doc: StatementDocument) => sha256Hex(canonicalJson(doc));

export function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const money = (n: number) => n.toFixed(2);

export const METHODOLOGY =
  "Income is every inbound transfer to the earner's wallet in the period, excluding transfers from the earner's " +
  "declared wallets, swaps, NFTs, dust under $1, possible round-trips (funds first sent to the same counterparty " +
  "within 14 days) and lines the earner removed. Each payment is valued at the moment of receipt: listed coins " +
  "use CoinGecko historical prices in the statement currency (grade A); other tokens use the deepest onchain DEX " +
  "pool from CoinGecko's onchain API, converted from USD with the USDC rate at the same moment (grade B/C/D by pool " +
  "liquidity). Trust: payer_confirmed = the paying wallet signed an onchain confirmation; known_payer = a recognised " +
  "treasury or multisig; self_declared = everything else. EVM wallets (Ethereum, Base, Arbitrum, Optimism, Polygon) " +
  "are read from Blockscout and priced with the same CoinGecko method; the EVM wallet signs a message authorising " +
  "the Solana wallet that signs the statement, and that signature is part of the document.";

export interface BuildDocInput {
  statementId: bigint;
  account: string;
  programId: string;
  cluster: string;
  earner: string;
  /** EVM income wallet, when the statement is for one. */
  subject?: StatementSubject;
  issuer: string;
  dataSource: "live" | "demo";
  from: number;
  to: number;
  currency: string;
  lines: IncomeLine[];
  generatedAt: number;
  /** Paid third-party reports only. */
  report?: { chain: ChainId };
}

export function buildDocument(i: BuildDocInput): StatementDocument {
  const included = i.lines.filter((l) => l.included);
  const s = summarize(included, i.currency, i.from, i.to);
  const lines: StatementLine[] = included.map((l) => ({
    signature: l.signature,
    timestamp: l.timestamp,
    payer: l.payer,
    payerLabel: l.payerLabel,
    mint: l.mint,
    symbol: l.symbol,
    amount: String(l.amount),
    unitPrice: l.unitPrice.toPrecision(8),
    value: money(l.value),
    grade: l.grade,
    priceSource: l.priceSource,
    trust: l.trust,
    confirmation: l.confirmation,
    category: l.category,
  }));
  // Total is the sum of the rounded line values, so anyone can re-add the PDF and get the same number.
  const totalMinor = lines.reduce((acc, l) => acc + BigInt(Math.round(Number(l.value) * 100)), BigInt(0));
  const byCategory: StatementDocument["totals"]["byCategory"] = {};
  for (const [k, v] of Object.entries(s.byCategory)) byCategory[k as keyof typeof byCategory] = money(v ?? 0);
  return {
    version: 1,
    statementId: i.statementId.toString(),
    account: i.account,
    programId: i.programId,
    cluster: i.cluster,
    earner: i.earner,
    ...(i.subject ? { subject: i.subject } : {}),
    issuer: i.issuer,
    dataSource: i.dataSource,
    period: { start: i.from, end: i.to },
    currency: i.currency,
    generatedAt: i.generatedAt,
    lines,
    totals: {
      total: (Number(totalMinor) / 100).toFixed(2),
      totalMinor: totalMinor.toString(),
      monthlyAverage: money(s.monthlyAverage),
      byTrust: {
        payer_confirmed: money(s.byTrust.payer_confirmed),
        known_payer: money(s.byTrust.known_payer),
        self_declared: money(s.byTrust.self_declared),
      },
      byCategory,
      months: s.months.map((m) => ({ month: m.month, total: money(m.total), count: m.count })),
      payerCount: s.payerCount,
      lineCount: s.lineCount,
      confirmedCount: s.confirmedCount,
    },
    methodology: METHODOLOGY,
    ...(i.report ? { kind: "report" as const, chain: i.report.chain } : {}),
  };
}
