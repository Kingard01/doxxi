// Generates the preview's demo dataset from the real demo fixtures (web/src/lib/server/demo.ts).
import { writeFileSync } from "fs";
import { demoFlows, demoPricer, DEMO_PAYERS, DEMO_OWN_WALLET } from "../src/lib/server/demo";

const ADDRESS = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const to = Math.floor(Date.now() / 1000);
const from = to - 366 * 86400;
const d = demoFlows(ADDRESS, from, to);
const usd = demoPricer("USD");
const prices: Record<string, unknown> = {};
for (const t of [...d.incoming, ...d.outgoing]) {
  const q = usd.quote(t.mint, t.timestamp);
  if (q) prices[`${t.mint}:${t.timestamp}`] = { usd: q.unitPriceUsd, grade: q.grade, source: q.source, liq: q.liquidityUsd, symbol: q.symbol, name: q.name };
}
const FX = Object.fromEntries(["USD","NGN","EUR","GBP","INR","THB","PHP","VND","IDR","MYR","PKR","BRL","ZAR","TRY","AED","SGD"].map((c) => {
  const q = demoPricer(c).quote("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", to)!; return [c, q.unitPrice / q.unitPriceUsd!];
}));
writeFileSync("preview/data.json", JSON.stringify({
  address: ADDRESS, generatedTo: to, incoming: d.incoming, outgoing: d.outgoing,
  confirmations: Object.fromEntries(d.confirmations), knownPayers: Object.fromEntries(d.knownPayers),
  ownWallets: [DEMO_OWN_WALLET], payers: DEMO_PAYERS, prices, fx: FX,
}));
console.log("incoming", d.incoming.length, "outgoing", d.outgoing.length, "prices", Object.keys(prices).length);
