import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { type Connection, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { PUBLIC_CLUSTER } from "./constants";

/** One way to pay a 402 quote from a Doxxi paid endpoint (see lib/server/payments.ts). */
export interface PayOption {
  asset: "USDC" | "SOL";
  /** Base units: USDC micro-units or lamports. */
  amount: bigint;
  decimals: number;
  /** USDC mint address (unused for SOL). */
  mint: string;
  payTo: string;
  reference: string;
  token: string;
}

export interface Quote {
  priceUsd: number;
  options: PayOption[];
}

interface Accept {
  asset: string;
  assetSymbol: string;
  decimals: number;
  maxAmountRequired: string;
  payTo: string;
  extra: { reference: string; token: string };
}

export function parseQuote(body: { priceUsd?: number; accepts?: Accept[] }): Quote {
  const options = (body.accepts ?? [])
    .filter((a) => a.assetSymbol === "USDC" || a.assetSymbol === "SOL")
    .map((a) => ({
      asset: a.assetSymbol as "USDC" | "SOL",
      amount: BigInt(a.maxAmountRequired),
      decimals: a.decimals,
      mint: a.asset,
      payTo: a.payTo,
      reference: a.extra.reference,
      token: a.extra.token,
    }));
  if (options.length === 0) throw new Error("The server didn't offer a way to pay.");
  return { priceUsd: body.priceUsd ?? Number(options.find((o) => o.asset === "USDC")?.amount ?? 0) / 1e6, options };
}

export const formatAmount = (o: Pick<PayOption, "amount" | "decimals" | "asset">) => {
  const n = Number(o.amount) / 10 ** o.decimals;
  return `${n.toLocaleString("en-US", { maximumFractionDigits: o.asset === "SOL" ? 4 : 2 })} ${o.asset}`;
};

const net = PUBLIC_CLUSTER === "devnet" ? "devnet " : "";

/**
 * The transfer that pays `o`, with the quote's reference key attached (read-only, non-signer) so the server can
 * find it. Checks the payer's balance first, because wallets report a short balance only as a vague failure.
 */
export async function buildPaymentTx(connection: Connection, payer: PublicKey, o: PayOption): Promise<Transaction> {
  const to = new PublicKey(o.payTo);
  if (to.equals(payer))
    throw new Error("The connected wallet is the Doxxi treasury, the wallet that receives payments, so it can't pay itself. Switch to a different wallet to buy a report.");
  const reference = { pubkey: new PublicKey(o.reference), isSigner: false, isWritable: false };
  const lamports = await connection.getBalance(payer, "confirmed");
  const tx = new Transaction();

  if (o.asset === "SOL") {
    if (BigInt(lamports) < o.amount + BigInt(10_000))
      throw new Error(`Not enough ${net}SOL: this needs ${formatAmount(o)} plus a small fee.${net ? " Get free devnet SOL at faucet.solana.com." : ""}`);
    const ix = SystemProgram.transfer({ fromPubkey: payer, toPubkey: to, lamports: o.amount });
    ix.keys.push(reference);
    tx.add(ix);
  } else {
    if (lamports < 3_000_000) throw new Error(`You need a little ${net}SOL for the fee (about 0.003).${net ? " Get free devnet SOL at faucet.solana.com." : ""}`);
    const mint = new PublicKey(o.mint);
    const from = getAssociatedTokenAddressSync(mint, payer);
    const dest = getAssociatedTokenAddressSync(mint, to, true);
    const bal = await connection.getTokenAccountBalance(from, "confirmed").catch(() => null);
    if (!bal || BigInt(bal.value.amount) < o.amount)
      throw new Error(`Not enough ${net}USDC: this needs ${formatAmount(o)}.${net ? " Get free devnet USDC at faucet.circle.com (pick Solana Devnet), or pay in SOL." : ""}`);
    tx.add(createAssociatedTokenAccountIdempotentInstruction(payer, dest, to, mint));
    const ix = createTransferCheckedInstruction(from, mint, dest, payer, o.amount, o.decimals);
    ix.keys.push(reference);
    tx.add(ix);
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  tx.feePayer = payer;
  return tx;
}

/** The X-PAYMENT header for a paid retry. */
export const paymentHeader = (token: string, signature: string) => btoa(JSON.stringify({ token, signature }));
