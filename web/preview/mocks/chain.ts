// Simulated Solana for the preview: decodes the real Doxxi instructions the app builds and keeps the resulting
// "accounts" in memory, so the app's own verification logic has something to check against.
import { Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { Buffer } from "buffer";
import { confirmationPda, DISC, programId, statementPda } from "@/lib/program";
import { CATEGORIES, type Category } from "@/lib/types";
import { rb58 } from "./bus";

export interface OnchainStatement {
  earner: string;
  issuer: string;
  statementId: bigint;
  periodStart: number;
  periodEnd: number;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: string;
  createdAt: number;
  revoked: boolean;
}

export interface OnchainConfirmation {
  address: string;
  payer: string;
  earner: string;
  signature: string;
  mint: string;
  amount: bigint;
  category: Category;
}

export const chain = {
  statements: new Map<string, OnchainStatement>(),
  confirmations: new Map<string, OnchainConfirmation>(), // keyed by transfer signature
};

const eq = (a: Uint8Array, b: Uint8Array) => a.length >= b.length && b.every((x, i) => a[i] === x);

export function describeTx(tx: Transaction): { label: string; count: number } {
  const pid = programId();
  let issue = 0,
    confirm = 0,
    other = 0;
  for (const ix of tx.instructions) {
    if (!ix.programId.equals(pid)) other++;
    else if (eq(ix.data, DISC.issueStatement)) issue++;
    else if (eq(ix.data, DISC.confirmPayment)) confirm++;
  }
  if (issue) return { label: "Doxxi · issue_statement", count: issue };
  if (confirm) return { label: "Doxxi · confirm_payment", count: confirm };
  return { label: other ? "Transaction" : "Doxxi", count: 1 };
}

/** Apply a serialized transaction to the simulated chain. Returns a fake signature. */
export function applyRawTx(raw: Uint8Array | Buffer | number[]): string {
  const tx = Transaction.from(Buffer.from(raw as Uint8Array));
  const pid = programId();
  const now = Math.floor(Date.now() / 1000);
  for (const ix of tx.instructions) {
    if (!ix.programId.equals(pid)) continue;
    const d = Buffer.from(ix.data);
    if (eq(d, DISC.issueStatement)) {
      let o = 8;
      const statementId = d.readBigUInt64LE(o); o += 8;
      const periodStart = Number(d.readBigInt64LE(o)); o += 8;
      const periodEnd = Number(d.readBigInt64LE(o)); o += 8;
      const currency = d.subarray(o, o + 3).toString(); o += 3;
      const totalMinor = d.readBigUInt64LE(o); o += 8;
      const lineCount = d.readUInt16LE(o); o += 2;
      const confirmedCount = d.readUInt16LE(o); o += 2;
      const docHash = d.subarray(o, o + 32).toString("hex");
      const earner = ix.keys[0].pubkey;
      const account = statementPda(earner, statementId, pid).toBase58();
      if (chain.statements.has(account)) throw new Error("Account already in use");
      chain.statements.set(account, {
        earner: earner.toBase58(),
        issuer: ix.keys[1].pubkey.toBase58(),
        statementId,
        periodStart,
        periodEnd,
        currency,
        totalMinor,
        lineCount,
        confirmedCount,
        docHash,
        createdAt: now,
        revoked: false,
      });
    } else if (eq(d, DISC.confirmPayment)) {
      const sig = bs58.encode(d.subarray(8, 72));
      const earner = bs58.encode(d.subarray(72, 104));
      const mint = bs58.encode(d.subarray(104, 136));
      const amount = d.readBigUInt64LE(136);
      const code = d.readUInt8(144);
      const payer = ix.keys[0].pubkey;
      chain.confirmations.set(sig, {
        address: confirmationPda(payer, sig, pid).toBase58(),
        payer: payer.toBase58(),
        earner,
        signature: sig,
        mint,
        amount,
        category: CATEGORIES.find((c) => c.code === code)?.id ?? "other",
      });
    }
  }
  return rb58(88);
}
