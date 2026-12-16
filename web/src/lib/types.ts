// Shared types for the Doxxi income engine. Used by server routes and client UI.

import type { ChainId } from "./chains";

export type Trust = "payer_confirmed" | "known_payer" | "self_declared";

/** Price quality. A = CoinGecko coin price, B/C/D = onchain pool price by liquidity depth, U = unpriced. */
export type Grade = "A" | "B" | "C" | "D" | "U";

export type Category = "salary" | "bounty" | "grant" | "freelance" | "reimbursement" | "other";

export const CATEGORIES: { id: Category; label: string; code: number }[] = [
  { id: "salary", label: "Salary / contract", code: 0 },
  { id: "bounty", label: "Bounty", code: 1 },
  { id: "grant", label: "Grant", code: 2 },
  { id: "freelance", label: "Freelance", code: 3 },
  { id: "reimbursement", label: "Reimbursement", code: 4 },
  { id: "other", label: "Other income", code: 5 },
];

export type ExclusionReason =
  | "own_wallet"
  | "swap"
  | "round_trip"
  | "dust"
  | "nft"
  | "unpriced"
  | "user_excluded";

export const EXCLUSION_LABELS: Record<ExclusionReason, string> = {
  own_wallet: "From one of your own wallets",
  swap: "Part of a swap or trade",
  round_trip: "Possible round-trip (you sent funds to this payer first)",
  dust: "Dust / likely spam (< $1)",
  nft: "NFT transfer",
  unpriced: "No reliable price found",
  user_excluded: "Excluded by you",
};

/** A token movement into the earner's wallet, as read from chain history. */
export interface RawTransfer {
  signature: string;
  timestamp: number; // unix seconds
  from: string;
  to: string;
  mint: string; // wSOL mint for native SOL; "native" for an EVM chain's native coin
  amount: number; // UI amount
  decimals: number;
  rawAmount: string; // base units, as string
  txType: string; // Helius type, e.g. TRANSFER, SWAP (EVM: TRANSFER or SWAP)
  source: string; // Helius source, e.g. SYSTEM_PROGRAM, SQUADS (EVM: SAFE for Safe multisig payouts)
}

export interface PriceQuote {
  unitPrice: number; // in target currency
  unitPriceUsd: number | null;
  grade: Grade;
  source: string; // human readable, e.g. "CoinGecko coin price" / "GeckoTerminal pool <addr>"
  liquidityUsd: number | null;
  symbol: string;
  name: string;
  image: string | null;
}

export interface IncomeLine {
  id: string; // `${signature}:${index}` — stable key for user selections
  signature: string;
  timestamp: number;
  payer: string;
  payerLabel: string | null;
  mint: string;
  symbol: string;
  tokenName: string;
  image: string | null;
  amount: number;
  decimals: number;
  rawAmount: string;
  unitPrice: number;
  value: number; // in statement currency
  valueUsd: number | null;
  grade: Grade;
  priceSource: string;
  liquidityUsd: number | null;
  trust: Trust;
  confirmation: string | null; // confirmation account address
  category: Category;
  included: boolean;
  exclusion: ExclusionReason | null;
}

export interface IncomeSummary {
  currency: string;
  total: number;
  monthlyAverage: number;
  months: { month: string; total: number; count: number }[];
  byTrust: Record<Trust, number>;
  byCategory: Partial<Record<Category, number>>;
  payerCount: number;
  lineCount: number;
  confirmedCount: number;
  excludedCount: number;
  gradeMix: Record<Grade, number>;
}

export interface ScanResult {
  chain: ChainId;
  address: string;
  from: number;
  to: number;
  currency: string;
  dataSource: "live" | "demo";
  lines: IncomeLine[];
  summary: IncomeSummary;
  warnings: string[];
}

export interface StatementLine {
  signature: string;
  timestamp: number;
  payer: string;
  payerLabel: string | null;
  mint: string;
  symbol: string;
  amount: string;
  unitPrice: string;
  value: string;
  grade: Grade;
  priceSource: string;
  trust: Trust;
  confirmation: string | null;
  category: Category;
}

/** The canonical statement document. Its SHA-256 (canonical JSON) is anchored onchain. */
export interface StatementDocument {
  version: 1;
  statementId: string; // u64 as decimal string
  account: string; // statement PDA
  programId: string;
  cluster: string;
  earner: string;
  issuer: string;
  /**
   * Present only when the income wallet is on an EVM chain. `earner` is then the Solana wallet that signed the
   * statement, and `ownershipSignature` is the EVM wallet's personal_sign over `ownershipMessage`.
   */
  subject?: StatementSubject;
  dataSource: "live" | "demo";
  period: { start: number; end: number };
  currency: string;
  generatedAt: number;
  lines: StatementLine[];
  totals: {
    total: string;
    totalMinor: string;
    monthlyAverage: string;
    byTrust: Record<Trust, string>;
    byCategory: Partial<Record<Category, string>>;
    months: { month: string; total: string; count: number }[];
    payerCount: number;
    lineCount: number;
    confirmedCount: number;
  };
  methodology: string;
  /**
   * "report": a paid third-party wallet report. Anyone can buy one for any wallet, so the wallet's owner did not
   * sign it and nothing is written onchain; `account` is then a random report id, `earner` the wallet reported on
   * (on `chain`), and the Doxxi issuer key signs the document hash instead. Absent on statements.
   */
  kind?: "report";
  /** Reports only: the chain of the wallet in `earner`. */
  chain?: ChainId;
}

export interface StatementSubject {
  chain: ChainId;
  address: string;
  ownershipMessage: string;
  ownershipSignature: string;
}

export interface StoredStatement {
  document: StatementDocument;
  hash: string; // hex sha256
  status: "draft" | "anchored" | "demo";
  txSignature: string | null;
  createdAt: number;
}

/** A paid third-party wallet report (see StatementDocument.kind). */
export interface StoredReport {
  document: StatementDocument;
  hash: string; // hex sha256 of the canonical document
  /** Ed25519 signature by the Doxxi issuer key over the 32 hash bytes, base58. */
  issuerSignature: string;
  payment: { signature: string; asset: "USDC" | "SOL"; payer: string } | null;
  via: "payment" | "api_key" | "demo";
  createdAt: number;
}
