import "server-only";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { recoverMessageAddress } from "viem";
import { CHAINS, isEvm, ownershipMessage } from "@/lib/chains";
import { applySelections, type Selection } from "@/lib/classify";
import { decodeStatement, issueStatementIx, statementPda, type StatementAccount } from "@/lib/program";
import { buildDocument, hashDocument, hexToBytes } from "@/lib/statement";
import type { StatementDocument, StatementSubject, StoredStatement } from "@/lib/types";
import { env, issuerKeypair, programPk } from "./config";
import { loadReport, verifyReport } from "./reports";
import { scanIncome, ScanError, type ScanParams } from "./scan";
import { store } from "./store";

const key = (account: string) => `stmt:${account}`;

function randomU64(): bigint {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return new DataView(b.buffer).getBigUint64(0, true);
}

export interface CreateResult {
  account: string;
  hash: string;
  status: StoredStatement["status"];
  transaction: string | null; // base64, partially signed by the issuer; the earner signs and sends
  document: StatementDocument;
}

export interface Signer {
  /** EVM income wallets: the Solana wallet that signs the statement. Ignored for Solana (the income wallet signs). */
  earner?: string;
  /** EVM income wallets: personal_sign by the income wallet over ownershipMessage(address, earner). */
  ownershipSignature?: string;
}

/** Does `signature` prove the EVM wallet `address` signed `message`? */
async function evmSigned(address: string, message: string, signature: string): Promise<boolean> {
  try {
    const signer = await recoverMessageAddress({ message, signature: signature as `0x${string}` });
    return signer.toLowerCase() === address.toLowerCase();
  } catch {
    return false;
  }
}

export async function createStatement(p: ScanParams, selections: Record<string, Selection>, signer: Signer = {}): Promise<CreateResult> {
  const chain = p.chain ?? "solana";
  let subject: StatementSubject | undefined;
  let earnerAddress = p.address;
  if (isEvm(chain)) {
    // Check ownership before the (slow) scan.
    if (!signer.earner) throw new ScanError(400, "Connect a Solana wallet: it signs the statement for your EVM wallet.");
    if (!signer.ownershipSignature) throw new ScanError(400, `Sign the ownership message with your ${CHAINS[chain].name} wallet first.`);
    const message = ownershipMessage(p.address, signer.earner);
    if (!(await evmSigned(p.address, message, signer.ownershipSignature)))
      throw new ScanError(403, `The ownership signature was not made by ${p.address}. Sign with that wallet.`);
    subject = { chain, address: p.address, ownershipMessage: message, ownershipSignature: signer.ownershipSignature };
    earnerAddress = signer.earner;
  }

  const scan = await scanIncome(p);
  const lines = applySelections(scan.lines, selections).filter((l) => l.included);
  if (lines.length === 0) throw new ScanError(400, "No income lines selected");
  if (lines.length > 2000) throw new ScanError(400, "Too many lines for one statement (max 2,000)");

  const earner = new PublicKey(earnerAddress);
  const issuer = issuerKeypair();
  const statementId = randomU64();
  const account = statementPda(earner, statementId, programPk()).toBase58();
  const doc = buildDocument({
    statementId,
    account,
    programId: env.programId,
    cluster: env.cluster,
    earner: earnerAddress,
    subject,
    issuer: issuer?.publicKey.toBase58() ?? "unconfigured",
    dataSource: scan.dataSource,
    from: p.from,
    to: p.to,
    currency: p.currency,
    lines,
    generatedAt: Math.floor(Date.now() / 1000),
  });
  const hash = await hashDocument(doc);

  let transaction: string | null = null;
  let status: StoredStatement["status"] = "demo";
  if (issuer) {
    const conn = new Connection(env.rpcUrl, "confirmed");
    const ix = issueStatementIx(
      earner,
      issuer.publicKey,
      {
        statementId,
        periodStart: BigInt(p.from),
        periodEnd: BigInt(p.to),
        currency: p.currency,
        totalMinor: BigInt(doc.totals.totalMinor),
        lineCount: doc.totals.lineCount,
        confirmedCount: doc.totals.confirmedCount,
        docHash: hexToBytes(hash),
      },
      programPk(),
    );
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: earner, recentBlockhash: blockhash }).add(ix);
    tx.partialSign(issuer);
    transaction = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    status = "draft";
  }

  const stored: StoredStatement = { document: doc, hash, status, txSignature: null, createdAt: Date.now() };
  // Drafts that never get anchored expire after 7 days; anchored/demo statements are kept.
  await store().set(key(account), stored, status === "draft" ? 7 * 86400 : undefined);
  return { account, hash, status, transaction, document: doc };
}

export async function loadStatement(account: string): Promise<StoredStatement | null> {
  return store().get<StoredStatement>(key(account));
}

export async function fetchOnchain(account: string): Promise<StatementAccount | null> {
  const conn = new Connection(env.rpcUrl, "confirmed");
  const info = await conn.getAccountInfo(new PublicKey(account));
  if (!info || !info.owner.equals(programPk())) return null;
  return decodeStatement(info.data);
}

export async function finalizeStatement(account: string, txSignature: string): Promise<StoredStatement> {
  const s = await loadStatement(account);
  if (!s) throw new ScanError(404, "Statement not found");
  if (s.status === "anchored") return s;
  const onchain = await fetchOnchain(account);
  if (!onchain) throw new ScanError(409, "Statement account not found onchain yet — try again in a few seconds");
  if (onchain.docHash !== s.hash) throw new ScanError(409, "Onchain hash does not match this statement");
  const next: StoredStatement = { ...s, status: "anchored", txSignature };
  await store().set(key(account), next);
  return next;
}

/** "report": a genuine, unaltered third-party wallet report (signed by Doxxi, not by the wallet's owner). */
export type VerdictStatus = "valid" | "tampered" | "revoked" | "unanchored" | "demo" | "report" | "not_found";

export interface Check {
  id: string;
  label: string;
  ok: boolean | null; // null = not applicable
  detail?: string;
}

export interface Verdict {
  status: VerdictStatus;
  account: string;
  checks: Check[];
  document: StatementDocument | null;
  storedHash: string | null;
  computedHash: string | null;
  onchain: (Omit<StatementAccount, "statementId" | "totalMinor"> & { statementId: string; totalMinor: string }) | null;
  txSignature: string | null;
  /** Third-party reports only. */
  report?: {
    issuerSignature: string;
    payment: { signature: string; asset: "USDC" | "SOL"; payer: string } | null;
    createdAt: number;
  };
}

const serializeOnchain = (o: StatementAccount | null): Verdict["onchain"] =>
  o ? { ...o, statementId: o.statementId.toString(), totalMinor: o.totalMinor.toString() } : null;

/**
 * Verify a statement. If `document` is supplied (uploaded by a verifier) it is checked instead of our stored copy —
 * so verification does not depend on trusting Doxxi's database, only the chain.
 */
export async function verifyStatement(account: string, document?: StatementDocument): Promise<Verdict> {
  const report = await loadReport(account);
  if (report) return verifyReport(account, report, document);
  const stored = await loadStatement(account);
  const doc = document ?? stored?.document ?? null;
  const computedHash = doc ? await hashDocument(doc) : null;
  let onchain: StatementAccount | null = null;
  try {
    onchain = await fetchOnchain(account);
  } catch {
    onchain = null;
  }

  const base = {
    account,
    document: doc,
    storedHash: stored?.hash ?? null,
    computedHash,
    onchain: serializeOnchain(onchain),
    txSignature: stored?.txSignature ?? null,
  };

  if (!doc && !onchain) return { ...base, status: "not_found", checks: [] };

  if (!onchain) {
    const isDemo = stored?.status === "demo" || doc?.dataSource === "demo";
    return {
      ...base,
      status: isDemo ? "demo" : "unanchored",
      checks: [
        { id: "anchored", label: "Anchored onchain", ok: false, detail: isDemo ? "Demo statement — not anchored on Solana" : "No statement account found onchain" },
        { id: "hash", label: "Document integrity", ok: stored ? computedHash === stored.hash : null },
      ],
    };
  }

  const issuer = issuerKeypair()?.publicKey.toBase58();
  const checks: Check[] = [
    { id: "anchored", label: "Anchored onchain", ok: true, detail: `Account owned by Doxxi program ${env.programId}` },
    {
      id: "hash",
      label: "Document matches onchain hash",
      ok: computedHash === onchain.docHash,
      detail: computedHash === onchain.docHash ? onchain.docHash : `onchain ${onchain.docHash.slice(0, 16)}… vs document ${computedHash?.slice(0, 16)}…`,
    },
    { id: "earner", label: "Earner signed the statement", ok: !!doc && doc.earner === onchain.earner, detail: onchain.earner },
    {
      id: "issuer",
      label: "Valuation co-signed by the Doxxi issuer",
      ok: issuer ? onchain.issuer === issuer : doc?.issuer === onchain.issuer,
      detail: onchain.issuer,
    },
    {
      id: "totals",
      label: "Totals match onchain record",
      ok: !!doc && doc.totals.totalMinor === onchain.totalMinor.toString() && doc.currency === onchain.currency && doc.totals.lineCount === onchain.lineCount,
    },
    { id: "revoked", label: "Not revoked by the earner", ok: !onchain.revoked },
  ];
  if (doc?.subject) {
    const s = doc.subject;
    const messageOk = s.ownershipMessage === ownershipMessage(s.address, doc.earner);
    const sigOk = messageOk && (await evmSigned(s.address, s.ownershipMessage, s.ownershipSignature));
    checks.push({
      id: "ownership",
      label: `${CHAINS[s.chain]?.name ?? s.chain} wallet authorised the Solana signer`,
      ok: sigOk,
      detail: sigOk ? `${s.address} signed for ${doc.earner}` : messageOk ? "Signature does not match the income wallet" : "Ownership message does not name this signer",
    });
  }
  if (doc?.dataSource === "demo")
    checks.push({ id: "data", label: "Built from live chain data", ok: false, detail: "Demo data — for demonstration only" });

  const core = checks.filter((c) => ["hash", "earner", "issuer", "totals", "ownership"].includes(c.id));
  const status: VerdictStatus = onchain.revoked ? "revoked" : core.every((c) => c.ok) ? "valid" : "tampered";
  return { ...base, status, checks };
}
