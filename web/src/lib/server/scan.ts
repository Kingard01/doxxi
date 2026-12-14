import "server-only";
import { Connection, PublicKey } from "@solana/web3.js";
import { CHAINS, isEvm, type ChainId } from "@/lib/chains";
import { classify, summarize, type ConfirmationHit } from "@/lib/classify";
import { confirmationPda, decodeConfirmation } from "@/lib/program";
import { CATEGORIES, type IncomeLine, type RawTransfer, type ScanResult } from "@/lib/types";
import registry from "@/data/known-payers.json";
import { env, historyProvider, liveDataAvailable, livePricesAvailable } from "./config";
import { demoFlows, demoPricer } from "./demo";
import { EvmHistoryError, fetchEvmFlows } from "./evm-history";
import { fetchWalletFlows } from "./helius";
import { fetchWalletFlowsRpc } from "./rpc-history";
import { createLivePricer, type Pricer } from "./pricing";

export interface ScanParams {
  /** Chain the income wallet is on. Defaults to Solana. EVM addresses must already be lowercased. */
  chain?: ChainId;
  address: string;
  from: number;
  to: number;
  currency: string;
  ownWallets: string[];
  demo: boolean;
  /** demo only: show this wallet as one of the bounty payers */
  payerOverride?: string;
}

export class ScanError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const MAX_PERIOD = 366 * 86400;
const MAX_PRICED_MINTS = 60;

export function validatePeriod(from: number, to: number) {
  const now = Math.floor(Date.now() / 1000);
  if (!(from < to)) throw new ScanError(400, "`from` must be before `to`");
  if (to - from > MAX_PERIOD) throw new ScanError(400, "Period cannot exceed 12 months");
  if (to > now + 86400) throw new ScanError(400, "`to` cannot be in the future");
}

/** Look up onchain payer confirmations for candidate transfers (on the statement cluster). */
export async function lookupConfirmations(address: string, transfers: RawTransfer[]): Promise<Map<string, ConfirmationHit>> {
  const out = new Map<string, ConfirmationHit>();
  const cands = transfers.filter((t) => t.to === address);
  if (cands.length === 0) return out;
  const conn = new Connection(env.rpcUrl, "confirmed");
  const pdas = cands.map((t) => confirmationPda(new PublicKey(t.from), t.signature));
  for (let i = 0; i < pdas.length; i += 100) {
    const infos = await conn.getMultipleAccountsInfo(pdas.slice(i, i + 100));
    infos.forEach((info, j) => {
      if (!info) return;
      const t = cands[i + j];
      const c = decodeConfirmation(info.data);
      if (!c || c.earner !== address || c.payer !== t.from || c.signature !== t.signature || c.mint !== t.mint) return;
      // Amount must match within 0.5% (guards against confirming a different transfer in the same tx).
      const raw = BigInt(t.rawAmount);
      const diff = c.amount > raw ? c.amount - raw : raw - c.amount;
      if (raw > BigInt(0) && diff * BigInt(200) > raw) return;
      out.set(t.signature, {
        address: pdas[i + j].toBase58(),
        payer: c.payer,
        category: CATEGORIES.find((x) => x.code === c.category)?.id ?? "other",
      });
    });
  }
  return out;
}

function knownPayerMap(): Map<string, string> {
  return new Map(Object.entries((registry as { payers: Record<string, string> }).payers));
}

export interface ScanOutput extends ScanResult {
  lines: IncomeLine[];
}

export async function scanIncome(p: ScanParams): Promise<ScanOutput> {
  validatePeriod(p.from, p.to);
  const chain: ChainId = p.chain ?? "solana";
  const evm = isEvm(chain);
  const warnings: string[] = [];
  const useDemo = p.demo || !liveDataAvailable();
  if (!p.demo && useDemo) warnings.push("Live chain data is not configured on this server — showing demo data.");

  let incoming: RawTransfer[];
  let outgoing: RawTransfer[];
  let confirmations: Map<string, ConfirmationHit>;
  let knownPayers = knownPayerMap();
  const own = new Set(p.ownWallets);
  let pricer: Pricer;

  if (useDemo) {
    const d = demoFlows(p.address, p.from, p.to, { payerOverride: p.payerOverride });
    incoming = d.incoming;
    outgoing = d.outgoing;
    confirmations = d.confirmations;
    // Confirmations made from the /confirm demo are real devnet accounts — merge them in when reachable.
    try {
      for (const [sig, hit] of await lookupConfirmations(p.address, incoming)) confirmations.set(sig, hit);
    } catch {
      /* RPC unavailable: fixture confirmations only */
    }
    knownPayers = new Map([...knownPayers, ...d.knownPayers]);
    d.ownWallets.forEach((w) => own.add(w));
    pricer = demoPricer(p.currency);
  } else {
    // Check pricing first: no point reading the chain if we can't value anything.
    if (!livePricesAvailable()) throw new ScanError(503, "Pricing is not configured on this server (COINGECKO_API_KEY).");
    const flows = evm
      ? await fetchEvmFlows(p.address, chain, p.from, p.to).catch((e: Error) => {
          throw new ScanError(502, e instanceof EvmHistoryError ? e.message : `Could not read ${CHAINS[chain].name} wallet history (${e.message.slice(0, 120)})`);
        })
      : historyProvider() === "helius"
        ? await fetchWalletFlows(p.address, p.from, p.to)
        : await fetchWalletFlowsRpc(p.address, p.from, p.to).catch((e: Error) => {
            throw new ScanError(502, `Could not read wallet history from the Solana RPC (${e.message.slice(0, 120)}). Try again, or set MAINNET_RPC_URL to a dedicated RPC.`);
          });
    if (flows.truncated) warnings.push("This wallet is very active; only its most recent transactions were scanned, so older income in the period may be missing.");
    warnings.push(...(flows.warnings ?? []));
    incoming = flows.incoming;
    outgoing = flows.outgoing;
    if (evm) {
      // Payer confirmations are Solana accounts keyed by Solana transfers; EVM income has none.
      confirmations = new Map();
    } else {
      try {
        confirmations = await lookupConfirmations(p.address, incoming);
      } catch (e) {
        warnings.push("Could not read payer confirmations right now; all lines shown as unconfirmed.");
        console.warn("confirmation lookup failed", e);
        confirmations = new Map();
      }
    }
    // Price the most frequent mints first; skip NFTs. Long-tail spam beyond the cap is left unpriced.
    const counts = new Map<string, number>();
    for (const t of [...incoming, ...outgoing]) if (!(t.decimals === 0 && t.amount === 1)) counts.set(t.mint, (counts.get(t.mint) ?? 0) + 1);
    const mints = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);
    if (mints.length > MAX_PRICED_MINTS) warnings.push(`Priced the ${MAX_PRICED_MINTS} most frequent tokens; ${mints.length - MAX_PRICED_MINTS} rarer tokens were left unpriced.`);
    pricer = await createLivePricer(mints.slice(0, MAX_PRICED_MINTS), p.from, p.to, p.currency, chain);
  }

  const lines = classify({
    address: p.address,
    incoming,
    outgoing,
    ownWallets: own,
    quote: (m, ts) => pricer.quote(m, ts),
    confirmations,
    knownPayers,
  });
  return {
    chain,
    address: p.address,
    from: p.from,
    to: p.to,
    currency: p.currency,
    dataSource: useDemo ? "demo" : "live",
    lines,
    summary: summarize(lines, p.currency, p.from, p.to),
    warnings,
  };
}
