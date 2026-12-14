import "server-only";
import { createHash } from "crypto";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { WSOL_MINT } from "@/lib/constants";
import type { ConfirmationHit } from "@/lib/classify";
import type { Grade, PriceQuote, RawTransfer } from "@/lib/types";
import type { Pricer } from "./pricing";

/**
 * Synthetic wallet history for demos and judging without API keys. Every address, signature and price here is
 * generated — none of it is real. Statements built from it are stamped dataSource="demo".
 */

const seedBytes = (label: string) => createHash("sha256").update(`doxxi-demo:${label}`).digest();
const fakeKey = (label: string) => Keypair.fromSeed(seedBytes(label)).publicKey.toBase58();
const fakeSig = (label: string) =>
  bs58.encode(Buffer.concat([seedBytes(`sig1:${label}`), seedBytes(`sig2:${label}`)]));

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const GLOW = fakeKey("mint:glow"); // fictional long-tail community token
const MOTH = fakeKey("mint:moth"); // fictional very thin token
const SPAM = fakeKey("mint:spam");
const NFT = fakeKey("mint:nft");

export const DEMO_OWN_WALLET = fakeKey("own-wallet");

export const DEMO_PAYERS = {
  dao: { address: fakeKey("payer:dao"), label: "Orbit DAO treasury" },
  grants: { address: fakeKey("payer:grants"), label: "Ecosystem grants multisig" },
  bountyA: { address: fakeKey("payer:bounty-a") },
  bountyB: { address: fakeKey("payer:bounty-b") },
  bountyC: { address: fakeKey("payer:bounty-c") },
  client: { address: fakeKey("payer:client") },
  glowTeam: { address: fakeKey("payer:glow") },
  moth: { address: fakeKey("payer:moth") },
  friend: { address: fakeKey("payer:friend") },
  dex: { address: fakeKey("payer:dex") },
  spammer: { address: fakeKey("payer:spam") },
};

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DECIMALS: Record<string, number> = { [USDC]: 6, [WSOL_MINT]: 9, [JUP]: 6, [BONK]: 5, [GLOW]: 6, [MOTH]: 6, [SPAM]: 0, [NFT]: 0 };

export function demoFlows(address: string, from: number, to: number, opts: { payerOverride?: string } = {}) {
  const incoming: RawTransfer[] = [];
  const outgoing: RawTransfer[] = [];
  const confirmations = new Map<string, ConfirmationHit>();
  const r = rng(42);

  const mk = (label: string, ts: number, fromA: string, toA: string, mint: string, amount: number, txType = "TRANSFER", source = "SYSTEM_PROGRAM"): RawTransfer => {
    const decimals = DECIMALS[mint] ?? 6;
    // Lets the payer-confirmation demo show the connected wallet as one of the bounty payers.
    if (opts.payerOverride && fromA === DEMO_PAYERS.bountyB.address) fromA = opts.payerOverride;
    return {
      signature: fakeSig(label),
      timestamp: ts,
      from: fromA,
      to: toA,
      mint,
      amount,
      decimals,
      rawAmount: BigInt(Math.round(amount * 10 ** Math.min(decimals, 9))).toString() + "0".repeat(Math.max(0, decimals - 9)),
      txType,
      source,
    };
  };
  const confirm = (t: RawTransfer, category: ConfirmationHit["category"]) =>
    confirmations.set(t.signature, { address: fakeKey(`conf:${t.signature}`), payer: t.from, category });

  const start = new Date(from * 1000);
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  for (let m = 0; m < 24; m++) {
    const monthStart = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1) / 1000;
    if (monthStart > to) break;
    const day = (d: number, h = 10) => monthStart + (d - 1) * 86400 + h * 3600 + Math.floor(r() * 3000);
    const at = (ts: number) => ts >= from && ts <= to;
    const key = `${m}`;

    const salary = mk(`salary:${key}`, day(1), DEMO_PAYERS.dao.address, address, USDC, 2500, "TRANSFER", "SQUADS");
    if (at(salary.timestamp)) incoming.push(salary);

    const b1 = mk(`bounty1:${key}`, day(8 + Math.floor(r() * 5)), DEMO_PAYERS.bountyA.address, address, USDC, 300 + Math.round(r() * 9) * 100);
    if (at(b1.timestamp)) {
      incoming.push(b1);
      confirm(b1, "bounty");
    }
    if (m % 2 === 1) {
      const b2 = mk(`bounty2:${key}`, day(18), DEMO_PAYERS.bountyB.address, address, USDC, 750);
      if (at(b2.timestamp)) incoming.push(b2);
    }
    if (m % 2 === 0) {
      const g = mk(`grant:${key}`, day(15), DEMO_PAYERS.grants.address, address, JUP, 1800);
      if (at(g.timestamp)) {
        incoming.push(g);
        confirm(g, "grant");
      }
    }
    const f = mk(`freelance:${key}`, day(22), DEMO_PAYERS.client.address, address, WSOL_MINT, Number((4 + r() * 4).toFixed(2)));
    if (at(f.timestamp)) incoming.push(f);

    if (m % 3 === 1) {
      const glow = mk(`glow:${key}`, day(12), DEMO_PAYERS.glowTeam.address, address, GLOW, 2_000_000);
      if (at(glow.timestamp)) incoming.push(glow);
      const bonk = mk(`bonk:${key}`, day(26), DEMO_PAYERS.bountyC.address, address, BONK, 25_000_000);
      if (at(bonk.timestamp)) incoming.push(bonk);
    }
    if (m % 3 === 2) {
      const moth = mk(`moth:${key}`, day(5), DEMO_PAYERS.moth.address, address, MOTH, 90_000);
      if (at(moth.timestamp)) incoming.push(moth);
    }

    // Things that must NOT count as income:
    const self = mk(`self:${key}`, day(3), DEMO_OWN_WALLET, address, USDC, 1200);
    if (at(self.timestamp)) incoming.push(self);
    if (m % 2 === 0) {
      const swapIn = mk(`swap:${key}`, day(20), DEMO_PAYERS.dex.address, address, WSOL_MINT, 3.1, "SWAP", "JUPITER");
      if (at(swapIn.timestamp)) {
        incoming.push(swapIn);
        outgoing.push(mk(`swap:${key}`, swapIn.timestamp, address, DEMO_PAYERS.dex.address, USDC, 480, "SWAP", "JUPITER"));
      }
    }
    if (m % 3 === 0) {
      const sent = mk(`rt-out:${key}`, day(9), address, DEMO_PAYERS.friend.address, USDC, 600);
      const back = mk(`rt-in:${key}`, day(13), DEMO_PAYERS.friend.address, address, USDC, 600);
      if (at(back.timestamp) && at(sent.timestamp)) {
        outgoing.push(sent);
        incoming.push(back);
      }
    }
    const spam = mk(`spam:${key}`, day(17), DEMO_PAYERS.spammer.address, address, SPAM, 5000);
    if (at(spam.timestamp)) incoming.push(spam);
    if (m === 1) {
      const nft = mk(`nft:${key}`, day(11), DEMO_PAYERS.spammer.address, address, NFT, 1);
      if (at(nft.timestamp)) incoming.push(nft);
    }
  }

  const knownPayers = new Map<string, string>([
    [DEMO_PAYERS.dao.address, DEMO_PAYERS.dao.label],
    [DEMO_PAYERS.grants.address, DEMO_PAYERS.grants.label],
  ]);
  return { incoming, outgoing, confirmations, knownPayers, ownWallets: [DEMO_OWN_WALLET] };
}

/** Fixture prices (USD) and FX rates — illustrative only, clearly labelled as demo data. */
const DEMO_USD: Record<string, { usd: number; symbol: string; name: string; grade: Grade; liq: number | null; vol: number }> = {
  [USDC]: { usd: 1, symbol: "USDC", name: "USD Coin", grade: "A", liq: null, vol: 0 },
  [WSOL_MINT]: { usd: 160, symbol: "SOL", name: "Solana", grade: "A", liq: null, vol: 0.12 },
  [JUP]: { usd: 0.8, symbol: "JUP", name: "Jupiter", grade: "A", liq: null, vol: 0.2 },
  [BONK]: { usd: 0.00002, symbol: "BONK", name: "Bonk", grade: "A", liq: null, vol: 0.3 },
  [GLOW]: { usd: 0.00041, symbol: "GLOW", name: "Glow (demo long-tail token)", grade: "B", liq: 182_000, vol: 0.35 },
  [MOTH]: { usd: 0.0021, symbol: "MOTH", name: "Moth (demo thin-pool token)", grade: "D", liq: 3_100, vol: 0.5 },
};

const DEMO_FX: Record<string, number> = {
  USD: 1, NGN: 1540, EUR: 0.92, GBP: 0.79, INR: 84, THB: 34.5, PHP: 57, VND: 25400, IDR: 16100,
  MYR: 4.4, PKR: 280, BRL: 5.6, ZAR: 18.2, TRY: 34, AED: 3.67, SGD: 1.34,
};

export function demoPricer(currency: string): Pricer {
  const fx = DEMO_FX[currency.toUpperCase()] ?? 1;
  return {
    dataSource: "demo",
    quote(mint, ts): PriceQuote | null {
      const p = DEMO_USD[mint];
      if (!p) return null;
      const wobble = 1 + p.vol * Math.sin(ts / (86400 * 9) + mint.charCodeAt(1));
      const usd = p.usd * wobble;
      return {
        unitPrice: usd * fx,
        unitPriceUsd: usd,
        grade: p.grade,
        source: p.grade === "A" ? "Demo fixture (coin price)" : "Demo fixture (onchain pool price)",
        liquidityUsd: p.liq,
        symbol: p.symbol,
        name: p.name,
        image: null,
      };
    },
  };
}
