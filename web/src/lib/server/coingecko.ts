import "server-only";
import { env } from "./config";
import { cached } from "./store";

/**
 * Minimal CoinGecko API client (Pro/Analyst or Demo key). Two data families are used:
 *  - Coin API: historical prices for listed coins, in any fiat `vs_currency`.
 *  - Onchain (GeckoTerminal) API: pool OHLCV for any token with a DEX pool — the long tail.
 * Token lookups take a CoinGecko asset platform / onchain network id (see lib/chains.ts); both default to Solana.
 * Solana keeps its original cache keys; other chains prefix the key with the platform or network.
 */

const ck = (scope: string, chainKey: string, rest: string) => (chainKey === "solana" ? `cg:${scope}:${rest}` : `cg:${scope}:${chainKey}:${rest}`);

const base = () =>
  env.coingeckoPlan === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
const headerName = () => (env.coingeckoPlan === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key");

export class CoinGeckoError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function cg<T>(pathAndQuery: string): Promise<T | null> {
  if (!env.coingeckoApiKey) throw new CoinGeckoError(0, "COINGECKO_API_KEY is not configured");
  for (let i = 0; i < 4; i++) {
    const res = await fetch(base() + pathAndQuery, {
      headers: { [headerName()]: env.coingeckoApiKey, accept: "application/json" },
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (res.ok) return (await res.json()) as T;
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
      continue;
    }
    throw new CoinGeckoError(res.status, `CoinGecko ${res.status} on ${pathAndQuery.split("?")[0]}`);
  }
  throw new CoinGeckoError(429, `CoinGecko rate limited on ${pathAndQuery.split("?")[0]}`);
}

export type Series = [number, number][]; // [unix ms, price]

export interface CoinInfo {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
}

/** Look up a listed CoinGecko coin by its token address on `platform`. Null if the token is not listed. */
export function coinByMint(mint: string, platform = "solana"): Promise<CoinInfo | null> {
  return cached(ck("coin", platform, mint), 86400, async () => {
    const r = await cg<{ id: string; symbol: string; name: string; image?: { small?: string } }>(
      `/coins/${platform}/contract/${mint}`,
    );
    return r ? { id: r.id, symbol: r.symbol.toUpperCase(), name: r.name, image: r.image?.small ?? null } : null;
  });
}

/** Current price of a listed coin in USD (cached for a minute). Null if CoinGecko has no price. */
export function spotUsd(id: string): Promise<number | null> {
  return cached(`cg:spot:${id}:${Math.floor(Date.now() / 60000)}`, 120, async () => {
    const r = await cg<Record<string, { usd?: number }>>(`/simple/price?ids=${id}&vs_currencies=usd`);
    return r?.[id]?.usd ?? null;
  });
}

/** Historical coin prices in `vs` between two unix-second timestamps. */
export function coinSeries(id: string, vs: string, from: number, to: number): Promise<Series> {
  // Round the window to the hour so repeated scans share a cache entry.
  let f = Math.floor((from - 2 * 86400) / 3600) * 3600;
  const t = Math.ceil((to + 86400) / 3600) * 3600;
  // The Demo plan refuses (401) any range reaching back more than 365 days.
  if (env.coingeckoPlan === "demo") f = Math.max(f, Math.ceil((Date.now() / 1000 - 364 * 86400) / 3600) * 3600);
  return cached(`cg:range:${id}:${vs}:${f}:${t}`, 3600, async () => {
    const r = await cg<{ prices: Series }>(
      `/coins/${id}/market_chart/range?vs_currency=${vs.toLowerCase()}&from=${f}&to=${t}`,
    );
    return r?.prices ?? [];
  });
}

export interface OnchainToken {
  symbol: string;
  name: string;
  image: string | null;
  decimals: number | null;
}

export function onchainToken(mint: string, network = "solana"): Promise<OnchainToken | null> {
  return cached(ck("otoken", network, mint), 86400, async () => {
    const r = await cg<{
      data: { attributes: { symbol: string; name: string; image_url: string | null; decimals: number | null } };
    }>(`/onchain/networks/${network}/tokens/${mint}`);
    if (!r) return null;
    const a = r.data.attributes;
    return {
      symbol: (a.symbol ?? "").toUpperCase(),
      name: a.name ?? a.symbol ?? "Unknown",
      image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
      decimals: a.decimals ?? null,
    };
  });
}

export interface PoolRef {
  address: string;
  name: string;
  reserveUsd: number;
}

/** The deepest DEX pool for a token, by current USD reserve. */
export function deepestPool(mint: string, network = "solana"): Promise<PoolRef | null> {
  return cached(ck("pool", network, mint), 6 * 3600, async () => {
    const r = await cg<{
      data: { attributes: { address: string; name: string; reserve_in_usd: string | null } }[];
    }>(`/onchain/networks/${network}/tokens/${mint}/pools?page=1`);
    const pools = (r?.data ?? [])
      .map((p) => ({
        address: p.attributes.address,
        name: p.attributes.name,
        reserveUsd: Number(p.attributes.reserve_in_usd ?? 0),
      }))
      .sort((a, b) => b.reserveUsd - a.reserveUsd);
    return pools[0] ?? null;
  });
}

/** USD close prices for `mint` in `pool`, covering [from, to]. Hourly for windows ≤ 40 days, daily otherwise. */
export function poolSeriesUsd(pool: string, mint: string, from: number, to: number, network = "solana"): Promise<Series> {
  const timeframe = to - from <= 40 * 86400 ? "hour" : "day";
  const step = timeframe === "hour" ? 3600 : 86400;
  const t = Math.ceil((to + step) / step) * step;
  const f = Math.floor(from / step) * step;
  return cached(ck("ohlcv", network, `${pool}:${mint}:${timeframe}:${f}:${t}`), 3600, async () => {
    const points: Series = [];
    let before = t;
    for (let page = 0; page < 6 && before > f; page++) {
      const r = await cg<{ data: { attributes: { ohlcv_list: number[][] } } }>(
        `/onchain/networks/${network}/pools/${pool}/ohlcv/${timeframe}?aggregate=1&limit=1000&currency=usd&token=${mint}&before_timestamp=${before}`,
      );
      const list = r?.data?.attributes?.ohlcv_list ?? [];
      if (list.length === 0) break;
      for (const [ts, , , , close] of list) points.push([ts * 1000, close]);
      const oldest = Math.min(...list.map((c) => c[0]));
      if (oldest >= before) break;
      before = oldest;
    }
    return points.sort((a, b) => a[0] - b[0]);
  });
}
