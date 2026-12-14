import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { env } from "./config";
import { store } from "./store";

/**
 * Pay-per-call for the verification API, in USDC on Solana.
 *
 * Flow (HTTP 402, x402-style, using a Solana Pay reference key instead of a facilitator):
 *  1. Client calls a paid endpoint without credentials → 402 with payment requirements: amount, USDC mint,
 *     treasury, a fresh `reference` public key, and a signed `token` binding those together (stateless, 10 min).
 *  2. Client sends a USDC transfer to the treasury and adds `reference` as a read-only account key on the transfer
 *     instruction (standard Solana Pay pattern).
 *  3. Client retries with header `X-PAYMENT: base64(JSON{ token, signature })`.
 *  4. Server checks the token MAC, finds the transaction, confirms the reference key is present and the treasury's
 *     USDC balance rose by ≥ the price, and burns the signature + reference so they can't be replayed.
 * Subscribers skip all of this with `Authorization: Bearer <api key>`.
 */

export interface PaidRoute {
  id: string;
  priceUsdc: number;
  description: string;
}

export const PAID_ROUTES = {
  income: { id: "verify.income", priceUsdc: 0.25, description: "Verified income summary for a Solana wallet" },
  threshold: { id: "verify.threshold", priceUsdc: 0.1, description: "Private yes/no income threshold check" },
} satisfies Record<string, PaidRoute>;

const TOKEN_TTL = 600;

interface TokenBody {
  r: string; // route id
  a: string; // amount, USDC base units
  ref: string;
  to: string;
  m: string;
  exp: number;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const mac = (body: string) => createHmac("sha256", env.paymentSecret).update(body).digest("base64url");

export function issueToken(route: PaidRoute, reference: string, now = Math.floor(Date.now() / 1000)): string {
  const body: TokenBody = {
    r: route.id,
    a: String(Math.round(route.priceUsdc * 1e6)),
    ref: reference,
    to: env.treasury,
    m: env.usdcMint,
    exp: now + TOKEN_TTL,
  };
  const enc = b64url(JSON.stringify(body));
  return `${enc}.${mac(enc)}`;
}

export function readToken(token: string, now = Math.floor(Date.now() / 1000)): TokenBody | null {
  const [enc, sig] = token.split(".");
  if (!enc || !sig) return null;
  const expected = Buffer.from(mac(enc));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  const body = JSON.parse(Buffer.from(enc, "base64url").toString()) as TokenBody;
  if (body.exp < now) return null;
  return body;
}

export const paymentsConfigured = () => Boolean(env.treasury && env.paymentSecret);

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", ...headers },
  });
}

export function paymentRequired(req: Request, route: PaidRoute, error = "Payment required"): Response {
  if (!paymentsConfigured())
    return json({ error: "This endpoint needs an API key (pay-per-call is not configured on this server)." }, 401);
  const reference = Keypair.generate().publicKey.toBase58();
  const token = issueToken(route, reference);
  const network = env.cluster === "mainnet-beta" ? "solana" : "solana-devnet";
  return json(
    {
      x402Version: 1,
      error,
      accepts: [
        {
          scheme: "solana-pay-reference",
          network,
          asset: env.usdcMint,
          assetSymbol: "USDC",
          decimals: 6,
          maxAmountRequired: String(Math.round(route.priceUsdc * 1e6)),
          payTo: env.treasury,
          resource: new URL(req.url).pathname,
          description: route.description,
          mimeType: "application/json",
          maxTimeoutSeconds: TOKEN_TTL,
          extra: {
            reference,
            token,
            header: "X-PAYMENT",
            howTo:
              "Transfer the USDC amount to payTo (its associated token account) and include `reference` as a read-only, " +
              "non-signer key on the transfer instruction. Then retry this request with header " +
              "X-PAYMENT: base64(JSON.stringify({ token, signature })).",
          },
        },
      ],
    },
    402,
  );
}

export type PaymentResult = { ok: true; via: "api_key" | "payment"; signature?: string } | { ok: false; response: Response };

export async function requirePayment(req: Request, route: PaidRoute): Promise<PaymentResult> {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const k = auth.slice(7).trim();
    if (env.apiKeys.includes(k)) return { ok: true, via: "api_key" };
    return { ok: false, response: json({ error: "Invalid API key" }, 401) };
  }

  const header = req.headers.get("x-payment");
  if (!header) return { ok: false, response: paymentRequired(req, route) };
  if (!paymentsConfigured()) return { ok: false, response: paymentRequired(req, route) };

  let token: string;
  let signature: string;
  try {
    ({ token, signature } = JSON.parse(Buffer.from(header, "base64").toString()) as { token: string; signature: string });
  } catch {
    return { ok: false, response: paymentRequired(req, route, "Malformed X-PAYMENT header") };
  }
  const body = readToken(token);
  if (!body || body.r !== route.id) return { ok: false, response: paymentRequired(req, route, "Payment token invalid or expired") };

  const check = await checkPaymentTx(signature, body);
  if (!check.ok) return { ok: false, response: paymentRequired(req, route, check.error) };

  // Single use: burn both the signature and the reference.
  const kv = store();
  const fresh = await kv.setNX(`pay:sig:${signature}`, route.id, 30 * 86400);
  const freshRef = fresh && (await kv.setNX(`pay:ref:${body.ref}`, signature, 30 * 86400));
  if (!fresh || !freshRef) return { ok: false, response: paymentRequired(req, route, "Payment already used") };
  return { ok: true, via: "payment", signature };
}

export async function checkPaymentTx(signature: string, body: TokenBody): Promise<{ ok: true } | { ok: false; error: string }> {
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

  const bal = (arr: typeof tx.meta.postTokenBalances) =>
    (arr ?? [])
      .filter((b) => b.owner === body.to && b.mint === body.m)
      .reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), BigInt(0));
  const delta = bal(tx.meta.postTokenBalances) - bal(tx.meta.preTokenBalances);
  if (delta < BigInt(body.a)) return { ok: false, error: `Treasury received ${delta} base units, need ${body.a}` };
  return { ok: true };
}

export { json };
