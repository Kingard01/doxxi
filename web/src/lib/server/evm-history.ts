import "server-only";
import { formatUnits } from "viem";
import { CHAINS, NATIVE_MINT, type ChainId } from "@/lib/chains";
import type { RawTransfer } from "@/lib/types";
import { env } from "./config";
import type { WalletFlows } from "./helius";

/**
 * EVM wallet history. Alchemy (alchemy_getAssetTransfers) when ALCHEMY_API_KEY is set, otherwise Blockscout's v2
 * REST API (no key needed; BLOCKSCOUT_API_KEY raises rate limits). Both are mapped to Blockscout-shaped items and
 * go through the same mapEvmItems().
 *
 * Blockscout:
 * Reads three lists for the address, newest first, until past the start of the period:
 *  - token-transfers (ERC-20 only; NFTs are not income)
 *  - transactions (top-level native coin transfers)
 *  - internal-transactions (native coin sent by contracts, e.g. Safe payouts, payroll contracts)
 */

const PAGE_LIMIT = 20; // Blockscout returns 50 items a page: up to 1,000 items per list
const TIMEOUT_MS = 20_000;

/** Methods that mean the transaction was a trade, not a payment. Lower-cased, matched as substrings. */
const SWAP_METHODS = ["swap", "exactinput", "exactoutput", "multicall", "execute", "unoswap", "uniswap", "fillorder", "fillquote", "trade", "zap", "sellto", "buyto"];

interface BsAddress {
  hash?: string | null;
  name?: string | null;
  is_contract?: boolean;
  is_scam?: boolean;
  implementations?: { name?: string | null }[] | null;
}

export interface BsTokenTransfer {
  from?: BsAddress | null;
  to?: BsAddress | null;
  log_index?: number | string | null;
  method?: string | null;
  timestamp?: string | null;
  token?: {
    address?: string | null;
    address_hash?: string | null;
    decimals?: string | number | null;
    symbol?: string | null;
    type?: string | null;
    reputation?: string | null;
  } | null;
  token_type?: string | null;
  total?: { decimals?: string | number | null; value?: string | null } | null;
  transaction_hash?: string | null;
  tx_hash?: string | null;
}

export interface BsTransaction {
  hash?: string | null;
  from?: BsAddress | null;
  to?: BsAddress | null;
  value?: string | null;
  timestamp?: string | null;
  status?: string | null;
  result?: string | null;
  method?: string | null;
}

export interface BsInternalTransaction {
  from?: BsAddress | null;
  to?: BsAddress | null;
  value?: string | null;
  timestamp?: string | null;
  index?: number | string | null;
  success?: boolean | null;
  error?: string | null;
  transaction_hash?: string | null;
  tx_hash?: string | null;
}

export interface EvmItems {
  tokenTransfers: BsTokenTransfer[];
  transactions: BsTransaction[];
  internal: BsInternalTransaction[];
}

const lc = (s: string | null | undefined) => (s ?? "").toLowerCase();
const ts = (iso: string | null | undefined) => (iso ? Math.floor(Date.parse(iso) / 1000) : NaN);
const isSafe = (a: BsAddress | null | undefined) =>
  !!a && (/safe/i.test(a.name ?? "") || (a.implementations ?? []).some((i) => /safe/i.test(i.name ?? "")));
/** Safe's execTransaction, by name or by selector when Blockscout hasn't decoded it. */
const SAFE_EXEC = new Set(["exectransaction", "0x6a761202"]);
const isSwapMethod = (m: string | null | undefined) => {
  const s = lc(m);
  return !!s && SWAP_METHODS.some((k) => s.includes(k));
};

function amountOf(value: string, decimals: number): number {
  try {
    return Number(formatUnits(BigInt(value), decimals));
  } catch {
    return NaN;
  }
}

/**
 * Turn Blockscout items into the wallet's inbound and outbound transfers. Pure, so it is unit tested.
 * Signatures: `txhash:logIndex` for tokens, `txhash:tx` for a top-level native transfer, `txhash:iN` for internal ones.
 */
export function mapEvmItems(address: string, chain: ChainId, items: EvmItems): { incoming: RawTransfer[]; outgoing: RawTransfer[] } {
  const me = lc(address);
  const native = CHAINS[chain].native;

  // Per transaction: does the wallet also send something (a trade), what method was called, was a Safe involved.
  const outLeg = new Set<string>();
  const methods = new Map<string, string>();
  const safeTx = new Set<string>();
  const hashOf = (i: { transaction_hash?: string | null; tx_hash?: string | null; hash?: string | null }) => lc(i.transaction_hash ?? i.tx_hash ?? i.hash);

  for (const t of items.tokenTransfers) {
    const h = hashOf(t);
    if (lc(t.from?.hash) === me && t.total?.value && t.total.value !== "0") outLeg.add(h);
    if (t.method) methods.set(h, t.method);
  }
  for (const t of items.transactions) {
    const h = hashOf(t);
    if (lc(t.from?.hash) === me && t.value && t.value !== "0" && t.status !== "error") outLeg.add(h);
    if (t.method) methods.set(h, t.method);
  }
  for (const t of items.internal) {
    if (lc(t.from?.hash) === me && t.value && t.value !== "0" && t.success !== false && !t.error) outLeg.add(hashOf(t));
  }

  const incoming: RawTransfer[] = [];
  const outgoing: RawTransfer[] = [];
  const push = (r: RawTransfer, safe: boolean) => {
    const h = r.signature.split(":")[0];
    const isSafeTx = safe || safeTx.has(h) || SAFE_EXEC.has(lc(methods.get(h)));
    if (isSafeTx) safeTx.add(h);
    const swap = isSwapMethod(methods.get(h)) || (r.to === me && outLeg.has(h));
    const t: RawTransfer = { ...r, txType: swap ? "SWAP" : "TRANSFER", source: isSafeTx ? "SAFE" : "EVM" };
    if (t.to === me && t.from !== me) incoming.push(t);
    else if (t.from === me && t.to !== me) outgoing.push(t);
  };

  for (const t of items.tokenTransfers) {
    const tokenType = t.token?.type ?? t.token_type ?? "ERC-20";
    if (tokenType !== "ERC-20") continue;
    // Blockscout flags known scam tokens and senders (address-poisoning, fake airdrops).
    if (t.token?.reputation === "scam" || t.from?.is_scam) continue;
    const mint = lc(t.token?.address_hash ?? t.token?.address);
    const value = t.total?.value;
    const decRaw = t.total?.decimals ?? t.token?.decimals;
    const h = hashOf(t);
    const time = ts(t.timestamp);
    if (!mint || !value || decRaw == null || !h || !Number.isFinite(time)) continue;
    const decimals = Number(decRaw);
    const amount = amountOf(value, decimals);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    push(
      { signature: `${h}:${t.log_index ?? 0}`, timestamp: time, from: lc(t.from?.hash), to: lc(t.to?.hash), mint, amount, decimals, rawAmount: value, txType: "", source: "" },
      isSafe(t.from),
    );
  }

  // Top-level native transfers. Remember them so an internal call that repeats the same transfer isn't counted twice.
  const topLevel = new Set<string>();
  for (const t of items.transactions) {
    const h = hashOf(t);
    const time = ts(t.timestamp);
    if (!h || !t.value || t.value === "0" || t.status === "error" || !Number.isFinite(time)) continue;
    const from = lc(t.from?.hash);
    const to = lc(t.to?.hash);
    topLevel.add(`${h}|${from}|${to}|${t.value}`);
    push(
      { signature: `${h}:tx`, timestamp: time, from, to, mint: NATIVE_MINT, amount: amountOf(t.value, native.decimals), decimals: native.decimals, rawAmount: t.value, txType: "", source: "" },
      isSafe(t.from),
    );
  }

  for (const t of items.internal) {
    const h = hashOf(t);
    const time = ts(t.timestamp);
    if (!h || !t.value || t.value === "0" || t.success === false || t.error || !Number.isFinite(time)) continue;
    const from = lc(t.from?.hash);
    const to = lc(t.to?.hash);
    if (topLevel.has(`${h}|${from}|${to}|${t.value}`)) continue;
    push(
      { signature: `${h}:i${t.index ?? 0}`, timestamp: time, from, to, mint: NATIVE_MINT, amount: amountOf(t.value, native.decimals), decimals: native.decimals, rawAmount: t.value, txType: "", source: "" },
      isSafe(t.from),
    );
  }

  return { incoming, outgoing };
}

export class EvmHistoryError extends Error {}

function host(chain: ChainId): string {
  const h = env.blockscoutUrl(chain) ?? CHAINS[chain].blockscout;
  if (!h) throw new EvmHistoryError(`${CHAINS[chain].name} has no EVM history provider`);
  return h.replace(/\/+$/, "");
}

async function getJson<T>(url: string, chain: ChainId): Promise<T> {
  const name = CHAINS[chain].name;
  for (let i = 0; i < 4; i++) {
    let res: Response;
    try {
      res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      if (i === 3) throw new EvmHistoryError(`Could not reach the ${name} explorer (${(e as Error).message})`);
      await new Promise((r) => setTimeout(r, 600 * 2 ** i));
      continue;
    }
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && type.includes("json")) return (await res.json()) as T;
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 600 * 2 ** i));
      continue;
    }
    if (res.status === 403 || (res.ok && !type.includes("json")))
      throw new EvmHistoryError(
        `The ${name} explorer (${new URL(url).host}) refused the request (bot protection). Set BLOCKSCOUT_API_KEY or BLOCKSCOUT_${chain.toUpperCase()}_URL.`,
      );
    throw new EvmHistoryError(`The ${name} explorer returned HTTP ${res.status}`);
  }
  throw new EvmHistoryError(`The ${name} explorer is rate limiting requests; try again in a minute`);
}

/** Read one paginated list, newest first, until items are older than `from`. */
async function readList<T extends { timestamp?: string | null }>(
  chain: ChainId,
  path: string,
  query: Record<string, string>,
  from: number,
): Promise<{ items: T[]; truncated: boolean }> {
  const out: T[] = [];
  let params: Record<string, string> | null = { ...query };
  for (let page = 0; page < PAGE_LIMIT && params; page++) {
    const q = new URLSearchParams(params);
    if (env.blockscoutApiKey) q.set("apikey", env.blockscoutApiKey);
    const r: { items?: T[]; next_page_params?: Record<string, string | number | null> | null } = await getJson(`${host(chain)}${path}?${q}`, chain);
    const items = r.items ?? [];
    out.push(...items);
    const oldest = items.length ? ts(items[items.length - 1].timestamp) : NaN;
    if (!r.next_page_params || items.length === 0 || (Number.isFinite(oldest) && oldest < from)) return { items: out, truncated: false };
    params = { ...query };
    for (const [k, v] of Object.entries(r.next_page_params)) if (v != null) params[k] = String(v);
  }
  return { items: out, truncated: params !== null };
}

// ------------------------------------------------------------------ Alchemy

export interface AlchemyTransfer {
  uniqueId?: string | null;
  hash: string;
  from: string | null;
  to: string | null;
  category: "external" | "internal" | "erc20" | string;
  rawContract?: { value?: string | null; address?: string | null; decimal?: string | null } | null;
  metadata?: { blockTimestamp?: string | null } | null;
}

const ALCHEMY_PAGES = 10; // 1,000 transfers a page

/** Convert Alchemy transfers to the Blockscout item shapes mapEvmItems() reads. */
export function alchemyToItems(transfers: AlchemyTransfer[]): EvmItems {
  const out: EvmItems = { tokenTransfers: [], transactions: [], internal: [] };
  const seen = new Set<string>();
  for (const t of transfers) {
    const id = t.uniqueId ?? `${t.hash}:${t.category}:${t.from}:${t.to}:${t.rawContract?.value}`;
    if (seen.has(id)) continue; // the same transfer comes back from both the to- and from-address queries
    seen.add(id);
    const raw = t.rawContract?.value;
    if (!raw) continue;
    let value: string;
    try {
      value = BigInt(raw).toString();
    } catch {
      continue;
    }
    const parts = (t.uniqueId ?? "").split(":");
    const timestamp = t.metadata?.blockTimestamp ?? null;
    const from = { hash: t.from };
    const to = { hash: t.to };
    if (t.category === "erc20") {
      const dec = t.rawContract?.decimal;
      out.tokenTransfers.push({
        from,
        to,
        log_index: parts[1] === "log" ? Number(parts[2]) : 0,
        timestamp,
        token: { address_hash: t.rawContract?.address ?? null, decimals: dec != null ? Number(dec) : null, type: "ERC-20" },
        total: { value },
        transaction_hash: t.hash,
      });
    } else if (t.category === "external") {
      out.transactions.push({ hash: t.hash, from, to, value, timestamp, status: "ok" });
    } else if (t.category === "internal") {
      out.internal.push({ transaction_hash: t.hash, index: parts[1] === "internal" ? Number(parts[2] ?? 0) : 0, from, to, value, timestamp, success: true });
    }
  }
  return out;
}

async function alchemyTransfers(address: string, chain: ChainId, direction: "toAddress" | "fromAddress", from: number): Promise<{ items: AlchemyTransfer[]; truncated: boolean }> {
  const net = CHAINS[chain].alchemy!;
  const url = `https://${net.network}.g.alchemy.com/v2/${env.alchemyApiKey}`;
  const items: AlchemyTransfer[] = [];
  let pageKey: string | undefined;
  for (let page = 0; page < ALCHEMY_PAGES; page++) {
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "alchemy_getAssetTransfers",
      params: [
        {
          fromBlock: "0x0",
          toBlock: "latest",
          [direction]: address,
          category: net.internal ? ["external", "internal", "erc20"] : ["external", "erc20"],
          withMetadata: true,
          excludeZeroValue: true,
          maxCount: "0x3e8",
          order: "desc",
          ...(pageKey ? { pageKey } : {}),
        },
      ],
    };
    let r: { result?: { transfers: AlchemyTransfer[]; pageKey?: string }; error?: { message: string } } | null = null;
    for (let i = 0; i < 4 && !r; i++) {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((ok) => setTimeout(ok, 600 * 2 ** i));
        continue;
      }
      if (!res.ok) throw new EvmHistoryError(`Alchemy (${CHAINS[chain].name}) returned HTTP ${res.status}`);
      r = await res.json();
    }
    if (!r) throw new EvmHistoryError(`Alchemy (${CHAINS[chain].name}) is rate limiting requests; try again in a minute`);
    if (r.error || !r.result) throw new EvmHistoryError(`Alchemy (${CHAINS[chain].name}): ${r.error?.message ?? "no result"}`);
    items.push(...r.result.transfers);
    const last = r.result.transfers[r.result.transfers.length - 1];
    const oldest = ts(last?.metadata?.blockTimestamp);
    if (!r.result.pageKey || !last || (Number.isFinite(oldest) && oldest < from)) return { items, truncated: false };
    pageKey = r.result.pageKey;
  }
  return { items, truncated: true };
}

// ------------------------------------------------------------------ entry point

/** Inbound and outbound transfers of an EVM wallet in [from, to]. */
export async function fetchEvmFlows(address: string, chain: ChainId, from: number, to: number): Promise<WalletFlows> {
  if (env.alchemyApiKey && CHAINS[chain].alchemy) {
    const [inc, out] = await Promise.all([alchemyTransfers(address, chain, "toAddress", from), alchemyTransfers(address, chain, "fromAddress", from)]);
    const inPeriod = [...inc.items, ...out.items].filter((t) => {
      const x = ts(t.metadata?.blockTimestamp);
      return x >= from && x <= to;
    });
    return { ...mapEvmItems(address, chain, alchemyToItems(inPeriod)), truncated: inc.truncated || out.truncated, warnings: [] };
  }
  const base = `/api/v2/addresses/${address.toLowerCase()}`;
  const warnings: string[] = [];
  const [tt, tx, itx] = await Promise.all([
    readList<BsTokenTransfer>(chain, `${base}/token-transfers`, { type: "ERC-20" }, from),
    readList<BsTransaction>(chain, `${base}/transactions`, {}, from),
    // Internal transactions are slow to index on busy wallets. Losing them only hides native coin paid by contracts.
    readList<BsInternalTransaction>(chain, `${base}/internal-transactions`, {}, from).catch((e: Error) => {
      warnings.push(`Could not read ${CHAINS[chain].native.symbol} sent by contracts (${e.message}); token payments and direct transfers are complete.`);
      return { items: [] as BsInternalTransaction[], truncated: false };
    }),
  ]);
  const inPeriod = <T extends { timestamp?: string | null }>(xs: T[]) => xs.filter((x) => {
    const t = ts(x.timestamp);
    return t >= from && t <= to;
  });
  const flows = mapEvmItems(address, chain, { tokenTransfers: inPeriod(tt.items), transactions: inPeriod(tx.items), internal: inPeriod(itx.items) });
  return { ...flows, truncated: tt.truncated || tx.truncated || itx.truncated, warnings };
}
