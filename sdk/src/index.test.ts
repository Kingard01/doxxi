import { createHash } from "crypto";
import { Keypair } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { describe, expect, it } from "vitest";
import {
  DISC,
  PROGRAM_ID,
  configPda,
  decodeIssueStatementData,
  decodeStatement,
  encodeStatementAccountForTest,
  issueStatementIx,
  statementPda,
  usdcAccount,
} from "./index";

const anchorDisc = (pre: string, name: string) =>
  Array.from(createHash("sha256").update(`${pre}:${name}`).digest().subarray(0, 8));

const admin = Keypair.generate().publicKey;
const user = Keypair.generate().publicKey;
const mint = Keypair.generate().publicKey;
const treasury = Keypair.generate().publicKey;
const docHash = new Uint8Array(32).fill(9);

describe("@doxxi/sdk", () => {
  it("reads the program id from the IDL", () => {
    expect(PROGRAM_ID.toBase58()).toBe("2CKsUNmVfyCFszNAqyZ7vydU2643Voa9EopBUbmi415E");
  });

  it("discriminators match Anchor sha256", () => {
    expect(Array.from(DISC.issueStatement)).toEqual(anchorDisc("global", "issue_statement"));
    expect(Array.from(DISC.revokeStatement)).toEqual(anchorDisc("global", "revoke_statement"));
    expect(Array.from(DISC.statement)).toEqual(anchorDisc("account", "Statement"));
    expect(Array.from(DISC.config)).toEqual(anchorDisc("account", "Config"));
  });

  it("builds issue_statement with the admin, the user, and both USDC accounts", async () => {
    const ix = await issueStatementIx({
      admin,
      user,
      price: BigInt(250_000),
      statementId: BigInt(42),
      periodStart: BigInt(1_700_000_000),
      periodEnd: BigInt(1_710_000_000),
      currency: "NGN",
      totalMinor: BigInt(123456789),
      lineCount: 7,
      confirmedCount: 3,
      docHash,
      mint,
      treasury,
    });
    expect(decodeIssueStatementData(ix.data)).toMatchObject({
      price: BigInt(250_000),
      statementId: BigInt(42),
      currency: "NGN",
      totalMinor: BigInt(123456789),
      lineCount: 7,
      confirmedCount: 3,
      docHash: Buffer.from(docHash).toString("hex"),
    });
    expect(ix.programId.equals(PROGRAM_ID)).toBe(true);
    expect(ix.keys.map((key) => key.pubkey.toBase58())).toEqual([
      admin.toBase58(),
      user.toBase58(),
      configPda().toBase58(),
      statementPda(user, BigInt(42)).toBase58(),
      usdcAccount(user, mint).toBase58(),
      usdcAccount(treasury, mint).toBase58(),
      mint.toBase58(),
      TOKEN_PROGRAM_ID.toBase58(),
      "11111111111111111111111111111111",
    ]);
    expect(ix.keys[0].isSigner && ix.keys[0].isWritable).toBe(true);
    expect(ix.keys[1].isSigner && !ix.keys[1].isWritable).toBe(true);
  });

  it("round-trips a Statement account", async () => {
    const data = await encodeStatementAccountForTest({
      user,
      treasury,
      paymentMint: mint,
      price: BigInt(250_000),
      statementId: BigInt("18446744073709551615"),
      periodStart: BigInt(1),
      periodEnd: BigInt(2),
      currency: "THB",
      totalMinor: BigInt(500),
      lineCount: 2,
      confirmedCount: 1,
      docHash,
      createdAt: BigInt(3),
      paidAt: BigInt(4),
      revoked: true,
      bump: 255,
    });
    expect(decodeStatement(data)).toEqual({
      user: user.toBase58(),
      treasury: treasury.toBase58(),
      paymentMint: mint.toBase58(),
      price: BigInt(250_000),
      statementId: BigInt("18446744073709551615"),
      periodStart: 1,
      periodEnd: 2,
      currency: "THB",
      totalMinor: BigInt(500),
      lineCount: 2,
      confirmedCount: 1,
      docHash: Buffer.from(docHash).toString("hex"),
      createdAt: 3,
      paidAt: 4,
      revoked: true,
    });
    expect(decodeStatement(data.subarray(0, 32))).toBeNull();
  });
});
