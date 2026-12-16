import "server-only";
import { createPrivateKey, createPublicKey, sign, verify } from "crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { applySelections, type Selection } from "@/lib/classify";
import { buildDocument, hashDocument, hexToBytes } from "@/lib/statement";
import type { StatementDocument, StoredReport } from "@/lib/types";
import { env, issuerKeypair } from "./config";
import type { VerifiedPayment } from "./payments";
import { scanIncome, ScanError, type ScanParams } from "./scan";
import type { Check, Verdict } from "./statements";
import { store } from "./store";

/**
 * Paid third-party wallet reports. Anyone can buy one for any wallet, so unlike a statement the wallet's owner
 * never signs it and nothing is written onchain. Doxxi's issuer key signs the document hash (Ed25519) so a reader
 * can tell the report is Doxxi's and unaltered; the report says plainly that it doesn't prove who owns the wallet.
 */

const key = (id: string) => `report:${id}`;
const payKey = (signature: string) => `pay:report:${signature}`;

// Ed25519 keys in DER form for Node's crypto (raw 32-byte seed / public key behind a fixed ASN.1 prefix).
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function issuerSign(hashHex: string): string {
  const kp = issuerKeypair();
  if (!kp) throw new ScanError(503, "This server has no issuer key, so it can't sign reports.");
  const pk = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(kp.secretKey.slice(0, 32))]), format: "der", type: "pkcs8" });
  return bs58.encode(sign(null, hexToBytes(hashHex), pk));
}

export function issuerSignatureValid(hashHex: string, signature: string, issuer: string): boolean {
  try {
    const pub = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, new PublicKey(issuer).toBuffer()]), format: "der", type: "spki" });
    return verify(null, hexToBytes(hashHex), pub, Buffer.from(bs58.decode(signature)));
  } catch {
    return false;
  }
}

export async function loadReport(id: string): Promise<StoredReport | null> {
  return store().get<StoredReport>(key(id));
}

export interface ReportResult {
  id: string;
  hash: string;
  url: string;
  pdf: string;
  reused: boolean;
}

const result = (id: string, hash: string, reused: boolean): ReportResult => ({
  id,
  hash,
  url: `${env.publicBaseUrl}/verify/${id}`,
  pdf: `${env.publicBaseUrl}/api/v1/statements/${id}/pdf`,
  reused,
});

/**
 * Build, sign and store a report. A payment buys exactly one report: retrying with the same payment returns the
 * report it already bought, and if building fails the payment stays unspent so the buyer can retry.
 */
export async function createReport(
  p: ScanParams,
  selections: Record<string, Selection>,
  paid: { via: "payment"; payment: VerifiedPayment } | { via: "api_key" | "demo" },
): Promise<ReportResult> {
  const kv = store();
  const payment = paid.via === "payment" ? paid.payment : null;
  if (payment) {
    const prev = await kv.get<string>(payKey(payment.signature));
    if (prev && prev !== "pending") {
      const r = await loadReport(prev);
      if (r) return result(prev, r.hash, true);
    }
    // Claim the payment. A concurrent retry with the same payment waits for the first one instead of building twice.
    if (!prev && !(await kv.setNX(payKey(payment.signature), "pending", 300)))
      throw new ScanError(409, "This payment is already being used for a report. Retry in a minute to get it.");
    if (!(await kv.setNX(`pay:ref:${payment.token.ref}`, payment.signature, 30 * 86400))) {
      const owner = await kv.get<string>(`pay:ref:${payment.token.ref}`);
      if (owner !== payment.signature) throw new ScanError(402, "This payment quote was already used by another payment.");
    }
  }

  try {
    const scan = await scanIncome(p);
    const lines = applySelections(scan.lines, selections).filter((l) => l.included);
    if (lines.length === 0) throw new ScanError(400, "No income found for this wallet in that period, so there's nothing to report.");
    if (lines.length > 2000) throw new ScanError(400, "Too many payments for one report (max 2,000). Pick a shorter period.");

    const issuer = issuerKeypair();
    if (!issuer) throw new ScanError(503, "This server has no issuer key, so it can't sign reports.");
    const id = Keypair.generate().publicKey.toBase58();
    const idBytes = new PublicKey(id).toBytes();
    const statementId = new DataView(idBytes.buffer, idBytes.byteOffset, 8).getBigUint64(0, true);
    const doc = buildDocument({
      statementId,
      account: id,
      programId: env.programId,
      cluster: env.cluster,
      earner: p.address,
      issuer: issuer.publicKey.toBase58(),
      dataSource: scan.dataSource,
      from: p.from,
      to: p.to,
      currency: p.currency,
      lines,
      generatedAt: Math.floor(Date.now() / 1000),
      report: { chain: p.chain ?? "solana" },
    });
    const hash = await hashDocument(doc);
    const stored: StoredReport = {
      document: doc,
      hash,
      issuerSignature: issuerSign(hash),
      payment: payment ? { signature: payment.signature, asset: payment.asset, payer: payment.payer } : null,
      via: paid.via,
      createdAt: Date.now(),
    };
    // Paid reports are kept; free demo reports expire after a week.
    await kv.set(key(id), stored, paid.via === "demo" ? 7 * 86400 : undefined);
    if (payment) await kv.set(payKey(payment.signature), id);
    return result(id, hash, false);
  } catch (e) {
    // Leave the payment claimable again (the reference stays bound to this payment, so only it can retry).
    if (payment) await kv.set(payKey(payment.signature), "pending", 60);
    throw e;
  }
}

/** Verify a report: the document must hash to what Doxxi stored, and the issuer's signature must cover that hash. */
export async function verifyReport(id: string, r: StoredReport, uploaded?: StatementDocument): Promise<Verdict> {
  const doc = uploaded ?? r.document;
  const computedHash = await hashDocument(doc);
  const intact = computedHash === r.hash;
  const sigOk = issuerSignatureValid(r.hash, r.issuerSignature, r.document.issuer);
  const current = issuerKeypair()?.publicKey.toBase58();
  const checks: Check[] = [
    {
      id: "hash",
      label: "Document matches Doxxi's record",
      ok: intact,
      detail: intact ? r.hash : `record ${r.hash.slice(0, 16)}… vs document ${computedHash.slice(0, 16)}…`,
    },
    {
      id: "issuer",
      label: "Signed by the Doxxi issuer key",
      ok: sigOk && (!current || current === r.document.issuer),
      detail: r.document.issuer,
    },
    {
      id: "owner",
      label: "Signed by the wallet's owner",
      ok: null,
      detail: "Not applicable: this is a third-party report. It shows what the wallet received, not who controls it.",
    },
  ];
  if (doc.dataSource === "demo") checks.push({ id: "data", label: "Built from live chain data", ok: false, detail: "Demo data — for demonstration only" });
  const ok = checks.filter((c) => c.id === "hash" || c.id === "issuer").every((c) => c.ok);
  return {
    status: ok ? "report" : "tampered",
    account: id,
    checks,
    document: doc,
    storedHash: r.hash,
    computedHash,
    onchain: null,
    txSignature: null,
    report: { issuerSignature: r.issuerSignature, payment: r.payment, createdAt: Math.floor(r.createdAt / 1000) },
  };
}
