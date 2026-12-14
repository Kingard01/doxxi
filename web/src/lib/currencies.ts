// Fiat currencies supported for statements. All are CoinGecko `vs_currency` values.

export interface Currency {
  code: string; // ISO 4217, uppercase
  name: string;
  symbol: string;
  locale: string;
}

export const CURRENCIES: Currency[] = [
  { code: "NGN", name: "Nigerian naira", symbol: "₦", locale: "en-NG" },
  { code: "USD", name: "US dollar", symbol: "$", locale: "en-US" },
  { code: "EUR", name: "Euro", symbol: "€", locale: "en-IE" },
  { code: "GBP", name: "British pound", symbol: "£", locale: "en-GB" },
  { code: "INR", name: "Indian rupee", symbol: "₹", locale: "en-IN" },
  { code: "THB", name: "Thai baht", symbol: "฿", locale: "th-TH" },
  { code: "PHP", name: "Philippine peso", symbol: "₱", locale: "en-PH" },
  { code: "VND", name: "Vietnamese dong", symbol: "₫", locale: "vi-VN" },
  { code: "IDR", name: "Indonesian rupiah", symbol: "Rp", locale: "id-ID" },
  { code: "MYR", name: "Malaysian ringgit", symbol: "RM", locale: "ms-MY" },
  { code: "PKR", name: "Pakistani rupee", symbol: "₨", locale: "en-PK" },
  { code: "BRL", name: "Brazilian real", symbol: "R$", locale: "pt-BR" },
  { code: "ZAR", name: "South African rand", symbol: "R", locale: "en-ZA" },
  { code: "TRY", name: "Turkish lira", symbol: "₺", locale: "tr-TR" },
  { code: "AED", name: "UAE dirham", symbol: "د.إ", locale: "en-AE" },
  { code: "SGD", name: "Singapore dollar", symbol: "S$", locale: "en-SG" },
];

export function getCurrency(code: string): Currency {
  return CURRENCIES.find((c) => c.code === code.toUpperCase()) ?? CURRENCIES[1];
}

export function isSupportedCurrency(code: string): boolean {
  return CURRENCIES.some((c) => c.code === code.toUpperCase());
}

/** Display formatting for the UI (uses the native symbol). */
export function formatMoney(value: number, code: string, opts: { compact?: boolean } = {}): string {
  const c = getCurrency(code);
  const abs = Math.abs(value);
  const digits = abs >= 1000 || opts.compact ? 0 : 2;
  const n = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
    notation: opts.compact && abs >= 1_000_000 ? "compact" : "standard",
  }).format(value);
  return `${c.symbol}${n}`;
}

/** Plain ASCII formatting for PDFs (standard PDF fonts cannot render ₦, ฿, etc.). */
export function formatMoneyAscii(value: number, code: string): string {
  const n = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(value);
  return `${code.toUpperCase()} ${n}`;
}
