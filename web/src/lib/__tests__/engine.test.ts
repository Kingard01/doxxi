import { describe, expect, it } from "vitest";
import { applySelections, classify, monthsInPeriod, summarize } from "../classify";
import { priceAt } from "../pricing-core";
import { confidenceScore } from "../score";
import { buildDocument, canonicalJson, hashDocument } from "../statement";
import { mapHeliusTx, toRaw } from "../server/helius";
import { demoFlows, demoPricer, DEMO_OWN_WALLET, DEMO_PAYERS } from "../server/demo";
import { WSOL_MINT } from "../constants";
import type { RawTransfer } from "../types";

const EARNER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const FROM = Date.UTC(2026, 5, 1) / 1000;
const TO = Date.UTC(2026, 10, 30, 23, 59, 59) / 1000;

function demoLines(currency = "NGN") {
  const d = demoFlows(EARNER, FROM, TO);
  const pricer = demoPricer(currency);
  return classify({
    address: EARNER,
    incoming: d.incoming,
    outgoing: d.outgoing,
    ownWallets: new Set(d.ownWallets),
    quote: (m, t) => pricer.quote(m, t),
    confirmations: d.confirmations,
    knownPayers: d.knownPayers,
  });
}

describe("pricing", () => {
  const s: [number, number][] = [
    [1000_000, 1],
    [2000_000, 2],
    [3000_000, 3],
  ];
  it("picks the nearest point", () => {
    expect(priceAt(s, 1400)).toBe(1);
    expect(priceAt(s, 1600)).toBe(2);
    expect(priceAt(s, 9999)).toBe(3);
  });
  it("refuses stale prices", () => {
    expect(priceAt(s, 3000 + 3 * 86400)).toBeNull();
    expect(priceAt([], 1)).toBeNull();
  });
});

describe("classification", () => {
  const lines = demoLines();
  const by = (pred: (l: (typeof lines)[number]) => boolean) => lines.filter(pred);

  it("excludes own-wallet transfers, swaps, round-trips, spam and NFTs", () => {
    expect(by((l) => l.payer === DEMO_OWN_WALLET).every((l) => l.exclusion === "own_wallet")).toBe(true);
    expect(by((l) => l.payer === DEMO_PAYERS.dex.address).every((l) => l.exclusion === "swap")).toBe(true);
    expect(by((l) => l.payer === DEMO_PAYERS.friend.address).every((l) => l.exclusion === "round_trip")).toBe(true);
    expect(by((l) => l.payer === DEMO_PAYERS.spammer.address).every((l) => l.exclusion === "unpriced" || l.exclusion === "nft")).toBe(true);
    expect(by((l) => l.exclusion === "round_trip").length).toBeGreaterThan(0);
  });

  it("assigns trust levels", () => {
    expect(by((l) => l.payer === DEMO_PAYERS.dao.address).every((l) => l.trust === "known_payer" && l.included)).toBe(true);
    expect(by((l) => l.payer === DEMO_PAYERS.bountyA.address).every((l) => l.trust === "payer_confirmed" && l.category === "bounty")).toBe(true);
    expect(by((l) => l.payer === DEMO_PAYERS.client.address).every((l) => l.trust === "self_declared")).toBe(true);
  });

  it("grades long-tail pool prices by liquidity", () => {
    expect(by((l) => l.symbol === "GLOW").every((l) => l.grade === "B")).toBe(true);
    expect(by((l) => l.symbol === "MOTH").every((l) => l.grade === "D")).toBe(true);
  });

  it("user can remove lines but not re-include system exclusions", () => {
    const inc = lines.find((l) => l.included)!;
    const exc = lines.find((l) => l.exclusion === "swap")!;
    const next = applySelections(lines, { [inc.id]: { included: false }, [exc.id]: { included: true, category: "grant" } });
    expect(next.find((l) => l.id === inc.id)!.exclusion).toBe("user_excluded");
    expect(next.find((l) => l.id === exc.id)!.included).toBe(false);
  });

  it("summarises and scores", () => {
    const s = summarize(lines, "NGN", FROM, TO);
    expect(s.months.map((m) => m.month)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(s.total).toBeCloseTo(s.months.reduce((a, m) => a + m.total, 0), 2);
    expect(s.total).toBeCloseTo(Object.values(s.byTrust).reduce((a, b) => a + b, 0), 2);
    const score = confidenceScore(s);
    expect(score).toBeGreaterThan(50);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("detects a round trip in hand-built data", () => {
    const base: Omit<RawTransfer, "signature" | "timestamp" | "from" | "to"> = { mint: WSOL_MINT, amount: 2, decimals: 9, rawAmount: "2000000000", txType: "TRANSFER", source: "SYSTEM_PROGRAM" };
    const X = DEMO_PAYERS.friend.address;
    const lines = classify({
      address: EARNER,
      incoming: [{ ...base, signature: "b", timestamp: 2000, from: X, to: EARNER }],
      outgoing: [{ ...base, signature: "a", timestamp: 1000, from: EARNER, to: X }],
      ownWallets: new Set(),
      quote: () => ({ unitPrice: 100, unitPriceUsd: 100, grade: "A", source: "t", liquidityUsd: null, symbol: "SOL", name: "Solana", image: null }),
      confirmations: new Map(),
      knownPayers: new Map(),
    });
    expect(lines[0].exclusion).toBe("round_trip");
  });

  it("monthsInPeriod spans year boundaries", () => {
    expect(monthsInPeriod(Date.UTC(2025, 10, 15) / 1000, Date.UTC(2026, 1, 2) / 1000)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
});

describe("statement document", () => {
  it("canonical JSON is key-order independent", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: "z" } })).toBe('{"a":{"c":"z","d":[1,{"x":1,"y":2}]},"b":1}');
  });

  it("hash changes when any value changes, total equals sum of rounded lines", async () => {
    const lines = demoLines("THB");
    const doc = buildDocument({
      statementId: BigInt(7),
      account: EARNER,
      programId: EARNER,
      cluster: "devnet",
      earner: EARNER,
      issuer: EARNER,
      dataSource: "demo",
      from: FROM,
      to: TO,
      currency: "THB",
      lines,
      generatedAt: 1,
    });
    const sum = doc.lines.reduce((a, l) => a + Math.round(Number(l.value) * 100), 0);
    expect(doc.totals.totalMinor).toBe(String(sum));
    const h1 = await hashDocument(doc);
    const h2 = await hashDocument(JSON.parse(JSON.stringify(doc)));
    expect(h1).toBe(h2);
    const tampered = structuredClone(doc);
    tampered.lines[0].value = (Number(tampered.lines[0].value) + 1).toFixed(2);
    expect(await hashDocument(tampered)).not.toBe(h1);
  });
});

describe("helius mapping", () => {
  it("maps native + token transfers and base units", () => {
    expect(toRaw(1.5, 6)).toBe("1500000");
    expect(toRaw(25_000_000, 5)).toBe("2500000000000");
    expect(toRaw(0.000001, 6)).toBe("1");
    const m = mapHeliusTx(
      {
        signature: "s",
        timestamp: 10,
        type: "TRANSFER",
        source: "SYSTEM_PROGRAM",
        transactionError: null,
        nativeTransfers: [{ fromUserAccount: "P", toUserAccount: EARNER, amount: 2_500_000_000 }],
        tokenTransfers: [{ fromUserAccount: EARNER, toUserAccount: "Q", tokenAmount: 3, mint: "M" }],
        accountData: [{ account: "x", tokenBalanceChanges: [{ mint: "M", rawTokenAmount: { tokenAmount: "-3000", decimals: 3 } }] }],
      },
      EARNER,
    );
    expect(m.incoming[0]).toMatchObject({ amount: 2.5, rawAmount: "2500000000", mint: WSOL_MINT });
    expect(m.outgoing[0]).toMatchObject({ amount: 3, decimals: 3, rawAmount: "3000" });
  });
});

describe("rpc history mapping", async () => {
  const { PublicKey, Keypair } = await import("@solana/web3.js");
  const { mapParsedTx } = await import("../server/rpc-history");
  const k = () => Keypair.generate().publicKey;
  const payer = k(), earnerAta = k(), payerAta = k(), other = k(), squads = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const keys = [payer, payerAta, earnerAta, other, squads].map((pubkey) => ({ pubkey, signer: false, writable: true }));
  const tb = (accountIndex: number, owner: string) => ({ accountIndex, mint: USDC, owner, uiTokenAmount: { amount: "0", decimals: 6, uiAmount: 0, uiAmountString: "0" } });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tx: any = {
    blockTime: 1_750_000_000,
    slot: 1,
    meta: {
      err: null,
      fee: 5000,
      preBalances: [],
      postBalances: [],
      preTokenBalances: [tb(1, payer.toBase58()), tb(2, EARNER)],
      postTokenBalances: [tb(1, payer.toBase58()), tb(2, EARNER)],
      innerInstructions: [
        {
          index: 0,
          instructions: [
            // CPI transfer from a Squads payout: USDC payerAta -> earnerAta
            { program: "spl-token", programId: k(), parsed: { type: "transferChecked", info: { source: payerAta.toBase58(), destination: earnerAta.toBase58(), mint: USDC, authority: payer.toBase58(), tokenAmount: { amount: "2500000000", decimals: 6 } } } },
          ],
        },
      ],
    },
    transaction: {
      signatures: ["sig"],
      message: {
        accountKeys: keys,
        recentBlockhash: "x",
        instructions: [
          { program: "system", programId: k(), parsed: { type: "transfer", info: { source: payer.toBase58(), destination: EARNER, lamports: 1_500_000_000 } } },
          { program: "system", programId: k(), parsed: { type: "transfer", info: { source: EARNER, destination: other.toBase58(), lamports: 10_000 } } },
          { programId: k(), accounts: [], data: "" }, // undecoded instruction is ignored
        ],
      },
    },
  };

  it("extracts native and CPI token transfers, owners resolved from token balances", () => {
    const m = mapParsedTx(tx, "sig", EARNER);
    expect(m.incoming).toHaveLength(2);
    expect(m.incoming.find((t) => t.mint === WSOL_MINT)).toMatchObject({ amount: 1.5, from: payer.toBase58(), source: "SQUADS" });
    expect(m.incoming.find((t) => t.mint === USDC)).toMatchObject({ amount: 2500, rawAmount: "2500000000", decimals: 6, from: payer.toBase58(), to: EARNER });
    expect(m.outgoing).toHaveLength(1);
    expect(m.outgoing[0]).toMatchObject({ to: other.toBase58(), rawAmount: "10000" });
  });

  it("ignores failed transactions", () => {
    expect(mapParsedTx({ ...tx, meta: { ...tx.meta, err: { InstructionError: [0, "x"] } } }, "sig", EARNER).incoming).toHaveLength(0);
  });
});
