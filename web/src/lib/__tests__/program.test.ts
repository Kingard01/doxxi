import { createHash } from "crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import {
  confirmPaymentIx,
  confirmationPda,
  decodeConfirmation,
  decodeStatement,
  DISC,
  encodeStatementAccountForTest,
  issueStatementIx,
  statementPda,
} from "../program";

const anchorDisc = (pre: string, name: string) => Array.from(createHash("sha256").update(`${pre}:${name}`).digest().subarray(0, 8));

describe("anchor codec", () => {
  it("discriminators match Anchor's sha256 scheme (and the Rust test output)", () => {
    expect(Array.from(DISC.issueStatement)).toEqual(anchorDisc("global", "issue_statement"));
    expect(Array.from(DISC.confirmPayment)).toEqual(anchorDisc("global", "confirm_payment"));
    expect(Array.from(DISC.revokeStatement)).toEqual(anchorDisc("global", "revoke_statement"));
    expect(Array.from(DISC.Statement)).toEqual(anchorDisc("account", "Statement"));
    expect(Array.from(DISC.PaymentConfirmation)).toEqual(anchorDisc("account", "PaymentConfirmation"));
  });

  it("encodes issue_statement with the Borsh layout and correct accounts", () => {
    const earner = Keypair.generate().publicKey;
    const issuer = Keypair.generate().publicKey;
    const ix = issueStatementIx(earner, issuer, {
      statementId: BigInt(42),
      periodStart: BigInt(1_700_000_000),
      periodEnd: BigInt(1_710_000_000),
      currency: "NGN",
      totalMinor: BigInt(123456789),
      lineCount: 7,
      confirmedCount: 3,
      docHash: new Uint8Array(32).fill(9),
    });
    expect(ix.data.length).toBe(8 + 8 + 8 + 8 + 3 + 8 + 2 + 2 + 32);
    expect(ix.data.readBigUInt64LE(8)).toBe(BigInt(42));
    expect(ix.data.subarray(32, 35).toString()).toBe("NGN");
    expect(ix.keys[0].pubkey.equals(earner) && ix.keys[0].isSigner && ix.keys[0].isWritable).toBe(true);
    expect(ix.keys[1].pubkey.equals(issuer) && ix.keys[1].isSigner).toBe(true);
    expect(ix.keys[3].pubkey.equals(statementPda(earner, BigInt(42)))).toBe(true);
  });

  it("round-trips a Statement account", () => {
    const s = {
      earner: Keypair.generate().publicKey.toBase58(),
      issuer: Keypair.generate().publicKey.toBase58(),
      statementId: BigInt("18446744073709551615"),
      periodStart: 1,
      periodEnd: 2,
      currency: "THB",
      totalMinor: BigInt(500),
      lineCount: 2,
      confirmedCount: 1,
      docHash: "ab".repeat(32),
      createdAt: 3,
      revoked: true,
    };
    const data = encodeStatementAccountForTest(s);
    expect(data.length).toBe(153);
    expect(decodeStatement(data)).toEqual(s);
    expect(decodeStatement(data.slice(0, 100))).toBeNull();
  });

  it("confirm_payment PDA is seeded by payer + first half of the signature", () => {
    const payer = Keypair.generate().publicKey;
    const sig = bs58.encode(new Uint8Array(64).map((_, i) => i));
    const ix = confirmPaymentIx(payer, { signature: sig, earner: Keypair.generate().publicKey, mint: PublicKey.default, amount: BigInt(5), category: 1 });
    expect(ix.data.length).toBe(8 + 64 + 32 + 32 + 8 + 1);
    expect(ix.keys[1].pubkey.equals(confirmationPda(payer, sig))).toBe(true);
    const other = Keypair.generate().publicKey;
    expect(confirmationPda(other, sig).equals(confirmationPda(payer, sig))).toBe(false);
    expect(decodeConfirmation(new Uint8Array(10))).toBeNull();
  });
});
