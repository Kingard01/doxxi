import "server-only";
import { CHAINS, NATIVE_MINT, type ChainId } from "@/lib/chains";
import { KNOWN_COIN_IDS } from "@/lib/constants";
import { gradeForLiquidity, priceAt, type Series } from "@/lib/pricing-core";
import type { PriceQuote } from "@/lib/types";
import { coinByMint, coinSeries, deepestPool, onchainToken, poolSeriesUsd } from "./coingecko";

export interface Pricer {
  quote(mint: string, timestamp: number): PriceQuote | null;
  dataSource: "live" | "demo";
}

interface MintPricing {
  kind: "coin" | "pool";
  symbol: string;
  name: string;
  image: string | null;
  series: Series; // coin: in target currency; pool: in USD
  source: string;
  liquidityUsd: number | null;
  grade: "A" | "B" | "C" | "D";
}

async function pLimit<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

/**
 * Build a pricer for a set of mints (token addresses on `chain`) over a period, valued in `currency`.
 * Listed coins use CoinGecko coin prices in the target fiat directly (grade A).
 * Everything else uses the deepest onchain pool's USD OHLCV, converted with the USDC→fiat rate at the same moment.
 */
export async function createLivePricer(mints: string[], from: number, to: number, currency: string, chain: ChainId = "solana"): Promise<Pricer> {
  const vs = currency.toLowerCase();
  const fx: Series = vs === "usd" ? [] : await coinSeries("usd-coin", vs, from, to);
  const fxAt = (ts: number) => (vs === "usd" ? 1 : priceAt(fx, ts));

  const table = new Map<string, MintPricing | null>();
  await pLimit(mints, 6, async (mint) => {
    try {
      table.set(mint, await priceMint(mint, vs, from, to, chain));
    } catch (e) {
      console.warn(`pricing failed for ${mint}:`, (e as Error).message);
      table.set(mint, null);
    }
  });

  return {
    dataSource: "live",
    quote(mint, ts) {
      const p = table.get(mint);
      if (!p) return null;
      const rate = fxAt(ts);
      if (p.kind === "coin") {
        const unit = priceAt(p.series, ts);
        if (unit == null) return null;
        return {
          unitPrice: unit,
          unitPriceUsd: rate ? unit / rate : null,
          grade: "A",
          source: p.source,
          liquidityUsd: null,
          symbol: p.symbol,
          name: p.name,
          image: p.image,
        };
      }
      const usd = priceAt(p.series, ts);
      if (usd == null || rate == null) return null;
      return {
        unitPrice: usd * rate,
        unitPriceUsd: usd,
        grade: p.grade,
        source: p.source,
        liquidityUsd: p.liquidityUsd,
        symbol: p.symbol,
        name: p.name,
        image: p.image,
      };
    },
  };
}

async function priceMint(mint: string, vs: string, from: number, to: number, chain: ChainId): Promise<MintPricing | null> {
  const c = CHAINS[chain];
  // An EVM chain's native coin, and Solana's well-known mints, map straight to a CoinGecko coin id.
  const known =
    mint === NATIVE_MINT
      ? { id: c.native.coingeckoId, symbol: c.native.symbol, name: c.native.name }
      : c.family === "solana"
        ? KNOWN_COIN_IDS[mint]
        : undefined;
  if (mint === NATIVE_MINT && c.family === "solana") return null;
  const coin = known ? { ...known, image: null } : await coinByMint(mint, c.cgPlatform);
  if (coin) {
    const series = await coinSeries(coin.id, vs, from, to);
    if (series.length > 0)
      return {
        kind: "coin",
        symbol: coin.symbol,
        name: coin.name,
        image: coin.image,
        series,
        source: `CoinGecko coin price (${coin.id})`,
        liquidityUsd: null,
        grade: "A",
      };
  }
  // Long tail: not listed (or no history) — fall back to the deepest onchain pool.
  if (mint === NATIVE_MINT) return null;
  const [info, pool] = await Promise.all([onchainToken(mint, c.cgNetwork), deepestPool(mint, c.cgNetwork)]);
  if (!pool || pool.reserveUsd <= 0) return null;
  const series = await poolSeriesUsd(pool.address, mint, from, to, c.cgNetwork);
  if (series.length === 0) return null;
  return {
    kind: "pool",
    symbol: info?.symbol || coin?.symbol || mint.slice(0, 4),
    name: info?.name || coin?.name || "Unknown token",
    image: info?.image ?? coin?.image ?? null,
    series,
    source: `CoinGecko onchain pool ${pool.name} (${pool.address})`,
    liquidityUsd: pool.reserveUsd,
    grade: gradeForLiquidity(pool.reserveUsd),
  };
}
