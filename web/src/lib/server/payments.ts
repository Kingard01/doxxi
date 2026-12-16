import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PRICES_USDC } from "@/lib/prices";
import { spotUsd } from "./coingecko";
import { env } from "./config";
import { store } from "./store";

/**
 * Pay-per-call in USDC or SOL on Solana.
 *
 * Flow (HTTP 402, x402-style, using a Solana Pay reference key instead of a facilitator):
 *  1. Client calls a paid endpoint without credentials → 402 with payment requirements: the USDC amount, the SOL
 *     amount (converted at CoinGecko's spot price), treasury, a fresh `reference` public key, and a signed `token`
 *     binding those together (stateless, 10 min).
 *  2. Client sends USDC or SOL to the treasury and adds `reference` as a read-only account key on the transfer
 *     instruction (standard Solana Pay pattern).
 *  3. Client retries with header `X-PAYMENT: base64(JSON{ token, signature })`.
 *  4. Server checks the token MAC, finds the transaction, confirms the reference key is present and the treasury's
 *     USDC balance rose by ≥ the USDC price, or its SOL balance by ≥ the SOL price, and burns the signature +
 *     reference so they can't be replayed.
 * Subscribers skip all of this with `Authorization: Bearer <api key>`.
 */

export interface PaidRoute {
  id: string;
  priceUsdc: number;
  description: string;
}

export const PAID_ROUTES = {
  income: { id: "verify.income", priceUsdc: PRICES_USDC.income, description: "Verified income summary for a Solana wallet" },
  threshold: { id: "verify.threshold", priceUsdc: PRICES_USDC.threshold, description: "Private yes/no income threshold check" },
  report: {
    id: "report.wallet",
    priceUsdc: PRICES_USDC.report,
    description: "Income report with a printable PDF for any wallet (third-party: not attested by the wallet's owner)",
  },
} satisfies Record<string, PaidRoute>;

const TOKEN_TTL = 600;

export interface TokenBody {
  r: string; // route id
  a: string; // amount, USDC base units
  l?: string; // amount, lamports (absent when no SOL price was available)
  ref: string;
  to: string;
  m: string;
  exp: number;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const mac = (body: string) => createHmac("sha256", env.paymentSecret).update(body).digest("base64url");

export function issueToken(route: PaidRoute, reference: string, now = Math.floor(Date.now() / 1000), lamports?: bigint | null): string {
  const body: TokenBody = {
    r: route.id,
    a: String(Math.round(route.priceUsdc * 1e6)),
    ...(lamports ? { l: lamports.toString() } : {}),
    ref: reference,
    to: env.treasury,
    m: env.usdcMint,
    exp: now + TOKEN_TTL,
  };
  const enc = b64url(JSON.stringify(body));
  return `${enc}.${mac(enc)}`;
}

/**
 * Check a token's MAC and expiry. `allowExpired` is for retries of a payment already made in time (checkPaymentTx
 * still refuses payments sent after the token expired).
 */
export function readToken(token: string, now = Math.floor(Date.now() / 1000), opts: { allowExpired?: boolean } = {}): TokenBody | null {
  const [enc, sig] = token.split(".");
  if (!enc || !sig) return null;
  const expected = Buffer.from(mac(enc));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  const body = JSON.parse(Buffer.from(enc, "base64url").toString()) as TokenBody;
  if (body.exp < now && !opts.allowExpired) return null;
  return body;
}

export const paymentsConfigured = () => Boolean(env.treasury && env.paymentSecret);

/** The SOL price of `usdc`, in lamports, at CoinGecko's spot price. Null when no price is available. */
async function lamportsFor(usdc: number): Promise<bigint | null> {
  if (!env.coingeckoApiKey) return null;
  try {
    const p = await spotUsd("solana");
    return p && p > 0 ? BigInt(Math.ceil((usdc / p) * 1e9)) : null;
  } catch {
    return null;
  }
}

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", ...headers },
  });
}

export async function paymentRequired(req: Request, route: PaidRoute, error = "Payment required"): Promise<Response> {
  if (!paymentsConfigured())
    return json({ error: "This endpoint needs an API key (pay-per-call is not configured on this server)." }, 401);
  const reference = Keypair.generate().publicKey.toBase58();
  const lamports = await lamportsFor(route.priceUsdc);
  const token = issueToken(route, reference, undefined, lamports);
  const network = env.cluster === "mainnet-beta" ? "solana" : "solana-devnet";
  const common = {
    scheme: "solana-pay-reference",
    network,
    payTo: env.treasury,
    resource: new URL(req.url).pathname,
    description: route.description,
    mimeType: "application/json",
    maxTimeoutSeconds: TOKEN_TTL,
  };
  const retry = "Then retry this request with header X-PAYMENT: base64(JSON.stringify({ token, signature })).";
  return json(
    {
      x402Version: 1,
      error,
      priceUsd: route.priceUsdc,
      accepts: [
        {
          ...common,
          asset: env.usdcMint,
          assetSymbol: "USDC",
          decimals: 6,
          maxAmountRequired: String(Math.round(route.priceUsdc * 1e6)),
          extra: {
            reference,
            token,
            header: "X-PAYMENT",
            howTo:
              "Transfer the USDC amount to payTo (its associated token account) and include `reference` as a read-only, " +
              `non-signer key on the transfer instruction. ${retry}`,
          },
        },
        ...(lamports
          ? [
              {
                ...common,
                asset: "SOL",
                assetSymbol: "SOL",
                decimals: 9,
                maxAmountRequired: lamports.toString(),
                extra: {
                  reference,
                  token,
                  header: "X-PAYMENT",
                  howTo:
                    "Transfer the lamports to payTo with a System Program transfer and include `reference` as a read-only, " +
                    `non-signer key on the transfer instruction. ${retry}`,
                },
              },
            ]
          : []),
      ],
    },
    402,
  );
}

export interface VerifiedPayment {
  signature: string;
  asset: "USDC" | "SOL";
  /** The wallet that paid (the transaction's fee payer). */
  payer: string;
  token: TokenBody;
}

export type PaymentResult = { ok: true; via: "api_key" | "payment"; signature?: string } | { ok: false; response: Response };

/**
 * Read and check the X-PAYMENT header without burning it. Callers that need idempotent retries (reports) burn it
 * themselves; requirePayment burns it straight away.
 */
export async function readPayment(
  req: Request,
  route: PaidRoute,
  opts: { allowExpired?: boolean } = {},
): Promise<{ ok: true; payment: VerifiedPayment } | { ok: false; response: Response }> {
  const header = req.headers.get("x-payment");
  if (!header || !paymentsConfigured()) return { ok: false, response: await paymentRequired(req, route) };
  let token: string;
  let signature: string;
  try {
    ({ token, signature } = JSON.parse(Buffer.from(header, "base64").toString()) as { token: string; signature: string });
  } catch {
    return { ok: false, response: await paymentRequired(req, route, "Malformed X-PAYMENT header") };
  }
  const body = typeof token === "string" ? readToken(token, undefined, opts) : null;
  if (!body || body.r !== route.id) return { ok: false, response: await paymentRequired(req, route, "Payment token invalid or expired") };
  if (typeof signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature))
    return { ok: false, response: await paymentRequired(req, route, "Malformed payment signature") };

  const check = await checkPaymentTx(signature, body);
  if (!check.ok) return { ok: false, response: await paymentRequired(req, route, check.error) };
  return { ok: true, payment: { signature, asset: check.asset, payer: check.payer, token: body } };
}

export function apiKeyAuth(req: Request): { ok: true } | { ok: false; response: Response } | null {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  if (env.apiKeys.includes(auth.slice(7).trim())) return { ok: true };
  return { ok: false, response: json({ error: "Invalid API key" }, 401) };
}

export async function requirePayment(req: Request, route: PaidRoute): Promise<PaymentResult> {
  const key = apiKeyAuth(req);
  if (key) return key.ok ? { ok: true, via: "api_key" } : key;

  const r = await readPayment(req, route);
  if (!r.ok) return r;
  const { signature, token } = r.payment;

  // Single use: burn both the signature and the reference.
  const kv = store();
  const fresh = await kv.setNX(`pay:sig:${signature}`, route.id, 30 * 86400);
  const freshRef = fresh && (await kv.setNX(`pay:ref:${token.ref}`, signature, 30 * 86400));
  if (!fresh || !freshRef) return { ok: false, response: await paymentRequired(req, route, "Payment already used") };
  return { ok: true, via: "payment", signature };
}

export async function checkPaymentTx(
  signature: string,
  body: TokenBody,
): Promise<{ ok: true; asset: "USDC" | "SOL"; payer: string } | { ok: false; error: string }> {
  const conn = new Connection(env.rpcUrl, "confirmed");
  let tx = null;
  for (let i = 0; i < 5 && !tx; i++) {
    tx = await conn.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null);
    if (!tx) await new Promise((r) => setTimeout(r, 800));
  }
  if (!tx || !tx.meta) return { ok: false, error: "Payment transaction not found (yet)" };
  if (tx.meta.err) return { ok: false, error: "Payment transaction failed" };
  if (tx.blockTime && tx.blockTime > body.exp + 120) return { ok: false, error: "Payment made after the token expired" };

  const keys = tx.transaction.message
    .getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses })
    .keySegments()
    .flat()
    .map((k: PublicKey) => k.toBase58());
  if (!keys.includes(body.ref)) return { ok: false, error: "Payment does not include the reference key" };
  const payer = keys[0];
  // Paying the treasury from the treasury moves nothing (the balance only drops by the fee).
  if (payer === body.to) return { ok: false, error: "This payment was sent from the Doxxi treasury wallet to itself, so nothing was paid. Pay from a different wallet." };

  const bal = (arr: typeof tx.meta.postTokenBalances) =>
    (arr ?? [])
      .filter((b) => b.owner === body.to && b.mint === body.m)
      .reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), BigInt(0));
  const usdc = bal(tx.meta.postTokenBalances) - bal(tx.meta.preTokenBalances);
  if (usdc >= BigInt(body.a)) return { ok: true, asset: "USDC", payer };

  if (body.l) {
    const i = keys.indexOf(body.to);
    const lamports = i >= 0 ? BigInt(tx.meta.postBalances[i] ?? 0) - BigInt(tx.meta.preBalances[i] ?? 0) : BigInt(0);
    if (lamports >= BigInt(body.l)) return { ok: true, asset: "SOL", payer };
    if (lamports > BigInt(0)) return { ok: false, error: `Treasury received ${lamports} lamports, need ${body.l}` };
  }
  return {
    ok: false,
    error: `The treasury didn't receive the payment: it needs ${Number(body.a) / 1e6} USDC${body.l ? ` or ${Number(body.l) / 1e9} SOL` : ""}.`,
  };
}

export { json };
