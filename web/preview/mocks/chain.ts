// Simulated Solana for the preview: decodes the real Doxxi instructions the app builds and keeps the resulting
// "accounts" in memory, so the app's own verification logic has something to check against.
import { Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { DISC, decodeIssueStatementData, programId, statementPda } from "@doxxi/sdk";
import type { Category } from "@/lib/types";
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
    other = 0;
  for (const ix of tx.instructions) {
    if (!ix.programId.equals(pid)) other++;
    else if (eq(ix.data, DISC.issueStatement)) issue++;
  }
  if (issue) return { label: "Doxxi · issue_statement", count: issue };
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
      const args = decodeIssueStatementData(d);
      if (!args) throw new Error("issue_statement data does not match the IDL");
      const user = ix.keys[1].pubkey;
      const account = statementPda(user, args.statementId).toBase58();
      if (chain.statements.has(account)) throw new Error("Account already in use");
      chain.statements.set(account, {
        earner: user.toBase58(),
        issuer: ix.keys[0].pubkey.toBase58(),
        statementId: args.statementId,
        periodStart: args.periodStart,
        periodEnd: args.periodEnd,
        currency: args.currency,
        totalMinor: args.totalMinor,
        lineCount: args.lineCount,
        confirmedCount: args.confirmedCount,
        docHash: args.docHash,
        createdAt: now,
        revoked: false,
      });
    }
  }
  return rb58(88);
}
