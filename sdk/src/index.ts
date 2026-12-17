// Local client for the Doxxi program. Bytes come from target/idl/doxxi.json.
// `anchor build` regenerates that file. This package does not talk to a cluster
// except fetchConfig, which reads the Config account.

import { BN, Program, type Idl } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import idlJson from "../../target/idl/doxxi.json";

const BPF_UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

/** USDC base units (6 decimals) pulled to the treasury by issue_statement. 0.25 USDC. */
export const STATEMENT_PRICE = BigInt(250_000);

const idl = idlJson as Idl;

// The connection is never used. accountsStrict receives every pubkey, so building
// an instruction does not resolve accounts over RPC.
const program = new Program(idl, {
  connection: new Connection("http://127.0.0.1:8899", "confirmed"),
});
const coder = program.coder;

// Anchor camelCases the IDL at runtime. The generic Idl type does not list those method names.
type AccountsBuilder = {
  accountsStrict: (accounts: Record<string, PublicKey>) => {
    instruction: () => Promise<TransactionInstruction>;
  };
};
const methods = program.methods as unknown as {
  initializeConfig: (args: { issuer: PublicKey; treasury: PublicKey; paymentMint: PublicKey }) => AccountsBuilder;
  updateConfig: (args: { issuer: PublicKey; treasury: PublicKey; paymentMint: PublicKey }) => AccountsBuilder;
  issueStatement: (args: {
    price: BN;
    statementId: BN;
    periodStart: BN;
    periodEnd: BN;
    currency: string;
    totalMinor: BN;
    lineCount: number;
    confirmedCount: number;
    docHash: number[];
  }) => AccountsBuilder;
  revokeStatement: () => AccountsBuilder;
};

export const PROGRAM_ID = new PublicKey(idl.address);

export function programId(): PublicKey {
  return PROGRAM_ID;
}

export function configPda(): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID)[0];
}

export function statementPda(user: PublicKey, statementId: bigint): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("statement"), user.toBuffer(), u64le(statementId)],
    PROGRAM_ID,
  )[0];
}

export function programDataAddress(): PublicKey {
  return PublicKey.findProgramAddressSync([PROGRAM_ID.toBuffer()], BPF_UPGRADEABLE_LOADER)[0];
}

/** Classic USDC account. Off-curve owners are allowed so a PDA treasury still resolves. */
export function usdcAccount(owner: PublicKey, mint: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, owner, true, TOKEN_PROGRAM_ID);
}

export interface ConfigAccount {
  admin: PublicKey;
  issuer: PublicKey;
  treasury: PublicKey;
  paymentMint: PublicKey;
}

export interface StatementAccount {
  user: string;
  treasury: string;
  paymentMint: string;
  price: bigint;
  statementId: bigint;
  periodStart: number;
  periodEnd: number;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: string;
  createdAt: number;
  paidAt: number;
  revoked: boolean;
}

export interface IssueStatementInput {
  admin: PublicKey;
  user: PublicKey;
  /** USDC base units. Must be greater than zero. */
  price: bigint;
  statementId: bigint;
  periodStart: bigint;
  periodEnd: bigint;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: Uint8Array;
  mint: PublicKey;
  treasury: PublicKey;
}

export interface ConfigWriteInput {
  admin: PublicKey;
  issuer: PublicKey;
  treasury: PublicKey;
  paymentMint: PublicKey;
}

export const DISC = {
  issueStatement: discriminator("instructions", "issue_statement"),
  revokeStatement: discriminator("instructions", "revoke_statement"),
  initializeConfig: discriminator("instructions", "initialize_config"),
  updateConfig: discriminator("instructions", "update_config"),
  statement: discriminator("accounts", "Statement"),
  config: discriminator("accounts", "Config"),
};

export async function fetchConfig(connection: Connection): Promise<ConfigAccount> {
  const info = await connection.getAccountInfo(configPda());
  if (!info) throw new Error("Doxxi config is not initialized");
  const decoded = decodeConfig(info.data);
  if (!decoded) throw new Error("Doxxi config account has the wrong layout");
  return decoded;
}

export function decodeConfig(data: Uint8Array): ConfigAccount | null {
  const raw = decodeAccount("config", data);
  if (!raw) return null;
  return {
    admin: asPublicKey(raw.admin),
    issuer: asPublicKey(raw.issuer),
    treasury: asPublicKey(raw.treasury),
    paymentMint: asPublicKey(raw.paymentMint),
  };
}

export function decodeStatement(data: Uint8Array): StatementAccount | null {
  const raw = decodeAccount("statement", data);
  if (!raw) return null;
  return {
    user: asPublicKey(raw.user).toBase58(),
    treasury: asPublicKey(raw.treasury).toBase58(),
    paymentMint: asPublicKey(raw.paymentMint).toBase58(),
    price: asBigint(raw.price),
    statementId: asBigint(raw.statementId),
    periodStart: Number(asBigint(raw.periodStart)),
    periodEnd: Number(asBigint(raw.periodEnd)),
    currency: String(raw.currency),
    totalMinor: asBigint(raw.totalMinor),
    lineCount: Number(raw.lineCount),
    confirmedCount: Number(raw.confirmedCount),
    docHash: Buffer.from(raw.docHash as ArrayLike<number>).toString("hex"),
    createdAt: Number(asBigint(raw.createdAt)),
    paidAt: Number(asBigint(raw.paidAt)),
    revoked: Boolean(raw.revoked),
  };
}

export interface DecodedIssueStatement {
  price: bigint;
  statementId: bigint;
  periodStart: number;
  periodEnd: number;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: string;
}

export function decodeIssueStatementData(data: Uint8Array): DecodedIssueStatement | null {
  // The published InstructionCoder type only lists encode. The Borsh coder decodes too.
  const decoded = (coder.instruction as unknown as { decode: (ix: Buffer) => { name: string; data: unknown } | null }).decode(
    Buffer.from(data),
  );
  if (!decoded || decoded.name !== "issueStatement") return null;
  const args = (decoded.data as { args: Record<string, unknown> }).args;
  return {
    price: asBigint(args.price),
    statementId: asBigint(args.statementId),
    periodStart: Number(asBigint(args.periodStart)),
    periodEnd: Number(asBigint(args.periodEnd)),
    currency: String(args.currency),
    totalMinor: asBigint(args.totalMinor),
    lineCount: Number(args.lineCount),
    confirmedCount: Number(args.confirmedCount),
    docHash: Buffer.from(args.docHash as ArrayLike<number>).toString("hex"),
  };
}

export async function initializeConfigIx(input: ConfigWriteInput): Promise<TransactionInstruction> {
  return methods
    .initializeConfig({
      issuer: input.issuer,
      treasury: input.treasury,
      paymentMint: input.paymentMint,
    })
    .accountsStrict({
      admin: input.admin,
      config: configPda(),
      mint: input.paymentMint,
      program: PROGRAM_ID,
      programData: programDataAddress(),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function updateConfigIx(input: ConfigWriteInput): Promise<TransactionInstruction> {
  return methods
    .updateConfig({
      issuer: input.issuer,
      treasury: input.treasury,
      paymentMint: input.paymentMint,
    })
    .accountsStrict({
      admin: input.admin,
      config: configPda(),
      mint: input.paymentMint,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export async function issueStatementIx(input: IssueStatementInput): Promise<TransactionInstruction> {
  if (input.price <= BigInt(0)) throw new Error("price must be positive");
  if (input.docHash.length !== 32) throw new Error("docHash must be 32 bytes");
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error("currency must be a 3-letter ISO code");
  return methods
    .issueStatement({
      price: new BN(input.price.toString()),
      statementId: new BN(input.statementId.toString()),
      periodStart: new BN(input.periodStart.toString()),
      periodEnd: new BN(input.periodEnd.toString()),
      currency: input.currency,
      totalMinor: new BN(input.totalMinor.toString()),
      lineCount: input.lineCount,
      confirmedCount: input.confirmedCount,
      docHash: Array.from(input.docHash),
    })
    .accountsStrict({
      admin: input.admin,
      user: input.user,
      config: configPda(),
      statement: statementPda(input.user, input.statementId),
      userTokenAccount: usdcAccount(input.user, input.mint),
      treasuryTokenAccount: usdcAccount(input.treasury, input.mint),
      mint: input.mint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function revokeStatementIx(user: PublicKey, statementId: bigint): Promise<TransactionInstruction> {
  return methods
    .revokeStatement()
    .accountsStrict({
      user,
      statement: statementPda(user, statementId),
    })
    .instruction();
}

/** Builds a Statement account, discriminator included, for tests. */
export function encodeStatementAccountForTest(account: {
  user: PublicKey;
  treasury: PublicKey;
  paymentMint: PublicKey;
  price: bigint;
  statementId: bigint;
  periodStart: bigint;
  periodEnd: bigint;
  currency: string;
  totalMinor: bigint;
  lineCount: number;
  confirmedCount: number;
  docHash: Uint8Array;
  createdAt: bigint;
  paidAt: bigint;
  revoked: boolean;
  bump: number;
}) {
  return coder.accounts.encode("statement", {
    user: account.user,
    treasury: account.treasury,
    paymentMint: account.paymentMint,
    price: new BN(account.price.toString()),
    statementId: new BN(account.statementId.toString()),
    periodStart: new BN(account.periodStart.toString()),
    periodEnd: new BN(account.periodEnd.toString()),
    totalMinor: new BN(account.totalMinor.toString()),
    lineCount: account.lineCount,
    confirmedCount: account.confirmedCount,
    docHash: Array.from(account.docHash),
    createdAt: new BN(account.createdAt.toString()),
    paidAt: new BN(account.paidAt.toString()),
    revoked: account.revoked,
    bump: account.bump,
    reserved: new Array(64).fill(0),
    currency: account.currency,
  });
}

function discriminator(section: "instructions" | "accounts", name: string): Uint8Array {
  const rows = (
    idlJson as {
      instructions: { name: string; discriminator: number[] }[];
      accounts: { name: string; discriminator: number[] }[];
    }
  )[section];
  const row = rows.find((item) => item.name === name);
  if (!row) throw new Error(`IDL is missing ${section} ${name}`);
  return Uint8Array.from(row.discriminator);
}

function decodeAccount(name: string, data: Uint8Array): Record<string, unknown> | null {
  try {
    return coder.accounts.decode(name, Buffer.from(data)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function asPublicKey(value: unknown): PublicKey {
  if (value instanceof PublicKey) return value;
  return new PublicKey(value as Uint8Array);
}

function asBigint(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  return BigInt((value as { toString(): string }).toString());
}

function u64le(n: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
}
