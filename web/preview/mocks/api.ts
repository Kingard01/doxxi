// In-browser stand-in for Doxxi's server API. Uses the same engine modules as the server
// (classification, statement building, hashing, codec) over the demo dataset.
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { applySelections, classify, monthsInPeriod, summarize, type ConfirmationHit, type Selection } from "@/lib/classify";
import { STATEMENT_PRICE, issueStatementIx, programId, statementPda } from "@doxxi/sdk";
import { confidenceScore, scoreLabel } from "@/lib/score";
import { buildDocument, hashDocument, hexToBytes } from "@/lib/statement";
import type { IncomeLine, PriceQuote, RawTransfer, StatementDocument, Trust } from "@/lib/types";
import { rb58, rand32 } from "./bus";
import { chain } from "./chain";
import DATA from "../data.json";

const DELTA = Math.floor(Date.now() / 1000) - DATA.generatedTo; // shift the fixture so it ends today
const BOUNTY_B = DATA.payers.bountyB.address;
const issuer = Keypair.generate();
const drafts = new Map<string, { document: StatementDocument; hash: string; status: string; txSignature: string | null }>();

type Prices = Record<string, { usd: number; grade: string; source: string; liq: number | null; symbol: string; name: string }>;
const PRICES = DATA.prices as Prices;
const FX = DATA.fx as Record<string, number>;

function flows(address: string, payerOverride?: string) {
  const map = (t: RawTransfer): RawTransfer => ({
    ...t,
    timestamp: t.timestamp + DELTA,
    to: t.to === DATA.address ? address : t.to,
    from: t.from === DATA.address ? address : payerOverride && t.from === BOUNTY_B ? payerOverride : t.from,
  });
  return { incoming: (DATA.incoming as RawTransfer[]).map(map), outgoing: (DATA.outgoing as RawTransfer[]).map(map) };
}

const quoteFor =
  (currency: string) =>
  (mint: string, ts: number): PriceQuote | null => {
    const p = PRICES[`${mint}:${ts - DELTA}`];
    if (!p) return null;
    const fx = FX[currency] ?? 1;
    return { unitPrice: p.usd * fx, unitPriceUsd: p.usd, grade: p.grade as PriceQuote["grade"], source: p.source, liquidityUsd: p.liq, symbol: p.symbol, name: p.name, image: null };
  };

interface ScanParams {
  address: string;
  from: number;
  to: number;
  currency: string;
  ownWallets?: string[];
  payerOverride?: string;
}

function scan(p: ScanParams) {
  const f = flows(p.address, p.payerOverride);
  const inR = (t: RawTransfer) => t.timestamp >= p.from && t.timestamp <= p.to;
  const confirmations = new Map<string, ConfirmationHit>(Object.entries(DATA.confirmations as Record<string, ConfirmationHit>));
  for (const c of chain.confirmations.values()) if (c.earner === p.address) confirmations.set(c.signature, { address: c.address, payer: c.payer, category: c.category });
  const lines = classify({
    address: p.address,
    incoming: f.incoming.filter(inR),
    outgoing: f.outgoing.filter(inR),
    ownWallets: new Set([...(DATA.ownWallets as string[]), ...(p.ownWallets ?? [])]),
    quote: quoteFor(p.currency),
    confirmations,
    knownPayers: new Map(Object.entries(DATA.knownPayers as Record<string, string>)),
  });
  return { address: p.address, from: p.from, to: p.to, currency: p.currency, dataSource: "demo" as const, lines, summary: summarize(lines, p.currency, p.from, p.to), warnings: [] as string[] };
}

async function createStatement(b: ScanParams & { selections?: Record<string, Selection> }) {
  const s = scan(b);
  const lines = applySelections(s.lines, b.selections ?? {}).filter((l) => l.included);
  if (!lines.length) return json({ error: "No income lines selected" }, 400);
  const earner = new PublicKey(b.address);
  const idBytes = crypto.getRandomValues(new Uint8Array(8));
  const statementId = new DataView(idBytes.buffer).getBigUint64(0, true);
  const account = statementPda(earner, statementId).toBase58();
  const doc = buildDocument({
    statementId,
    account,
    programId: programId().toBase58(),
    cluster: "devnet",
    earner: b.address,
    issuer: issuer.publicKey.toBase58(),
    dataSource: "demo",
    from: b.from,
    to: b.to,
    currency: b.currency,
    lines,
    generatedAt: Math.floor(Date.now() / 1000),
  });
  const hash = await hashDocument(doc);
  const mint = Keypair.generate().publicKey;
  const treasury = Keypair.generate().publicKey;
  const tx = new Transaction({ feePayer: earner, recentBlockhash: rand32() }).add(
    await issueStatementIx({
      admin: issuer.publicKey,
      user: earner,
      price: STATEMENT_PRICE,
      statementId,
      periodStart: BigInt(b.from),
      periodEnd: BigInt(b.to),
      currency: b.currency,
      totalMinor: BigInt(doc.totals.totalMinor),
      lineCount: doc.totals.lineCount,
      confirmedCount: doc.totals.confirmedCount,
      docHash: hexToBytes(hash),
      mint,
      treasury,
    }),
  );
  tx.partialSign(issuer);
  drafts.set(account, { document: doc, hash, status: "draft", txSignature: null });
  return json({ account, hash, status: "draft", transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), document: doc });
}

async function verdict(account: string, document?: StatementDocument) {
  const stored = drafts.get(account);
  const doc = document ?? stored?.document ?? null;
  const computedHash = doc ? await hashDocument(doc) : null;
  const on = chain.statements.get(account) ?? null;
  const onchain = on ? { ...on, statementId: on.statementId.toString(), totalMinor: on.totalMinor.toString() } : null;
  const base = { account, document: doc, storedHash: stored?.hash ?? null, computedHash, onchain, txSignature: stored?.txSignature ?? null };
  if (!doc && !on) return { ...base, status: "not_found", checks: [] };
  if (!on) return { ...base, status: "unanchored", checks: [{ id: "anchored", label: "Anchored onchain", ok: false, detail: "No statement account found onchain" }] };
  const checks = [
    { id: "anchored", label: "Anchored onchain", ok: true, detail: `Account owned by Doxxi program ${programId().toBase58()}` },
    { id: "hash", label: "Document matches onchain hash", ok: computedHash === on.docHash, detail: computedHash === on.docHash ? on.docHash : `onchain ${on.docHash.slice(0, 16)}… vs document ${computedHash?.slice(0, 16)}…` },
    { id: "earner", label: "Earner signed the statement", ok: !!doc && doc.earner === on.earner, detail: on.earner },
    { id: "issuer", label: "Valuation co-signed by the Doxxi issuer", ok: on.issuer === issuer.publicKey.toBase58(), detail: on.issuer },
    { id: "totals", label: "Totals match onchain record", ok: !!doc && doc.totals.totalMinor === on.totalMinor.toString() && doc.currency === on.currency && doc.totals.lineCount === on.lineCount },
    { id: "revoked", label: "Not revoked by the earner", ok: !on.revoked },
    { id: "data", label: "Built from live chain data", ok: false, detail: "Demo data — for demonstration only" },
  ];
  const core = checks.filter((c) => ["hash", "earner", "issuer", "totals"].includes(c.id));
  return { ...base, status: on.revoked ? "revoked" : core.every((c) => c.ok) ? "valid" : "tampered", checks };
}

const pct = (p: number, t: number) => (t > 0 ? Math.round((p / t) * 1000) / 10 : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

function incomeReport(b: ScanParams & { detail?: boolean }) {
  const s = scan(b);
  const sum = s.summary;
  const score = confidenceScore(sum);
  return {
    wallet: b.address,
    period: { from: b.from, to: b.to },
    currency: b.currency,
    dataSource: "demo",
    income: { total: r2(sum.total), monthlyAverage: r2(sum.monthlyAverage), months: sum.months.map((m) => ({ month: m.month, total: r2(m.total), payments: m.count })), payments: sum.lineCount, distinctPayers: sum.payerCount },
    trust: { payerConfirmedPct: pct(sum.byTrust.payer_confirmed, sum.total), knownPayerPct: pct(sum.byTrust.known_payer, sum.total), selfDeclaredPct: pct(sum.byTrust.self_declared, sum.total) },
    priceQuality: Object.fromEntries(Object.entries(sum.gradeMix).map(([g, v]) => [g, pct(v, sum.total)])),
    confidence: { score, label: scoreLabel(score) },
    excluded: sum.excludedCount,
    warnings: [],
    lines: b.detail ? s.lines.filter((l) => l.included).map((l: IncomeLine) => ({ signature: l.signature, timestamp: l.timestamp, payer: l.payer, payerLabel: l.payerLabel, symbol: l.symbol, mint: l.mint, amount: l.amount, value: r2(l.value), grade: l.grade, trust: l.trust })) : undefined,
  };
}

function thresholdCheck(b: { wallet: string; currency?: string; monthlyMin: number; months?: number; minTrust?: string }) {
  const months = Math.min(12, Math.max(1, b.months ?? 3));
  const now = new Date();
  const to = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000) - 1;
  const from = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1) / 1000);
  const currency = (b.currency ?? "USD").toUpperCase();
  const s = scan({ address: b.wallet, from, to, currency });
  const minTrust = b.minTrust ?? "any";
  const allowed: Trust[] = minTrust === "payer_confirmed" ? ["payer_confirmed"] : minTrust === "known_payer" ? ["payer_confirmed", "known_payer"] : ["payer_confirmed", "known_payer", "self_declared"];
  const totals = new Map(monthsInPeriod(from, to).map((m) => [m, 0]));
  for (const l of s.lines) {
    if (!l.included || !allowed.includes(l.trust)) continue;
    const k = new Date(l.timestamp * 1000).toISOString().slice(0, 7);
    if (totals.has(k)) totals.set(k, (totals.get(k) ?? 0) + l.value);
  }
  const ms = [...totals.entries()].map(([month, v]) => ({ month, meets: v >= b.monthlyMin }));
  const score = confidenceScore(s.summary);
  return { wallet: b.wallet, pass: ms.length > 0 && ms.every((m) => m.meets), monthsMeeting: ms.filter((m) => m.meets).length, monthsEvaluated: ms.length, monthlyMin: b.monthlyMin, currency, minTrust, months: ms, confidence: { score, label: scoreLabel(score) }, dataSource: "demo" };
}

function paymentRequired(path: string, price: number) {
  return json(
    {
      x402Version: 1,
      error: "Payment required",
      accepts: [
        {
          scheme: "solana-pay-reference",
          network: "solana-devnet",
          asset: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
          assetSymbol: "USDC",
          decimals: 6,
          maxAmountRequired: String(Math.round(price * 1e6)),
          payTo: "<treasury>",
          resource: path,
          maxTimeoutSeconds: 600,
          extra: { reference: Keypair.generate().publicKey.toBase58(), token: `${rb58(40)}.${rb58(43)}`, header: "X-PAYMENT" },
        },
      ],
    },
    402,
  );
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2), { status, headers: { "content-type": "application/json" } });
}

async function handle(path: string, method: string, body: Record<string, unknown> | null, headers: Headers): Promise<Response> {
  const b = (body ?? {}) as Record<string, never>;
  if (path === "/api/v1/scan" && method === "POST") return json(scan(b));
  if (path === "/api/v1/statements" && method === "POST") return createStatement(b);
  if (path === "/api/v1/statements/verify-document" && method === "POST") {
    const doc = (body as { document: StatementDocument }).document;
    return json(await verdict(doc.account, doc));
  }
  let m = path.match(/^\/api\/v1\/statements\/([^/]+)\/finalize$/);
  if (m && method === "POST") {
    const d = drafts.get(m[1]);
    const on = chain.statements.get(m[1]);
    if (!d) return json({ error: "Statement not found" }, 404);
    if (!on) return json({ error: "Statement account not found onchain yet — try again in a few seconds" }, 409);
    if (on.docHash !== d.hash) return json({ error: "Onchain hash does not match this statement" }, 409);
    d.status = "anchored";
    d.txSignature = (body as { txSignature: string }).txSignature;
    return json({ account: m[1], status: d.status, txSignature: d.txSignature });
  }
  m = path.match(/^\/api\/v1\/statements\/([^/]+)$/);
  if (m && method === "GET") return json(await verdict(m[1]));
  if (path === "/api/v1/payments" && method === "POST") {
    const p = body as { payer: string; earner: string; from: number; to: number };
    const s = scan({ address: p.earner, from: p.from, to: p.to, currency: "USD", payerOverride: p.payer });
    return json({ dataSource: "demo", lines: s.lines.filter((l) => l.payer === p.payer && l.exclusion !== "nft"), warnings: [] });
  }
  const paid = path === "/api/v1/verify/threshold" ? 0.1 : path === "/api/v1/verify/income" ? 0.25 : 0;
  if (paid) {
    const demo = (body as { demo?: boolean }).demo;
    if (!demo && !headers.get("authorization") && !headers.get("x-payment")) return paymentRequired(path, paid);
    const via = demo ? "demo" : headers.get("authorization") ? "api_key" : "payment";
    const res = paid === 0.1 ? thresholdCheck(b) : incomeReport({ ...(b as ScanParams), currency: String((body as { currency?: string }).currency ?? "USD").toUpperCase() });
    return json({ ...res, billing: { route: paid === 0.1 ? "verify.threshold" : "verify.income", via } });
  }
  return json({ error: `Not available in the preview: ${method} ${path}` }, 404);
}

export function installMockApi() {
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith("/api/")) return real(input, init);
    const method = (init?.method ?? "GET").toUpperCase();
    let body: Record<string, unknown> | null = null;
    if (init?.body) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        return json({ error: "Body must be JSON" }, 400);
      }
    }
    await new Promise((r) => setTimeout(r, 250 + Math.random() * 300));
    try {
      return await handle(u.pathname, method, body, new Headers(init?.headers));
    } catch (e) {
      return json({ error: (e as Error).message }, 500);
    }
  };
  void Buffer;
}
