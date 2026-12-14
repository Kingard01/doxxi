import "server-only";
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { WSOL_MINT } from "@/lib/constants";
import type { RawTransfer } from "@/lib/types";
import { env } from "./config";
import type { WalletFlows } from "./helius";
import { cached } from "./store";

/**
 * Wallet history from any Solana RPC (no Helius needed).
 *
 * Incoming SPL transfers don't list the wallet itself, only its token accounts, so this reads signatures for the
 * wallet AND each of its token accounts (current accounts, plus the associated token accounts of common payment
 * mints, which still have their history even if they were closed). It then parses every transaction and extracts
 * system / SPL / Token-2022 transfers, including CPI ones (Squads payouts, payroll programs).
 */

const SQUADS_PROGRAMS = new Set([
  "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf", // Squads v4
  "SMPLecH534NA9acpos4G6x7uf3LuHvZhWVTHJm4Cg4", // Squads v3
]);

/** Mints whose ATA we always check, even if the account has since been closed. */
const COMMON_PAYMENT_MINTS = [
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", // WIF
];

const MAX_TOKEN_ACCOUNTS = 150;
const MAX_TXS = 1500;
const SIG_PAGE = 1000;
const PARSE_CHUNK = 20;

interface ParsedIx {
  program?: string;
  parsed?: unknown;
}

interface TokenAcct {
  owner: string;
  mint: string;
  decimals: number;
}

/** Extract the wallet's inbound and outbound transfers from one parsed transaction. */
export function mapParsedTx(
  tx: ParsedTransactionWithMeta | null,
  signature: string,
  address: string,
): { incoming: RawTransfer[]; outgoing: RawTransfer[] } {
  const incoming: RawTransfer[] = [];
  const outgoing: RawTransfer[] = [];
  if (!tx || !tx.meta || tx.meta.err || !tx.blockTime) return { incoming, outgoing };

  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const accounts = new Map<string, TokenAcct>();
  for (const b of [...(tx.meta.preTokenBalances ?? []), ...(tx.meta.postTokenBalances ?? [])]) {
    if (b.owner) accounts.set(keys[b.accountIndex], { owner: b.owner, mint: b.mint, decimals: b.uiTokenAmount.decimals });
  }
  const source = keys.some((k) => SQUADS_PROGRAMS.has(k)) ? "SQUADS" : "RPC";
  const ixs: ParsedIx[] = [
    ...(tx.transaction.message.instructions as ParsedIx[]),
    ...(tx.meta.innerInstructions ?? []).flatMap((i) => i.instructions as ParsedIx[]),
  ];

  const push = (t: Omit<RawTransfer, "signature" | "timestamp" | "txType" | "source">) => {
    if (t.from === t.to || t.amount <= 0) return;
    const full: RawTransfer = { ...t, signature, timestamp: tx.blockTime!, txType: "TRANSFER", source };
    if (t.to === address) incoming.push(full);
    else if (t.from === address) outgoing.push(full);
  };

  for (const ix of ixs) {
    const p = ix.parsed as { type?: string; info?: Record<string, unknown> } | undefined;
    if (!p || typeof p !== "object" || !p.info) continue;
    const info = p.info;

    if (ix.program === "system" && (p.type === "transfer" || p.type === "transferWithSeed")) {
      const lamports = Number(info.lamports ?? 0);
      push({
        from: String(info.source),
        to: String(info.destination),
        mint: WSOL_MINT,
        amount: lamports / 1e9,
        decimals: 9,
        rawAmount: String(info.lamports ?? 0),
      });
      continue;
    }

    if ((ix.program === "spl-token" || ix.program === "spl-token-2022") && (p.type === "transfer" || p.type === "transferChecked")) {
      const src = accounts.get(String(info.source));
      const dst = accounts.get(String(info.destination));
      const ta = info.tokenAmount as { amount?: string; decimals?: number } | undefined;
      const mint = (info.mint as string | undefined) ?? dst?.mint ?? src?.mint;
      const to = dst?.owner;
      const from = src?.owner ?? (info.authority as string | undefined) ?? (info.multisigAuthority as string | undefined);
      const raw = ta?.amount ?? (info.amount as string | undefined);
      if (!mint || !to || !from || raw == null) continue;
      const decimals = ta?.decimals ?? dst?.decimals ?? src?.decimals ?? 0;
      push({ from, to, mint, amount: Number(raw) / 10 ** decimals, decimals, rawAmount: String(raw) });
    }
  }
  return { incoming, outgoing };
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
}

async function signaturesInRange(conn: Connection, addr: PublicKey, from: number, to: number, pages: number) {
  const out: { signature: string; blockTime: number }[] = [];
  let before: string | undefined;
  for (let page = 0; page < pages; page++) {
    const batch = await withRetry(() => conn.getSignaturesForAddress(addr, { before, limit: SIG_PAGE }));
    if (batch.length === 0) break;
    let done = false;
    for (const s of batch) {
      if (s.err || !s.blockTime || s.blockTime > to) continue;
      if (s.blockTime < from) {
        done = true;
        break;
      }
      out.push({ signature: s.signature, blockTime: s.blockTime });
    }
    if (done || batch.length < SIG_PAGE) break;
    before = batch[batch.length - 1].signature;
  }
  return out;
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

async function fetchUncached(address: string, from: number, to: number): Promise<WalletFlows> {
  const conn = new Connection(env.mainnetRpcUrl, { commitment: "confirmed" });
  const owner = new PublicKey(address);
  const out: WalletFlows = { incoming: [], outgoing: [], truncated: false };

  // 1. Every address whose history can contain this wallet's transfers.
  const [spl, t22] = await Promise.all([
    withRetry(() => conn.getTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID })),
    withRetry(() => conn.getTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID })).catch(() => ({ value: [] })),
  ]);
  const tokenAccounts = new Set<string>([
    ...COMMON_PAYMENT_MINTS.map((m) => getAssociatedTokenAddressSync(new PublicKey(m), owner, true).toBase58()),
    ...[...spl.value, ...t22.value].map((a) => a.pubkey.toBase58()),
  ]);
  const accountList = [...tokenAccounts];
  if (accountList.length > MAX_TOKEN_ACCOUNTS) out.truncated = true;

  // 2. Signatures in range, deduplicated across the wallet and its token accounts.
  const sigs = new Map<string, number>();
  for (const s of await signaturesInRange(conn, owner, from, to, 10)) sigs.set(s.signature, s.blockTime);
  await pool(accountList.slice(0, MAX_TOKEN_ACCOUNTS), 4, async (a) => {
    for (const s of await signaturesInRange(conn, new PublicKey(a), from, to, 3)) sigs.set(s.signature, s.blockTime);
  });
  let list = [...sigs.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  if (list.length > MAX_TXS) {
    out.truncated = true;
    list = list.slice(0, MAX_TXS);
  }

  // 3. Parse transactions in small batches, falling back to one-by-one if the RPC rejects batch calls.
  const chunks: string[][] = [];
  for (let i = 0; i < list.length; i += PARSE_CHUNK) chunks.push(list.slice(i, i + PARSE_CHUNK));
  await pool(chunks, 3, async (chunk) => {
    let txs: (ParsedTransactionWithMeta | null)[];
    try {
      txs = await withRetry(() => conn.getParsedTransactions(chunk, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }), 3);
    } catch {
      txs = [];
      for (const s of chunk)
        txs.push(await withRetry(() => conn.getParsedTransaction(s, { maxSupportedTransactionVersion: 0, commitment: "confirmed" })));
    }
    txs.forEach((tx, i) => {
      const m = mapParsedTx(tx, chunk[i], address);
      out.incoming.push(...m.incoming);
      out.outgoing.push(...m.outgoing);
    });
  });
  return out;
}

/**
 * Cached for 10 minutes per (wallet, period), so the statement build right after a preview doesn't
 * re-read the chain. Transactions are immutable; only new ones inside the window would be missed.
 */
export function fetchWalletFlowsRpc(address: string, from: number, to: number): Promise<WalletFlows> {
  return cached(`flows:rpc:${address}:${from}:${to}`, 600, () => fetchUncached(address, from, to));
}
