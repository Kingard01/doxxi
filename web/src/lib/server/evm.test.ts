import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { recoverMessageAddress } from "viem";
import { classify } from "../classify";
import { addressUrl, normalizeAddress, ownershipMessage, txUrl } from "../chains";
import { alchemyToItems, mapEvmItems, type EvmItems } from "./evm-history";

const ME = "0x1111111111111111111111111111111111111111";
const SAFE = "0x2222222222222222222222222222222222222222";
const DEX = "0x3333333333333333333333333333333333333333";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const T = "2026-11-02T10:00:00.000000Z";

const items = (p: Partial<EvmItems>): EvmItems => ({ tokenTransfers: [], transactions: [], internal: [], ...p });

describe("mapEvmItems", () => {
  it("reads an ERC-20 payout from a Safe, with either Blockscout field naming", () => {
    const { incoming, outgoing } = mapEvmItems(ME, "base", items({
      tokenTransfers: [
        {
          // current Blockscout naming
          from: { hash: SAFE, implementations: [{ name: "SafeL2" }] },
          to: { hash: ME },
          log_index: 7,
          method: "0x6a761202",
          timestamp: T,
          token: { address_hash: USDC.toUpperCase().replace("0X", "0x"), decimals: "6", type: "ERC-20" },
          total: { decimals: "6", value: "2500000000" },
          transaction_hash: "0xAA",
        },
        {
          // older naming, plus a scam token that must be dropped
          from: { hash: DEX },
          to: { hash: ME },
          log_index: 1,
          timestamp: T,
          token: { address: "0x4444444444444444444444444444444444444444", decimals: "18", reputation: "scam" },
          total: { value: "1" },
          tx_hash: "0xbb",
        },
      ],
    }));
    expect(outgoing).toHaveLength(0);
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({
      signature: "0xaa:7",
      from: SAFE,
      to: ME,
      mint: USDC,
      amount: 2500,
      decimals: 6,
      rawAmount: "2500000000",
      txType: "TRANSFER",
      source: "SAFE",
      timestamp: Date.parse(T) / 1000,
    });

    const lines = classify({
      address: ME,
      incoming,
      outgoing,
      ownWallets: new Set(),
      quote: () => ({ unitPrice: 1, unitPriceUsd: 1, grade: "A", source: "test", liquidityUsd: null, symbol: "USDC", name: "USD Coin", image: null }),
      confirmations: new Map(),
      knownPayers: new Map(),
    });
    expect(lines[0]).toMatchObject({ trust: "known_payer", payerLabel: "Safe multisig", included: true, value: 2500 });
  });

  it("marks a transfer in as a swap when the wallet also sends something in the same transaction", () => {
    const { incoming, outgoing } = mapEvmItems(ME, "ethereum", items({
      tokenTransfers: [
        { from: { hash: DEX }, to: { hash: ME }, log_index: 3, timestamp: T, token: { address_hash: USDC, decimals: "6" }, total: { value: "1000000" }, transaction_hash: "0xcc" },
      ],
      transactions: [{ hash: "0xcc", from: { hash: ME }, to: { hash: DEX }, value: "500000000000000000", status: "ok", timestamp: T, method: "0x12345678" }],
    }));
    expect(incoming).toHaveLength(1);
    expect(incoming[0].txType).toBe("SWAP");
    expect(outgoing).toEqual([expect.objectContaining({ signature: "0xcc:tx", mint: "native", amount: 0.5, to: DEX })]);
  });

  it("reads native coin from transactions and internal calls, skipping failures and duplicates", () => {
    const { incoming } = mapEvmItems(ME, "polygon", items({
      transactions: [
        { hash: "0xd1", from: { hash: DEX }, to: { hash: ME }, value: "2000000000000000000", status: "ok", timestamp: T },
        { hash: "0xd2", from: { hash: DEX }, to: { hash: ME }, value: "1000000000000000000", status: "error", timestamp: T },
      ],
      internal: [
        // repeats the top-level call of 0xd1: not counted twice
        { transaction_hash: "0xd1", index: 0, from: { hash: DEX }, to: { hash: ME }, value: "2000000000000000000", success: true, timestamp: T },
        { transaction_hash: "0xd3", index: 2, from: { hash: SAFE, name: "GnosisSafeProxy" }, to: { hash: ME }, value: "3000000000000000000", success: true, timestamp: T },
        { transaction_hash: "0xd4", index: 1, from: { hash: DEX }, to: { hash: ME }, value: "1", success: false, timestamp: T },
      ],
    }));
    expect(incoming.map((t) => [t.signature, t.amount, t.source])).toEqual([
      ["0xd1:tx", 2, "EVM"],
      ["0xd3:i2", 3, "SAFE"],
    ]);
  });
});

describe("chains", () => {
  it("normalises addresses per chain and builds explorer links", () => {
    expect(normalizeAddress("base", "0xABCDEFabcdef0000000000000000000000000001")).toBe("0xabcdefabcdef0000000000000000000000000001");
    expect(normalizeAddress("solana", "0xABCDEFabcdef0000000000000000000000000001")).toBeNull();
    expect(normalizeAddress("base", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin")).toBeNull();
    expect(txUrl("base", "0xabc:12")).toBe("https://basescan.org/tx/0xabc");
    expect(addressUrl("polygon", ME)).toBe(`https://polygonscan.com/address/${ME}`);
  });

  it("an ownership signature recovers to the EVM wallet and names the Solana signer", async () => {
    const account = privateKeyToAccount(`0x${"11".repeat(32)}`);
    const solSigner = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    const message = ownershipMessage(account.address, solSigner);
    expect(message).toContain(account.address.toLowerCase());
    expect(message).toContain(solSigner);
    const signature = await account.signMessage({ message });
    expect((await recoverMessageAddress({ message, signature })).toLowerCase()).toBe(account.address.toLowerCase());
    // A signature for a different Solana signer must not verify.
    const other = ownershipMessage(account.address, "11111111111111111111111111111111");
    expect((await recoverMessageAddress({ message: other, signature })).toLowerCase()).not.toBe(account.address.toLowerCase());
  });
});

describe("alchemyToItems", () => {
  it("maps Alchemy asset transfers onto the same pipeline and drops duplicates from the two queries", () => {
    const usdc = {
      uniqueId: "0xee:log:0x1b",
      hash: "0xee",
      from: SAFE,
      to: ME,
      category: "erc20",
      rawContract: { value: "0x5f5e100", address: USDC, decimal: "0x6" },
      metadata: { blockTimestamp: "2026-11-02T10:00:00.000Z" },
    };
    const eth = { uniqueId: "0xff:external", hash: "0xff", from: DEX, to: ME, category: "external", rawContract: { value: "0xde0b6b3a7640000", address: null, decimal: "0x12" }, metadata: { blockTimestamp: "2026-11-03T10:00:00.000Z" } };
    const { incoming } = mapEvmItems(ME, "base", alchemyToItems([usdc, eth, usdc]));
    expect(incoming.map((t) => [t.signature, t.mint, t.amount])).toEqual([
      ["0xee:27", USDC, 100],
      ["0xff:tx", "native", 1],
    ]);
  });
});
