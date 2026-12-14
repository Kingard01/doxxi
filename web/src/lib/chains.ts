// Chain registry shared by client and server. Income can be read from Solana or from EVM chains;
// statements are always signed by a Solana wallet and anchored by the Doxxi program on Solana.

import { explorerAddress, explorerTx } from "./constants";

export type ChainId = "solana" | "ethereum" | "base" | "arbitrum" | "optimism" | "polygon";
export type ChainFamily = "solana" | "evm";

export interface ChainInfo {
  id: ChainId;
  name: string;
  family: ChainFamily;
  /** EVM chain id (EIP-155). */
  chainId: number | null;
  /** Default Blockscout v2 host for wallet history (EVM only). Overridable per chain via env. */
  blockscout: string | null;
  /** Alchemy network subdomain, and whether it indexes internal transfers (EVM only). */
  alchemy: { network: string; internal: boolean } | null;
  /** CoinGecko asset platform id, for /coins/{platform}/contract/{address}. */
  cgPlatform: string;
  /** CoinGecko onchain (GeckoTerminal) network id. */
  cgNetwork: string;
  /** Native coin. Its mint in RawTransfer is "native" on EVM chains. */
  native: { coingeckoId: string; symbol: string; name: string; decimals: number };
  /** Block explorer base URL (EVM only; Solana uses explorer.solana.com). */
  explorer: string | null;
}

export const NATIVE_MINT = "native";

export const CHAINS: Record<ChainId, ChainInfo> = {
  solana: {
    id: "solana",
    name: "Solana",
    family: "solana",
    chainId: null,
    blockscout: null,
    alchemy: null,
    cgPlatform: "solana",
    cgNetwork: "solana",
    native: { coingeckoId: "solana", symbol: "SOL", name: "Solana", decimals: 9 },
    explorer: null,
  },
  ethereum: {
    id: "ethereum",
    name: "Ethereum",
    family: "evm",
    chainId: 1,
    blockscout: "https://eth.blockscout.com",
    alchemy: { network: "eth-mainnet", internal: true },
    cgPlatform: "ethereum",
    cgNetwork: "eth",
    native: { coingeckoId: "ethereum", symbol: "ETH", name: "Ether", decimals: 18 },
    explorer: "https://etherscan.io",
  },
  base: {
    id: "base",
    name: "Base",
    family: "evm",
    chainId: 8453,
    blockscout: "https://base.blockscout.com",
    alchemy: { network: "base-mainnet", internal: false },
    cgPlatform: "base",
    cgNetwork: "base",
    native: { coingeckoId: "ethereum", symbol: "ETH", name: "Ether", decimals: 18 },
    explorer: "https://basescan.org",
  },
  arbitrum: {
    id: "arbitrum",
    name: "Arbitrum",
    family: "evm",
    chainId: 42161,
    blockscout: "https://arbitrum.blockscout.com",
    alchemy: { network: "arb-mainnet", internal: false },
    cgPlatform: "arbitrum-one",
    cgNetwork: "arbitrum",
    native: { coingeckoId: "ethereum", symbol: "ETH", name: "Ether", decimals: 18 },
    explorer: "https://arbiscan.io",
  },
  optimism: {
    id: "optimism",
    name: "Optimism",
    family: "evm",
    chainId: 10,
    blockscout: "https://explorer.optimism.io",
    alchemy: { network: "opt-mainnet", internal: false },
    cgPlatform: "optimistic-ethereum",
    cgNetwork: "optimism",
    native: { coingeckoId: "ethereum", symbol: "ETH", name: "Ether", decimals: 18 },
    explorer: "https://optimistic.etherscan.io",
  },
  polygon: {
    id: "polygon",
    name: "Polygon",
    family: "evm",
    chainId: 137,
    blockscout: "https://polygon.blockscout.com",
    alchemy: { network: "polygon-mainnet", internal: true },
    cgPlatform: "polygon-pos",
    cgNetwork: "polygon_pos",
    native: { coingeckoId: "polygon-ecosystem-token", symbol: "POL", name: "Polygon", decimals: 18 },
    explorer: "https://polygonscan.com",
  },
};

export const CHAIN_IDS = Object.keys(CHAINS) as [ChainId, ...ChainId[]];
export const CHAIN_LIST: ChainInfo[] = CHAIN_IDS.map((id) => CHAINS[id]);
export const EVM_CHAINS: ChainInfo[] = CHAIN_LIST.filter((c) => c.family === "evm");

export const isChainId = (s: string): s is ChainId => s in CHAINS;
export const isEvm = (chain: ChainId) => CHAINS[chain].family === "evm";
export const chainName = (chain: ChainId | undefined) => CHAINS[chain ?? "solana"].name;

export const isEvmAddress = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s.trim());
export const isSolanaAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
export const familyOfAddress = (s: string): ChainFamily | null => (isEvmAddress(s) ? "evm" : isSolanaAddress(s) ? "solana" : null);

/** Valid address for this chain, normalised (EVM lowercased), or null. Server code re-checks Solana keys with PublicKey. */
export function normalizeAddress(chain: ChainId, addr: string): string | null {
  const a = addr.trim();
  if (isEvm(chain)) return isEvmAddress(a) ? a.toLowerCase() : null;
  return isSolanaAddress(a) ? a : null;
}

/** Explorer link for an income transaction. EVM line signatures look like `txhash:logIndex`; the hash is the part before the colon. */
export function txUrl(chain: ChainId, signature: string): string {
  const c = CHAINS[chain];
  if (c.family === "solana") return explorerTx(signature, "mainnet-beta");
  return `${c.explorer}/tx/${signature.split(":")[0]}`;
}

export function addressUrl(chain: ChainId, address: string): string {
  const c = CHAINS[chain];
  if (c.family === "solana") return explorerAddress(address, "mainnet-beta");
  return `${c.explorer}/address/${address}`;
}

/**
 * The message an EVM wallet signs (personal_sign) to prove it belongs to the earner and to authorise the Solana
 * wallet that signs the statement onchain. Deterministic, so a verifier can rebuild it from the statement.
 */
export function ownershipMessage(evmAddress: string, solanaSigner: string): string {
  return [
    "Doxxi income statement",
    "",
    `I control the EVM wallet ${evmAddress.toLowerCase()}`,
    `and authorise the Solana wallet ${solanaSigner}`,
    "to issue income statements for its payments.",
  ].join("\n");
}
