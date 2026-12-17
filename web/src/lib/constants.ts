// Chain constants shared by client and server. Values here are public.

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

/** Mainnet stablecoins and SOL map straight to CoinGecko coin ids (no lookup needed). */
export const KNOWN_COIN_IDS: Record<string, { id: string; symbol: string; name: string }> = {
  [WSOL_MINT]: { id: "solana", symbol: "SOL", name: "Solana" },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { id: "usd-coin", symbol: "USDC", name: "USD Coin" },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { id: "tether", symbol: "USDT", name: "Tether" },
};

// `?.trim() ||` rather than `??`: an empty value (e.g. `KEY=   # comment` in .env) must count as unset.
export const PUBLIC_CLUSTER = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER?.trim() || "devnet") as "devnet" | "mainnet-beta";

export const PUBLIC_RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL?.trim() ||
  (PUBLIC_CLUSTER === "mainnet-beta" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com");

/** Must match `address` in target/idl/doxxi.json. `@doxxi/sdk` builds instructions for this program. */
export const PROGRAM_ID = process.env.NEXT_PUBLIC_DOXXI_PROGRAM_ID?.trim() || "2CKsUNmVfyCFszNAqyZ7vydU2643Voa9EopBUbmi415E";

export function explorerTx(sig: string, cluster: string = PUBLIC_CLUSTER): string {
  return `https://explorer.solana.com/tx/${sig}${cluster === "mainnet-beta" ? "" : `?cluster=${cluster}`}`;
}

export function explorerAddress(addr: string, cluster: string = PUBLIC_CLUSTER): string {
  return `https://explorer.solana.com/address/${addr}${cluster === "mainnet-beta" ? "" : `?cluster=${cluster}`}`;
}

export function shortAddr(a: string, n = 4): string {
  return a.length <= n * 2 + 1 ? a : `${a.slice(0, n)}…${a.slice(-n)}`;
}
