import "server-only";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { PROGRAM_ID, PUBLIC_CLUSTER, PUBLIC_RPC_URL } from "@/lib/constants";

/** An env var, or undefined when it is missing or blank (so `KEY=   # comment` counts as unset). */
const e = (name: string): string | undefined => process.env[name]?.trim() || undefined;

/**
 * Server configuration. Income history is always read from Solana mainnet (where people get paid);
 * statements, payer confirmations and API payments live on PUBLIC_CLUSTER (devnet during the hackathon).
 */
export const env = {
  heliusApiKey: e("HELIUS_API_KEY") ?? "",
  heliusBase: e("HELIUS_API_BASE") ?? "https://api.helius.xyz",
  /** Mainnet RPC for wallet history when Helius isn't configured. Public endpoint works but is slow; a free
   *  Alchemy / QuickNode / Triton URL is much faster. */
  mainnetRpcUrl: e("MAINNET_RPC_URL") ?? "https://api.mainnet-beta.solana.com",
  coingeckoApiKey: e("COINGECKO_API_KEY") ?? "",
  coingeckoPlan: (e("COINGECKO_PLAN") ?? "pro") as "pro" | "demo",
  cluster: PUBLIC_CLUSTER,
  rpcUrl: clusterRpc(e("RPC_URL")),
  programId: PROGRAM_ID,
  issuerSecret: e("DOXXI_ISSUER_SECRET") ?? "",
  treasury: e("DOXXI_TREASURY") ?? "",
  usdcMint:
    e("PAYMENT_USDC_MINT") ??
    (PUBLIC_CLUSTER === "mainnet-beta"
      ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
      : "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"),
  paymentSecret: e("PAYMENT_SECRET") ?? "",
  apiKeys: (e("DOXXI_API_KEYS") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  publicBaseUrl: e("PUBLIC_BASE_URL") ?? "http://localhost:3000",
  upstashUrl: upstashRestUrl(e("UPSTASH_REDIS_REST_URL") ?? ""),
  upstashToken: e("UPSTASH_REDIS_REST_TOKEN") ?? "",
  /** Optional Blockscout API key (raises rate limits) and per-chain host overrides, e.g. BLOCKSCOUT_BASE_URL. */
  blockscoutApiKey: e("BLOCKSCOUT_API_KEY") ?? "",
  /** Optional: Alchemy key for EVM history (all five EVM chains). When set it is used instead of Blockscout. */
  alchemyApiKey: e("ALCHEMY_API_KEY") ?? "",
  blockscoutUrl: (chain: string): string | undefined => e(`BLOCKSCOUT_${chain.toUpperCase()}_URL`),
};

export const programPk = () => new PublicKey(env.programId);

let issuerCache: Keypair | null | undefined;

/** The Doxxi issuer key that co-signs statements. Accepts base58 or a JSON byte array. */
export function issuerKeypair(): Keypair | null {
  if (issuerCache !== undefined) return issuerCache;
  const s = env.issuerSecret.trim();
  if (!s) return (issuerCache = null);
  const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s) as number[]) : bs58.decode(s);
  issuerCache = Keypair.fromSecretKey(bytes);
  return issuerCache;
}

/** Wallet history: Helius if a key is set (fastest), otherwise any mainnet RPC. Always available. */
export const historyProvider = (): "helius" | "rpc" => (env.heliusApiKey ? "helius" : "rpc");
export const liveDataAvailable = () => true;
export const livePricesAvailable = () => Boolean(env.coingeckoApiKey);

/**
 * Upstash's console also shows a TCP form (`redis-cli --tls -u redis://default:<pw>@host:6379`
 * or `rediss://…`). The REST client needs `https://host`, so accept either and normalise.
 */
export function upstashRestUrl(raw: string): string {
  const v = raw.trim();
  if (!v || /^https:\/\/[^\s]+$/.test(v)) return v;
  const host = v.match(/rediss?:\/\/[^@\s]*@([^:/\s]+)/)?.[1] ?? v.match(/^([a-z0-9-]+\.upstash\.io)/i)?.[1];
  return host ? `https://${host}` : v;
}

/**
 * RPC for the cluster statements live on (PUBLIC_CLUSTER). A URL that names another cluster
 * (e.g. a Helius *mainnet* URL while the app runs on devnet) would stamp transactions with a
 * blockhash the cluster doesn't know ("Blockhash not found"; wallets flag them as mainnet
 * transactions), so it is ignored in favour of the public RPC. Mainnet history uses
 * MAINNET_RPC_URL / HELIUS_API_KEY instead.
 */
export function clusterRpc(url: string | undefined): string {
  if (!url) return PUBLIC_RPC_URL;
  const other = PUBLIC_CLUSTER === "devnet" ? /mainnet/i : /devnet|testnet/i;
  if (other.test(url)) {
    console.warn(`RPC_URL points at a different cluster than ${PUBLIC_CLUSTER}; using ${PUBLIC_RPC_URL} instead`);
    return PUBLIC_RPC_URL;
  }
  return url;
}
