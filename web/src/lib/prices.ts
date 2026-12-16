/**
 * Prices for paid calls, in USDC. The single source of truth: the server charges these and every page shows them.
 * Changing a number here changes the price everywhere (nothing onchain depends on it).
 * SOL is accepted too, converted at CoinGecko's SOL/USD spot price when the quote is issued.
 */
export const PRICES_USDC = {
  income: 0.25,
  threshold: 0.1,
  report: 2,
} as const;

export const usd = (n: number) => `$${n < 1 ? n.toFixed(2) : n % 1 ? n.toFixed(2) : n.toFixed(0)}`;
