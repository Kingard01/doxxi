import "server-only";
import { WSOL_MINT } from "@/lib/constants";
import type { RawTransfer } from "@/lib/types";
import { env } from "./config";

interface HeliusTx {
  signature: string;
  timestamp: number;
  type: string;
  source: string;
  transactionError: unknown;
  nativeTransfers?: { fromUserAccount: string; toUserAccount: string; amount: number }[];
  tokenTransfers?: {
    fromUserAccount: string;
    toUserAccount: string;
    tokenAmount: number;
    mint: string;
    tokenStandard?: string;
  }[];
  accountData?: {
    account: string;
    tokenBalanceChanges?: { mint: string; rawTokenAmount: { tokenAmount: string; decimals: number } }[];
  }[];
}

export interface WalletFlows {
  incoming: RawTransfer[];
  outgoing: RawTransfer[];
  truncated: boolean;
  /** Non-fatal problems reading history, shown to the user. */
  warnings?: string[];
}

const MAX_PAGES = 40; // 4,000 transactions per scan

/** Convert a UI amount to base units without float drift for typical magnitudes. */
export function toRaw(amount: number, decimals: number): string {
  const [i, f = ""] = amount.toFixed(Math.min(decimals, 20)).split(".");
  const s = (i + f.padEnd(decimals, "0").slice(0, decimals)).replace(/^0+(?=\d)/, "");
  return s || "0";
}

export function mapHeliusTx(tx: HeliusTx, address: string): { incoming: RawTransfer[]; outgoing: RawTransfer[] } {
  const incoming: RawTransfer[] = [];
  const outgoing: RawTransfer[] = [];
  if (tx.transactionError) return { incoming, outgoing };

  const decimalsByMint = new Map<string, number>();
  for (const a of tx.accountData ?? [])
    for (const c of a.tokenBalanceChanges ?? []) decimalsByMint.set(c.mint, c.rawTokenAmount.decimals);

  const push = (t: RawTransfer) => {
    if (t.from === t.to || t.amount <= 0) return;
    if (t.to === address) incoming.push(t);
    else if (t.from === address) outgoing.push(t);
  };

  for (const n of tx.nativeTransfers ?? []) {
    push({
      signature: tx.signature,
      timestamp: tx.timestamp,
      from: n.fromUserAccount,
      to: n.toUserAccount,
      mint: WSOL_MINT,
      amount: n.amount / 1e9,
      decimals: 9,
      rawAmount: String(n.amount),
      txType: tx.type,
      source: tx.source,
    });
  }
  for (const t of tx.tokenTransfers ?? []) {
    const decimals = decimalsByMint.get(t.mint) ?? (t.tokenStandard === "NonFungible" ? 0 : 6);
    push({
      signature: tx.signature,
      timestamp: tx.timestamp,
      from: t.fromUserAccount,
      to: t.toUserAccount,
      mint: t.mint,
      amount: t.tokenAmount,
      decimals,
      rawAmount: toRaw(t.tokenAmount, decimals),
      txType: tx.type,
      source: tx.source,
    });
  }
  return { incoming, outgoing };
}

/** Read every inbound and outbound transfer for `address` between `from` and `to` (unix seconds) on mainnet. */
export async function fetchWalletFlows(address: string, from: number, to: number): Promise<WalletFlows> {
  if (!env.heliusApiKey) throw new Error("HELIUS_API_KEY is not configured");
  const out: WalletFlows = { incoming: [], outgoing: [], truncated: false };
  let before: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(`${env.heliusBase}/v0/addresses/${address}/transactions`);
    url.searchParams.set("api-key", env.heliusApiKey);
    url.searchParams.set("limit", "100");
    if (before) url.searchParams.set("before", before);

    const res = await fetchWithRetry(url.toString());
    const txs = (await res.json()) as HeliusTx[];
    if (!Array.isArray(txs) || txs.length === 0) return out;

    for (const tx of txs) {
      if (tx.timestamp > to || tx.timestamp < from) continue;
      const m = mapHeliusTx(tx, address);
      out.incoming.push(...m.incoming);
      out.outgoing.push(...m.outgoing);
    }
    const oldest = txs[txs.length - 1];
    if (oldest.timestamp < from) return out;
    before = oldest.signature;
  }
  out.truncated = true;
  return out;
}

async function fetchWithRetry(url: string, attempts = 4): Promise<Response> {
  let last = "";
  for (let i = 0; i < attempts; i++) {
    const res = await fetch(url, { cache: "no-store" });
    if (res.ok) return res;
    last = `${res.status} ${await res.text().catch(() => "")}`;
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 400 * 2 ** i));
  }
  throw new Error(`Helius request failed: ${last.slice(0, 200)}`);
}
