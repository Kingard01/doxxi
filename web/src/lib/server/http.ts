import "server-only";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { CHAIN_IDS, CHAINS, isEvm, isEvmAddress, type ChainId } from "@/lib/chains";
import { isSupportedCurrency } from "@/lib/currencies";
import { CoinGeckoError } from "./coingecko";
import { liveDataAvailable, livePricesAvailable } from "./config";
import { json } from "./payments";
import { ScanError } from "./scan";
import { store } from "./store";

const isSolanaKey = (s: string) => {
  try {
    return new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};

export const solAddress = z.string().refine(isSolanaKey, "Invalid Solana address");

/** A Solana or EVM address; check it against the chain with checkWallet(). */
export const anyWallet = z
  .string()
  .transform((s) => s.trim())
  .refine((s) => isSolanaKey(s) || isEvmAddress(s), "Invalid wallet address (expected a Solana or EVM address)");

export const chainSchema = z.enum(CHAIN_IDS).default("solana");

/** The wallet normalised for `chain` (EVM lowercased), or null if it is not a valid address there. */
export function normalizeWallet(chain: ChainId, address: string): string | null {
  const a = address.trim();
  if (isEvm(chain)) return isEvmAddress(a) ? a.toLowerCase() : null;
  return isSolanaKey(a) ? a : null;
}

/** Like normalizeWallet, but throws a 400 naming the chain. */
export function checkWallet(chain: ChainId, address: string): string {
  const n = normalizeWallet(chain, address);
  if (!n) throw new HttpError(400, `Not a valid ${CHAINS[chain].name} address: ${address}`);
  return n;
}

export const currencySchema = z
  .string()
  .transform((s) => s.toUpperCase())
  .refine(isSupportedCurrency, "Unsupported currency");

/** Fields shared by every scan-style request. Extend with z.object({ ...scanFields, ... }) and wrap in withScanChecks(). */
export const scanFields = {
  chain: chainSchema,
  address: anyWallet,
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  currency: currencySchema.default("USD"),
  ownWallets: z.array(anyWallet).max(20).default([]),
  demo: z.boolean().default(false),
};

type ScanBase = { chain: ChainId; address: string; ownWallets: string[] };

/**
 * Check the address belongs to the chain's family and normalise it (EVM lowercased). Own wallets may be on either
 * family (a Solana earner can list an EVM wallet they also use); EVM ones are lowercased.
 */
export function withScanChecks<S extends z.ZodType<ScanBase>>(schema: S) {
  return schema.transform((v, ctx) => {
    const address = normalizeWallet(v.chain, v.address);
    if (!address) {
      ctx.issues.push({ code: "custom", path: ["address"], message: `Not a valid ${CHAINS[v.chain].name} address`, input: v.address });
      return z.NEVER;
    }
    const ownWallets = v.ownWallets.map((w) => (isEvmAddress(w) ? w.toLowerCase() : w));
    return { ...v, address, ownWallets };
  });
}

export const scanSchema = withScanChecks(z.object(scanFields));

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
}

/** Wrap a route handler with consistent JSON error responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError || e instanceof ScanError) return json({ error: e.message }, e.status);
      if (e instanceof CoinGeckoError) return json({ error: `Price data unavailable: ${e.message}` }, 502);
      console.error(e);
      return json({ error: (e as Error).message || "Internal error" }, 500);
    }
  };
}

/** Free endpoints used by the Doxxi web app: same-origin only, plus a per-IP rate limit. */
export async function guardAppRequest(req: Request, limitPerMinute = 20) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Use the paid API at /api/v1/verify/* for programmatic access");
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const n = await store().incr(`rl:${ip}:${Math.floor(Date.now() / 60000)}`, 120);
  if (n > limitPerMinute) throw new HttpError(429, "Too many requests — slow down a little");
}

/** Paid calls must never be answered from demo data: refuse before taking payment. */
export function requireLiveData(demo: boolean) {
  if (!demo && !(liveDataAvailable() && livePricesAvailable()))
    throw new HttpError(503, "Live chain data or pricing is not configured on this server. Pass demo: true to test.");
}
