import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { beforeAll, describe, expect, it } from "vitest";

let payments: typeof import("../server/payments");
let reports: typeof import("../server/reports");
const issuer = Keypair.generate();

beforeAll(async () => {
  process.env.PAYMENT_SECRET = "test-secret";
  process.env.DOXXI_TREASURY = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  process.env.DOXXI_ISSUER_SECRET = bs58.encode(issuer.secretKey);
  payments = await import("../server/payments");
  reports = await import("../server/reports");
});

describe("wallet report payments", () => {
  it("binds the SOL amount into the quote token", () => {
    const t = payments.issueToken(payments.PAID_ROUTES.report, "REF", 1000, BigInt(13_400_000));
    expect(payments.readToken(t, 1001)).toMatchObject({ r: "report.wallet", a: "2000000", l: "13400000", ref: "REF" });
    const [enc, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(enc, "base64url").toString()), l: "1" })).toString("base64url");
    expect(payments.readToken(`${forged}.${sig}`, 1001)).toBeNull();
  });
  it("lets a payment made in time be redeemed after the quote expires", () => {
    const t = payments.issueToken(payments.PAID_ROUTES.report, "REF", 1000);
    expect(payments.readToken(t, 5000)).toBeNull();
    expect(payments.readToken(t, 5000, { allowExpired: true })).toMatchObject({ r: "report.wallet" });
  });
});

describe("wallet report signatures", () => {
  const hash = "a".repeat(64);
  it("verifies the issuer's Ed25519 signature over the document hash", () => {
    const sig = reports.issuerSign(hash);
    expect(reports.issuerSignatureValid(hash, sig, issuer.publicKey.toBase58())).toBe(true);
  });
  it("rejects a changed hash or another key", () => {
    const sig = reports.issuerSign(hash);
    expect(reports.issuerSignatureValid("b".repeat(64), sig, issuer.publicKey.toBase58())).toBe(false);
    expect(reports.issuerSignatureValid(hash, sig, Keypair.generate().publicKey.toBase58())).toBe(false);
  });
});
