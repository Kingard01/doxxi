import "server-only";
import { CHAINS, isEvm, type ChainId } from "@/lib/chains";
import { classify, summarize, type ConfirmationHit } from "@/lib/classify";
import { type IncomeLine, type RawTransfer, type ScanResult } from "@/lib/types";
import registry from "@/data/known-payers.json";
import { historyProvider, liveDataAvailable, livePricesAvailable } from "./config";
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
    // The program does not store a confirmation account per transfer.
    confirmations = new Map();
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
