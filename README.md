# [Doxxi](https://web-coral-theta-durpdiuw6o.vercel.app/) — proof of income for people paid onchain

People who earn in USDC, SOL and long-tail tokens can't prove their income to a landlord, bank, visa office or loan app. Doxxi turns a wallet's history into an **income statement in local currency** (NGN, INR, THB, PHP, …), with every payment valued **at the moment it arrived**, and anchors the statement's fingerprint on Solana so anyone can check it.

Income can come from **Solana, Ethereum, Base, Arbitrum, Optimism or Polygon**. For an EVM wallet, the earner proves ownership with a signed message, and a Solana wallet signs the onchain statement.

Built for the **Long Tail** hackathon (CoinGecko API × Superteam). Track: Consumer Apps.

How to run and deploy: [RUNNING.md](RUNNING.md). Full technical documentation with diagrams: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

## What's in the box

| Part | Where | What it does |
|---|---|---|
| Solana program (Anchor) | `programs/doxxi` | `issue_statement` (co-signed by earner + Doxxi issuer, stores SHA-256 of the statement), `revoke_statement`, `confirm_payment` (a payer attests a transfer was payment for work; PDA seeded by payer so nobody else can fake it) |
| Income engine | `web/src/lib` | Wallet history (any Solana RPC or Helius; EVM chains via Alchemy or Blockscout, `lib/server/evm-history.ts`) → classification (own wallets, swaps, NFTs, dust, round-trips excluded) → trust level → CoinGecko pricing → canonical statement + hash |
| Web app | `web/src/app` | Landing, statement builder (`/app`), public checker (`/verify`), payer confirmations (`/confirm`), API docs (`/developers`) |
| Paid verification API | `web/src/app/api/v1/verify/*` | `threshold` ($0.10) and `income` ($0.25), paid per call in USDC over HTTP 402 or with an API key |
| MCP server | `web/src/app/api/mcp` | Same checks as tools for AI agents |
| PDF | `web/src/lib/server/pdf.ts` | Statement PDF with QR code to the verify page |

### How CoinGecko is used (the core of the product)

- **Listed coins** (SOL, USDC, JUP, BONK, …): `/coins/solana/contract/{mint}` → `/coins/{id}/market_chart/range?vs_currency=<ngn|inr|thb…>`. Price is read at the payment's timestamp, directly in the statement currency. Grade **A**.
- **Long-tail tokens** (not listed): `/onchain/networks/solana/tokens/{mint}/pools` → deepest pool → `/onchain/.../pools/{pool}/ohlcv/hour|day?token={mint}` in USD, converted to local currency with the USDC→fiat rate at the same moment. Graded **B / C / D** by pool liquidity (≥$50k / $5k–50k / <$5k), so a verifier can see when a value rests on a thin pool.
- Token names/logos from `/onchain/networks/solana/tokens/{mint}`.
- **EVM chains** use the same calls with that chain's platform and network (`/coins/base/contract/{address}`, `/onchain/networks/base/...`; ids in `web/src/lib/chains.ts`). Native ETH and POL map straight to CoinGecko coin ids.

### How Solana is used

- Income history is read from **mainnet** (where people are paid).
- Statements and payer confirmations are accounts of the Doxxi program (devnet for the hackathon). The statement account stores earner, issuer, period, currency, total, line counts and the document hash; changing one digit of the PDF/JSON breaks the match.
- API payments are USDC transfers carrying a Solana Pay reference key.

### Trust levels

`payer_confirmed` (payer signed `confirm_payment`) › `known_payer` (registry in `web/src/data/known-payers.json`, plus Squads and Safe multisigs) › `self_declared`. Confidence score = 60% trust mix + 20% price quality + 20% month-to-month consistency (`web/src/lib/score.ts`).

## Run it locally

```bash
cd web
npm install
cp .env.example .env.local      # optional: works on demo data with no keys
npm run dev                     # http://localhost:3000 → "Try it with demo data"
npm test                        # 19 unit tests (codec, classification, pricing, hashing, 402 tokens)
```

With `COINGECKO_API_KEY` set, any mainnet wallet can be scanned for real. Wallet history comes from `MAINNET_RPC_URL` (defaults to the public mainnet RPC, which works but is rate limited; a free Alchemy or QuickNode URL is much faster). Doxxi reads signatures for the wallet **and its token accounts** (incoming SPL transfers only reference the token account), then parses system, SPL and Token-2022 transfers including CPI payouts. `HELIUS_API_KEY` is optional.

## Deploy

1. **Program (devnet)**
   ```bash
   anchor keys sync          # generates your program id, updates declare_id! and Anchor.toml
   anchor build && anchor deploy --provider.cluster devnet
   cd web && npx tsx scripts/keygen.ts                    # issuer key → DOXXI_ISSUER_SECRET
   NEXT_PUBLIC_DOXXI_PROGRAM_ID=<id> DOXXI_ISSUER_SECRET=<secret> npx tsx scripts/init-config.ts
   ```
   Then put the new program id in `NEXT_PUBLIC_DOXXI_PROGRAM_ID`.
2. **Web (Vercel)**: root directory `web`, set the variables from `.env.example`. Upstash Redis is required on Vercel (serverless has no persistent disk). Create the treasury's devnet USDC token account (mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`).

## API for agents

```
POST /api/v1/verify/threshold   { wallet, currency, monthlyMin, months, minTrust }   $0.10
POST /api/v1/verify/income      { address, from, to, currency, detail }              $0.25
GET  /api/v1/statements/{account}                                                    free
POST /api/mcp                   MCP tools: verify_statement, check_income_threshold, income_report
```

No key → `402` with x402-shaped requirements (scheme `solana-pay-reference`). Pay the USDC with the reference key attached, retry with `X-PAYMENT`. `npm run agent:demo -- <wallet>` runs a full paying agent (`web/examples/agent-client.ts`). Add `"demo": true` to test for free. Spec: `/api/v1/openapi.json`, `/llms.txt`.

## 3-minute demo script

1. Landing (15s): the problem — "six months of payslips, please".
2. `/app` → paste a real wallet (live) or demo (45s): monthly bars, trust split, long-tail token priced from its pool (grade B), the "left out" list showing swap / own wallet / round-trip.
3. Sign and issue (30s): Phantom on devnet, stamp lands, open the statement.
4. `/verify` (30s): checks all green; download the JSON, change one number, upload it → "This statement has been changed."
5. `/confirm` (20s): a payer confirms a bounty; rescan shows it as payer-confirmed.
6. Agents (40s): `npm run agent:demo` → 402 → USDC payment → pass/fail answer; show MCP tool list.

## Known limits

- The Anchor program compiles and its discriminators are checked against the TypeScript codec, but it has not been built for SBF or run against a validator in this environment — run `anchor build` + a devnet issue/confirm before recording.
- The RPC history reader and CoinGecko calls were not exercised live here (no network access to them); the transaction parser is unit-tested against fixtures. Test a real wallet once your key is in.
- On the public RPC, a busy wallet (hundreds of token accounts or 1,000+ transactions) can take 20–60s and is capped at 150 token accounts / 1,500 transactions, with a warning shown.
- Confirmations live on devnet while payments are on mainnet; on mainnet both would be on the same cluster.
