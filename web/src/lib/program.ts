// Hand-written codec for the Doxxi Anchor program (programs/doxxi). No IDL needed at runtime.
// Discriminators are copied from `cargo test -- --nocapture` (programs/doxxi/src/lib.rs, tests::print_discriminators)
// and re-checked in src/lib/__tests__/program.test.ts.

import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";
import bs58 from "bs58";
import { PROGRAM_ID } from "./constants";

export const DISC = {
  issueStatement: Uint8Array.from([128, 225, 109, 54, 75, 42, 138, 204]),
  confirmPayment: Uint8Array.from([221, 23, 112, 126, 29, 23, 159, 223]),
  revokeStatement: Uint8Array.from([227, 246, 98, 107, 119, 102, 24, 143]),
  Statement: Uint8Array.from([202, 2, 247, 46, 97, 244, 139, 209]),
  PaymentConfirmation: Uint8Array.from([60, 235, 113, 211, 87, 8, 242, 199]),
};

export const STATEMENT_SPACE = 153;
export const CONFIRMATION_SPACE = 186;

const enc = new TextEncoder();
export const programId = (id = PROGRAM_ID) => new PublicKey(id);

export function configPda(pid = programId()): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("config")], pid)[0];
}

export function u64le(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
}

export function statementPda(earner: PublicKey, statementId: bigint, pid = programId()): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("statement"), earner.toBytes(), u64le(statementId)], pid)[0];
}

export function confirmationPda(payer: PublicKey, signature: string, pid = programId()): PublicKey {
  const sig = bs58.decode(signature);
  if (sig.length !== 64) throw new Error("invalid transaction signature");
  return PublicKey.findProgramAddressSync([enc.encode("confirmation"), payer.toBytes(), sig.slice(0, 32)], pid)[0];
}

class Writer {
  private parts: Uint8Array[] = [];
  bytes(b: Uint8Array) {
    this.parts.push(b);
    return this;
  }
  u8(n: number) {
    return this.bytes(Uint8Array.of(n));
  }
  u16(n: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, n, true);
    return this.bytes(b);
  }
  u64(n: bigint) {
    return this.bytes(u64le(n));
  }
  i64(n: bigint) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, n, true);
    return this.bytes(b);
  }
  out(): Buffer {
    return Buffer.concat(this.parts.map((p) => Buffer.from(p)));
  }
}

class Reader {
  private o = 0;
  private dv: DataView;
  constructor(private b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  bytes(n: number) {
    const s = this.b.slice(this.o, this.o + n);
    this.o += n;
    return s;
  }
  pk() {
    return new PublicKey(this.bytes(32));
  }
  u8() {
    return this.dv.getUint8(this.o++);
  }
  u16() {
    const v = this.dv.getUint16(this.o, true);
    this.o += 2;
    return v;
  }
  u64() {
    const v = this.dv.getBigUint64(this.o, true);
    this.o += 8;
    return v;
  }
  i64() {
    const v = this.dv.getBigInt64(this.o, true);
    this.o += 8;
    return v;
  }
}

export interface IssueArgs {
  statementId: bigint;
  periodStart: bigint;
  periodEnd: bigint;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: Uint8Array; // 32 bytes
}

export function issueStatementIx(earner: PublicKey, issuer: PublicKey, a: IssueArgs, pid = programId()) {
  if (a.docHash.length !== 32) throw new Error("docHash must be 32 bytes");
  if (!/^[A-Z]{3}$/.test(a.currency)) throw new Error("currency must be a 3-letter ISO code");
  const data = new Writer()
    .bytes(DISC.issueStatement)
    .u64(a.statementId)
    .i64(a.periodStart)
    .i64(a.periodEnd)
    .bytes(enc.encode(a.currency))
    .u64(a.totalMinor)
    .u16(a.lineCount)
    .u16(a.confirmedCount)
    .bytes(a.docHash)
    .out();
  return new TransactionInstruction({
    programId: pid,
    keys: [
      { pubkey: earner, isSigner: true, isWritable: true },
      { pubkey: issuer, isSigner: true, isWritable: false },
      { pubkey: configPda(pid), isSigner: false, isWritable: false },
      { pubkey: statementPda(earner, a.statementId, pid), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function revokeStatementIx(earner: PublicKey, statementId: bigint, pid = programId()) {
  return new TransactionInstruction({
    programId: pid,
    keys: [
      { pubkey: earner, isSigner: true, isWritable: false },
      { pubkey: statementPda(earner, statementId, pid), isSigner: false, isWritable: true },
    ],
    data: Buffer.from(DISC.revokeStatement),
  });
}

export interface ConfirmArgs {
  signature: string;
  earner: PublicKey;
  mint: PublicKey;
  amount: bigint;
  category: number;
}

export function confirmPaymentIx(payer: PublicKey, a: ConfirmArgs, pid = programId()) {
  const sig = bs58.decode(a.signature);
  if (sig.length !== 64) throw new Error("invalid transaction signature");
  const data = new Writer()
    .bytes(DISC.confirmPayment)
    .bytes(sig)
    .bytes(a.earner.toBytes())
    .bytes(a.mint.toBytes())
    .u64(a.amount)
    .u8(a.category)
    .out();
  return new TransactionInstruction({
    programId: pid,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: confirmationPda(payer, a.signature, pid), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

function hasDisc(data: Uint8Array, disc: Uint8Array) {
  return data.length >= 8 && disc.every((b, i) => data[i] === b);
}

export interface StatementAccount {
  earner: string;
  issuer: string;
  statementId: bigint;
  periodStart: number;
  periodEnd: number;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: string; // hex
  createdAt: number;
  revoked: boolean;
}

export function decodeStatement(data: Uint8Array): StatementAccount | null {
  if (data.length < STATEMENT_SPACE || !hasDisc(data, DISC.Statement)) return null;
  const r = new Reader(data.slice(8));
  return {
    earner: r.pk().toBase58(),
    issuer: r.pk().toBase58(),
    statementId: r.u64(),
    periodStart: Number(r.i64()),
    periodEnd: Number(r.i64()),
    currency: new TextDecoder().decode(r.bytes(3)),
    totalMinor: r.u64(),
    lineCount: r.u16(),
    confirmedCount: r.u16(),
    docHash: Buffer.from(r.bytes(32)).toString("hex"),
    createdAt: Number(r.i64()),
    revoked: r.u8() === 1,
  };
}

export interface ConfirmationAccount {
  payer: string;
  earner: string;
  signature: string;
  mint: string;
  amount: bigint;
  category: number;
  confirmedAt: number;
}

export function decodeConfirmation(data: Uint8Array): ConfirmationAccount | null {
  if (data.length < CONFIRMATION_SPACE || !hasDisc(data, DISC.PaymentConfirmation)) return null;
  const r = new Reader(data.slice(8));
  return {
    payer: r.pk().toBase58(),
    earner: r.pk().toBase58(),
    signature: bs58.encode(r.bytes(64)),
    mint: r.pk().toBase58(),
    amount: r.u64(),
    category: r.u8(),
    confirmedAt: Number(r.i64()),
  };
}

/** Encoders for tests (mirror Anchor's Borsh layout). */
export function encodeStatementAccountForTest(s: StatementAccount, bump = 255): Uint8Array {
  return new Writer()
    .bytes(DISC.Statement)
    .bytes(new PublicKey(s.earner).toBytes())
    .bytes(new PublicKey(s.issuer).toBytes())
    .u64(s.statementId)
    .i64(BigInt(s.periodStart))
    .i64(BigInt(s.periodEnd))
    .bytes(enc.encode(s.currency))
    .u64(s.totalMinor)
    .u16(s.lineCount)
    .u16(s.confirmedCount)
    .bytes(Buffer.from(s.docHash, "hex"))
    .i64(BigInt(s.createdAt))
    .u8(s.revoked ? 1 : 0)
    .u8(bump)
    .out();
}
