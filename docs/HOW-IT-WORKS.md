# Doxxi — How Everything Works

*As of 5 December 2026*

> Doxxi turns a Solana wallet's payment history into an income statement in the earner's own currency, and records its fingerprint on Solana so anyone can check it hasn't been edited. Built for the **Long Tail** hackathon (CoinGecko API × Superteam), Consumer Apps track.

## Contents

1. [Overview](#1-overview)
2. [System architecture](#2-system-architecture)
3. [Earner flow: from wallet to anchored statement](#3-earner-flow-from-wallet-to-anchored-statement)
4. [Income engine: reading, filtering and labelling payments](#4-income-engine-reading-filtering-and-labelling-payments)
5. [Pricing with CoinGecko](#5-pricing-with-coingecko)
6. [The statement document and its fingerprint](#6-the-statement-document-and-its-fingerprint)
7. [The Solana program](#7-the-solana-program)
8. [Verification: how a landlord checks a statement](#8-verification-how-a-landlord-checks-a-statement)
9. [Payer confirmations](#9-payer-confirmations)
10. [Paid API and AI agents](#10-paid-api-and-ai-agents)
11. [Security and trust model](#11-security-and-trust-model)
12. [Configuration, deployment and operations](#12-configuration-deployment-and-operations)
13. [Business model, roadmap and known limits](#13-business-model-roadmap-and-known-limits)

---

## 1. Overview

**The problem.** Bounty hunters, DAO contributors, freelancers and grant recipients are paid in USDC, SOL and long-tail tokens. Landlords, banks, loan apps, visa offices and tax offices ask them for payslips or bank statements. A wallet explorer link answers none of those requests: it is in the wrong currency, mixes income with trades and transfers, and proves nothing about who paid or why.

**What Doxxi produces.** A statement listing every payment received in a period, each valued in local currency (NGN, INR, THB, PHP and 12 others) at the hour it arrived. Each line carries a **trust level** (did the payer confirm it?) and a **price grade** (how reliable is the price?). The statement is co-signed by the earner and by Doxxi, and its SHA-256 fingerprint is written to a Solana account. The PDF carries a QR code to a public page that re-checks it against the chain.

**Who uses it**

| User | What they do | Cost |
| --- | --- | --- |
| Earner | Scans a wallet, reviews the income lines, signs and shares a statement | Free in beta, plus the Solana fee and about 0.002 SOL rent |
| Verifier (landlord, bank, visa officer) | Opens the link or QR and sees whether the statement is genuine | Free |
| Payer (DAO, company, client) | Confirms onchain that a transfer was payment for work | About 0.0022 SOL rent per confirmation |
| Software and AI agents (lenders, rental platforms) | Ask the API whether a wallet earns enough, steadily | $0.10 or $0.25 USDC per call, or an API key |

**In one paragraph.** The web app reads the wallet's transfers from a Solana RPC, drops what isn't income (own wallets, swaps, NFTs, dust, round-trips), prices each remaining payment with CoinGecko — listed coins from coin history, everything else from its deepest onchain DEX pool — and shows the earner the result. When the earner issues a statement, the server re-does the scan, builds a canonical JSON document, hashes it, and returns a transaction already signed by the Doxxi issuer key. The earner's wallet signs and sends it; the Doxxi program stores the hash. Verification recomputes the hash and compares it with the chain.

---

## 2. System architecture

Doxxi is one Next.js application (pages and API routes together, deployable to Vercel) plus one Anchor program on Solana. All business logic lives in a shared TypeScript engine under `web/src/lib`, used by both the web pages and the API.

<img src="images/architecture.png" alt="Doxxi architecture: users, the Next.js app, and the services it calls" width="100%">

All four kinds of user reach Doxxi through the same app. The earner's and payer's wallets also sign transactions in the browser and send them straight to the Doxxi program; the server never holds a user's key.

### External dependencies

| Service | Used for | Required? |
| --- | --- | --- |
| Solana mainnet RPC (`MAINNET_RPC_URL`) | Reading the earner's wallet history | Yes; defaults to the public endpoint |
| Helius (`HELIUS_API_KEY`) | Faster wallet history, replaces the RPC reader when set | No |
| CoinGecko API (`COINGECKO_API_KEY`) | Coin price history in any fiat; onchain pool OHLCV for long-tail tokens | Yes, for live data |
| Solana devnet RPC (`RPC_URL`) | Statements, payer confirmations, API payments | Yes |
| Upstash Redis | Stored statements, caches, rate limits, payment replay protection | Yes on Vercel; local dev uses `.data/` files |

### Repository layout

| Path | Contents |
| --- | --- |
| `programs/doxxi/src/lib.rs` | Anchor program: config, statements, payer confirmations |
| `web/src/lib/classify.ts` | Exclusion rules, trust levels, monthly summary |
| `web/src/lib/pricing-core.ts` | Price lookup at a timestamp, liquidity grades |
| `web/src/lib/statement.ts` | Canonical JSON, SHA-256, statement document builder |
| `web/src/lib/program.ts` | Hand-written codec for the program's instructions and accounts |
| `web/src/lib/score.ts` | Confidence score |
| `web/src/lib/server/rpc-history.ts` | Wallet history from any Solana RPC |
| `web/src/lib/server/helius.ts` | Wallet history from Helius (optional) |
| `web/src/lib/server/coingecko.ts`, `pricing.ts` | CoinGecko client and pricer |
| `web/src/lib/server/scan.ts` | Orchestrates history → confirmations → pricing → classification |
| `web/src/lib/server/statements.ts` | Create, finalise and verify statements |
| `web/src/lib/server/payments.ts` | HTTP 402 pay-per-call and API keys |
| `web/src/lib/server/pdf.ts` | Statement PDF with QR code |
| `web/src/lib/server/demo.ts` | Synthetic demo wallet and fixture prices |
| `web/src/app/api/v1/*` | REST API routes |
| `web/src/app/api/mcp/route.ts` | MCP server for AI agents |
| `web/src/app/{app,verify,confirm,developers}` | Earner, verifier, payer and developer pages |
| `web/examples/agent-client.ts` | A paying agent, end to end |
| `web/scripts/` | Issuer key generation, one-time program config |

---

## 3. Earner flow: from wallet to anchored statement

An earner goes from a wallet address to a shareable, onchain-anchored statement in one page (`/app`), with one wallet signature at the end. Nothing is written onchain until that signature.

<img src="images/earner-flow.png" alt="Earner flow: preview, then issue with one signature" width="100%">

The server prices everything twice — once for the preview, once before co-signing — so the browser can never change a value.

1. **Choose inputs.** Paste any Solana address or connect a wallet; pick 3, 6 or 12 months; pick a currency; optionally add other wallets the earner owns so transfers between them are excluded. A demo toggle switches to a synthetic history.
2. **Preview (free, no wallet needed).** The page calls `POST /api/v1/scan`. The server reads history, looks up payer confirmations, prices each transfer and classifies it. The response holds every incoming line with its value, grade, trust level and exclusion reason, plus a summary.
3. **Review.** The earner sees the total, monthly bars, the trust split and a confidence score. They can untick lines that weren't pay and set a category (salary, bounty, grant, freelance, reimbursement, other). System exclusions cannot be overridden; a line the earner removed can be added back.
4. **Build.** "Sign and issue statement" calls `POST /api/v1/statements` with the inputs and the earner's selections. The server re-scans and re-prices instead of trusting values from the browser, applies the selections, picks a random 64-bit statement id, derives the statement account address, builds the canonical document and hashes it.
5. **Co-sign.** The server builds the `issue_statement` transaction, signs it with the Doxxi issuer key, and returns it base64-encoded with the document. The draft is stored for 7 days.
6. **Sign and send.** The earner's wallet signs (`signTransaction`, falling back to `sendTransaction`) and the page sends it to devnet and waits for confirmation. Only the owner of the scanned wallet can sign, because the program requires the earner as a signer.
7. **Finalise.** The page calls `POST /api/v1/statements/{account}/finalize` with the transaction signature, retrying up to five times while the RPC catches up. The server reads the onchain account, checks its hash equals the stored document's, and marks the statement anchored.
8. **Share.** The earner gets the verify link (`/verify/{account}`), the PDF (`/api/v1/statements/{account}/pdf`) and the JSON document.

If the server has no issuer key configured, step 5 is skipped and the statement is saved as a demo statement that is not anchored; everything else works.

---

## 4. Income engine: reading, filtering and labelling payments

The engine turns raw transfers into income lines in four stages: read history, look up payer confirmations, price, classify. `scan.ts` runs them in that order; the result is the same object the page renders and the API summarises.

**Pipeline:** read history → look up payer confirmations → price → classify → summarise.

### Reading wallet history

Income data always comes from Solana **mainnet**, where people are paid. Two readers produce the same `RawTransfer` records (signature, time, from, to, mint, amount, decimals, raw amount, type, source).

**RPC reader (default, `rpc-history.ts`).** An incoming SPL token transfer lists the wallet's token account, not the wallet itself, so looking up only the wallet misses most USDC income. The reader therefore:

1. Lists the wallet's current SPL and Token-2022 token accounts, and adds the associated token accounts of USDC, USDT, JUP, BONK and WIF, which keep their history even if closed.
2. Calls `getSignaturesForAddress` for the wallet (up to 10 pages of 1,000) and each token account (up to 3 pages), keeping successful signatures inside the period and removing duplicates.
3. Fetches parsed transactions in batches of 20, three batches at a time, falling back to one-by-one if the RPC rejects batch calls; each call retries with exponential backoff.
4. Extracts transfers from top-level and inner (CPI) instructions: system `transfer` and `transferWithSeed` (native SOL), and SPL / Token-2022 `transfer` and `transferChecked`. Token account owners come from the transaction's pre/post token balances.
5. Marks a transfer's source as `SQUADS` when the Squads v3 or v4 program is in the transaction.

Limits: 150 token accounts and 1,500 transactions per scan, most recent first; beyond that the scan is marked truncated and the earner sees a warning. Results are cached for 10 minutes per wallet and period, so issuing right after a preview doesn't re-read the chain.

**Helius reader (optional, `helius.ts`).** When `HELIUS_API_KEY` is set, the enhanced transactions API is used instead: up to 40 pages of 100, with native and token transfers and Helius's own transaction type (for example `SWAP`) and source.

### Exclusion rules

Every incoming transfer becomes a line. Rules are applied in this order and the first match wins; an excluded line stays visible under "what was left out" with its reason.

| Order | Rule | Excluded when |
| --- | --- | --- |
| 1 | NFT | decimals = 0 and amount = 1 |
| 2 | Own wallet | the sender is one of the wallets the earner declared |
| 3 | Swap | the transaction type is SWAP, BUY, SELL, ADD_LIQUIDITY or WITHDRAW_LIQUIDITY, or the earner also sent funds in the same transaction |
| 4 | Unpriced | no reliable price at that time (see Pricing) |
| 5 | Dust | worth less than $1 |
| 6 | Round-trip | in the 14 days before, the earner sent the same counterparty at least 50% of this value in USD, or 50% of this amount in the same token |
| — | Removed by earner | the earner unticked it during review (reversible) |

### Trust levels

Each included line gets one trust level. It never changes the value, only how much weight a verifier can put on it.

| Trust level | Assigned when | What it proves |
| --- | --- | --- |
| Payer confirmed | An onchain `PaymentConfirmation` exists for this signature, created by this sender, for this earner, mint and amount (within 0.5%) | The paying wallet itself attested the transfer was payment for work |
| Known payer | The sender is in `known-payers.json`, or the transfer came through a Squads multisig | The money came from a recognised treasury, payroll program or multisig |
| Self-declared | Neither of the above | A real transfer the earner vouches for |

A payer confirmation also sets the line's category to the one the payer chose.

### Summary

`summarize()` adds up the included lines: total, monthly average (total divided by the period length in months, at least 1), per-month totals for every calendar month in the period, totals by trust level, by category and by price grade, the number of distinct payers, and counts of included, confirmed and excluded lines.

---

## 5. Pricing with CoinGecko

Every payment is valued in the statement currency at the moment it arrived, using one of two CoinGecko data families. Listed coins take the coin price directly in local currency; everything else takes its deepest DEX pool's USD price, converted to local currency at the same moment.

<img src="images/pricing.png" alt="Pricing decision: listed coins vs deepest DEX pool, grades A to U" width="100%">

A listed coin with no price point near the payment also ends as grade U.

### Which tokens get priced

The scan counts how often each mint appears (incoming and outgoing), skips NFTs, and prices the 60 most frequent. Rarer tokens, nearly always spam airdrops, stay unpriced and are excluded, with a warning saying how many were skipped. Up to 6 mints are priced in parallel.

### Path 1: listed coins (grade A)

1. SOL (wrapped SOL mint), USDC and USDT map straight to their CoinGecko ids. Other mints are looked up with `GET /coins/solana/contract/{mint}`.
2. `GET /coins/{id}/market_chart/range?vs_currency={ngn|inr|thb…}&from&to` returns the price series directly in the statement currency. The window is padded by 2 days before and 1 day after and rounded to the hour, so repeated scans share a cache entry.

### Path 2: long-tail tokens (grades B, C, D)

Used when a mint isn't listed or has no history.

1. `GET /onchain/networks/solana/tokens/{mint}/pools` — Doxxi takes the pool with the largest USD reserve.
2. `GET /onchain/networks/solana/pools/{pool}/ohlcv/{hour|day}?token={mint}&currency=usd&limit=1000&before_timestamp=…` — hourly candles for periods up to 40 days, daily otherwise, paging back up to 6 times. The candle close is the price.
3. `GET /onchain/networks/solana/tokens/{mint}` supplies the symbol, name and logo.
4. The USD price is converted with the USDC price in the statement currency at the same moment (from `/coins/usd-coin/market_chart/range`), which tracks the dollar exchange rate. For USD statements the rate is 1.

**Value in local currency = amount × USD price at that moment × USDC-to-local rate at that moment.**

### Price at a moment

`priceAt()` binary-searches the series for the point closest to the payment's timestamp. If the nearest point is more than 2 days away, or the price is not positive, the payment counts as unpriced instead of using a stale number.

### Price grades

| Grade | Source | Meaning for a verifier |
| --- | --- | --- |
| A | CoinGecko coin price | Aggregated market price; most reliable |
| B | Onchain pool, liquidity ≥ $50k | Reliable for typical payment sizes |
| C | Onchain pool, liquidity $5k–$50k | Usable, but the pool could be moved |
| D | Onchain pool, liquidity < $5k | Easy to manipulate; treat with caution |
| U | None | Excluded from totals |

Pool liquidity is the pool's reserve today, not at the time of payment; the grade says how much the price can be trusted, not how much could be sold.

### Caching

| Data | Cached for |
| --- | --- |
| Mint → coin id, onchain token info | 24 hours |
| Deepest pool per mint | 6 hours |
| Coin and pool price series | 1 hour |

Requests retry up to 4 times with backoff on HTTP 429 and 5xx. The client works with an Analyst/Pro key (`pro-api.coingecko.com`, header `x-cg-pro-api-key`) or a Demo key (`COINGECKO_PLAN=demo`, `api.coingecko.com`).

---

## 6. The statement document and its fingerprint

A statement is one JSON document. Its SHA-256 hash, taken over a canonical encoding, is the only thing stored onchain, so changing any character of the document — one digit of one value — breaks the match. The full document lives in Doxxi's store and inside every download.

### Fields

| Field | Contents |
| --- | --- |
| `version` | Always 1 |
| `statementId` | Random unsigned 64-bit integer, as a decimal string |
| `account` | The statement's onchain account (program-derived address) |
| `programId`, `cluster` | Which program and network anchor it |
| `earner`, `issuer` | The earner's wallet and the Doxxi issuer public key |
| `dataSource` | `live` or `demo` |
| `period` | Start and end, unix seconds |
| `currency` | ISO 4217 code, for example `NGN` |
| `generatedAt` | Unix seconds |
| `lines[]` | Per payment: signature, timestamp, payer, payer label, mint, symbol, amount, unit price (8 significant digits), value (2 decimals), grade, price source, trust, confirmation account, category |
| `totals` | Total, total in minor units (×100), monthly average, totals by trust, by category and by month, payer count, line count, confirmed count |
| `methodology` | Plain-language description of the rules used |

### Canonical encoding and hash

1. Object keys are sorted alphabetically at every level; undefined values are dropped; arrays keep their order; no whitespace.
2. The resulting UTF-8 string is hashed with SHA-256 (Web Crypto, so the same code runs on the server and in the browser).
3. The 32-byte hash is written to the statement account as `doc_hash` and shown as hex on the verify page and the PDF.

Anyone can reproduce the hash without Doxxi: download the JSON (`?format=document`), sort keys, hash, and compare with the account on Solana Explorer.

### Totals rule

Each line value is rounded to 2 decimals first; the total is the sum of those rounded values. A reader who adds up the PDF's lines gets exactly the printed total, and the same number in minor units (`total_minor`) is stored onchain.

### Storage and lifecycle

**Lifecycle:** `draft` → `anchored` → optionally `revoked` by the earner. Drafts expire after 7 days; `demo` statements are never anchored.

| Status | Meaning | Kept |
| --- | --- | --- |
| `draft` | Built and co-signed by the issuer, not yet sent by the earner | 7 days |
| `anchored` | Onchain account found and its hash matched | Indefinitely |
| `demo` | Created on a server without an issuer key; never anchored | Indefinitely |

Statements are stored under `stmt:<account>` in Upstash Redis (or `.data/` files locally). The store is a convenience, not a source of trust: verification always re-reads the chain, and an uploaded copy can be checked without the store at all.

### Outputs

- **Verify page** `/verify/{account}` — verdict, the statement rendered as a pay stub, each check, the onchain record.
- **PDF** `/api/v1/statements/{account}/pdf` — A4, the same palette as the site, a stamp showing the verdict, totals, trust bar, monthly grid, every line, a QR code to the verify page, the hash and the methodology. Standard PDF fonts can't show ₦ or ฿, so amounts print as `NGN 1,234.00`.
- **JSON** `/api/v1/statements/{account}?format=document` — exactly the bytes the hash covers, after canonical encoding.

---

## 7. The Solana program

The Doxxi program (Anchor 0.31, `programs/doxxi`) stores three kinds of account and exposes five instructions. A statement needs two signatures — the earner, who owns it, and the Doxxi issuer, who vouches that the valuation came from chain data and CoinGecko rather than being typed in. During the hackathon it runs on devnet, program id `8gz1ZNjvACSnVn1zJbQPgYFx7mqhUKnbjBz7SunGoTDz` (replaced by your own after `anchor keys sync`).

<img src="images/program-accounts.png" alt="Program accounts and who signs what" width="100%">

Verification reads the Statement account; scans read PaymentConfirmation accounts. Neither can be created without the right signer.

### Accounts

| Account | Address seeds | Size | Rent | Holds |
| --- | --- | --- | --- | --- |
| `Config` | `"config"` | 73 bytes | ≈ 0.0014 SOL, once | Admin key, current issuer key |
| `Statement` | `"statement"`, earner, statement id (u64 little-endian) | 153 bytes | ≈ 0.002 SOL, paid by the earner | Earner, issuer, id, period start/end, currency (3 bytes), total in minor units, line count, confirmed count, document hash (32 bytes), created at, revoked flag |
| `PaymentConfirmation` | `"confirmation"`, payer, first 32 bytes of the transaction signature | 186 bytes | ≈ 0.0022 SOL, paid by the payer | Payer, earner, full 64-byte signature, mint, raw amount, category, confirmed at |

### Instructions

| Instruction | Signers | What it does | Checks |
| --- | --- | --- | --- |
| `initialize_config(issuer)` | Admin | Creates `Config` | Admin must be the program's upgrade authority (read from its ProgramData account) |
| `set_issuer(issuer)` | Admin | Rotates the issuer key, e.g. after a leak | Admin matches `Config.admin` |
| `issue_statement(args)` | Earner (pays), issuer | Creates a `Statement` | Issuer equals `Config.issuer`; period end after start; currency is 3 uppercase letters; confirmed count ≤ line count; hash not all zeros; account must not already exist |
| `revoke_statement()` | Earner | Sets `revoked = true` | Signer is the statement's earner; not already revoked |
| `confirm_payment(args)` | Payer (pays) | Creates a `PaymentConfirmation` | Category 0–5; amount > 0; payer is not the earner |

Every state change emits an event (`IssuerUpdated`, `StatementIssued`, `StatementRevoked`, `PaymentConfirmed`) that indexers can follow.

### Errors

`InvalidPeriod`, `InvalidCurrency`, `InvalidCounts`, `InvalidHash`, `WrongIssuer`, `Unauthorized`, `AlreadyRevoked`, `InvalidCategory`, `InvalidAmount`, `SelfPayment`.

### Client codec

The web app does not load an IDL at runtime. `web/src/lib/program.ts` encodes instructions and decodes accounts by hand with Anchor's Borsh layout. Discriminators are the first 8 bytes of `sha256("global:<instruction>")` and `sha256("account:<Account>")`; a Rust test prints them and a TypeScript test checks the codec against both the Rust output and the formula.

### Why the confirmation address includes the payer

If the address were derived from the signature alone, anyone could create the confirmation account first and block the real payer. Seeding it with the payer's key means only that wallet can create the account Doxxi looks up for its transfer; a stranger's confirmation lands at a different address that is never consulted.

---

## 8. Verification: how a landlord checks a statement

A verifier scans the QR code or opens the link and gets a plain verdict in seconds, free and without an account. Doxxi re-reads the statement account from Solana every time and recomputes the document's hash; nothing is taken on trust from its own database.

**In short:** load the document (stored copy or upload) → recompute its SHA-256 → read the Statement account → compare hash, earner, issuer and totals → Valid, Tampered, Revoked, Unanchored or Demo.

### Three ways in

1. **Link or QR** → `/verify/{account}`, rendered on the server.
2. **Paste a link** on `/verify` → the page extracts the account address and opens it.
3. **Upload the JSON** on `/verify` → `POST /api/v1/statements/verify-document` hashes the uploaded file and compares it with the chain, so a verifier who doesn't trust Doxxi's copy can check the exact file they were given.

Software can call `GET /api/v1/statements/{account}` for the same verdict as JSON.

### Checks performed

| Check | Passes when |
| --- | --- |
| Anchored onchain | The account exists and is owned by the Doxxi program |
| Document matches onchain hash | SHA-256 of the canonical document equals `doc_hash` |
| Earner signed the statement | The document's earner equals the account's earner |
| Valuation co-signed by the Doxxi issuer | The account's issuer equals this server's issuer key |
| Totals match onchain record | Total in minor units, currency and line count all equal the account's |
| Not revoked by the earner | `revoked` is false |
| Built from live chain data | Shown, and failed, only for demo statements |

### Verdicts

| Verdict | When | What the verifier sees |
| --- | --- | --- |
| Valid | All four core checks pass (hash, earner, issuer, totals) and not revoked | "This statement is genuine" with a violet Verified stamp |
| Valid, demo data | As above, but built from the synthetic history | "Genuine, but built from demo data" |
| Tampered | Any core check fails | "This statement has been changed" — don't rely on it |
| Revoked | The earner revoked it | "The earner withdrew this statement" |
| Unanchored | Stored but not yet signed onchain | "Not anchored on Solana yet" |
| Demo | Created without an issuer key | "Demo statement, not anchored" |
| Not found | No stored document and no account | "No statement at this address" |

The page also shows the statement as a pay stub (up to 60 lines), category totals, the account and transaction with Explorer links, the hash, downloads (PDF, JSON) and the methodology.

---

## 9. Payer confirmations

A DAO, company or client can turn any payment it sent into a "payer confirmed" line on every statement the earner issues, with one signature and no funds moved. This is the strongest trust level, and the page that does it is `/confirm`.

**In short:** payer lists its transfers to the earner → signs `confirm_payment` (5 per transaction) → the earner's next scan finds the confirmation at the address derived from (payer, signature) and marks the line *payer confirmed*.

### Flow

1. The payer connects the wallet they paid from and enters the earner's address.
2. The page calls `POST /api/v1/payments`, which scans the earner's last 12 months and returns only the transfers whose sender is the connected wallet (NFTs excluded), each marked confirmed or not.
3. The payer ticks payments and picks a category for each: salary/contract, bounty, grant, freelance, reimbursement or other.
4. The browser builds `confirm_payment` instructions itself — five per transaction — with the transaction signature, earner, mint and exact raw amount of each transfer.
5. The wallet signs all transactions at once (`signAllTransactions`, else one by one), and the page sends and confirms them.
6. On the earner's next scan, those lines show as payer confirmed with the payer's category.

Squads multisigs are recognised as known payers automatically. To confirm from a multisig, a member proposes the confirmation transaction inside Squads.

### How a scan matches a confirmation

For each incoming transfer the scan derives the confirmation address from the transfer's actual sender and signature, fetches the accounts in batches of 100 from the statement network, and accepts a confirmation only if all of these hold:

- it decodes as a `PaymentConfirmation`;
- its earner is the wallet being scanned, and its payer is the transfer's sender;
- its signature and mint match the transfer;
- its amount is within 0.5% of the transfer's raw amount, so a confirmation can't be reused for a different transfer in the same transaction.

If the lookup fails, for example because the RPC is down, the scan continues with every line unconfirmed and shows a warning.

### Demo mode

With "Use demo data" ticked, the connected wallet takes the place of one of the demo earner's bounty payers. Confirmations made this way are real devnet accounts, and the demo scan merges them in, so the whole loop can be shown live.

---

## 10. Paid API and AI agents

Software that needs to know whether a wallet's owner earns enough — lending agents, rental platforms, payroll programs, AI agents acting for them — pays Doxxi per question in USDC, with no account or contract. Subscribers can use an API key instead. This is the revenue line.

### Endpoints

| Endpoint | Price | Answers |
| --- | --- | --- |
| `POST /api/v1/verify/threshold` | $0.10 | Did the wallet earn at least `monthlyMin` in each of the last `months` (1–12) full calendar months? Pass/fail per month, never amounts. Optional `minTrust`: `any`, `known_payer` or `payer_confirmed` |
| `POST /api/v1/verify/income` | $0.25 | Total and monthly income for a period up to 12 months, trust mix in %, price-quality mix in %, payer count, confidence score; line items with `detail: true` |
| `GET /api/v1/statements/{account}` | Free | Verdict for a shared statement |
| `POST /api/v1/statements/verify-document` | Free | Verdict for an uploaded statement JSON |
| `POST /api/mcp` | Free + paid tools | The same checks as MCP tools |
| `GET /api/v1/openapi.json`, `/llms.txt` | Free | Machine-readable descriptions for developers and agents |

Adding `"demo": true` to a paid request makes it free and answers from the synthetic wallet, so integrators can build before paying. A paid request on a server without live pricing is refused with HTTP 503 before any payment is asked for; paid calls are never answered from demo data.

### Paying per call (HTTP 402)

Doxxi follows the x402 response format with its own scheme, `solana-pay-reference`, which needs no third-party facilitator.

<img src="images/pay-per-call.png" alt="Pay-per-call flow: HTTP 402 with a Solana Pay reference" width="100%">

1. The client calls a paid endpoint with no credentials.
2. Doxxi replies **402 Payment Required** with: price in USDC base units (250000 = $0.25), the USDC mint, the treasury wallet, a fresh one-time **reference** public key, and a **token** — an HMAC-SHA256-signed bundle of route, amount, reference, treasury, mint and a 10-minute expiry. The token makes the server stateless until payment.
3. The client sends a USDC transfer to the treasury's token account and adds the reference key to the transfer instruction as a read-only, non-signing account (the Solana Pay convention).
4. The client repeats the request with `X-PAYMENT: base64(JSON{ token, signature })`.
5. Doxxi checks the token's signature and expiry and that it was issued for this route; fetches the transaction (up to 5 tries); requires it to have succeeded, been made no more than 2 minutes after the token expired, include the reference key, and raise the treasury's USDC balance by at least the price.
6. Doxxi records the signature and the reference as used (kept 30 days), so neither can pay twice, and answers the request. The response's `billing.via` says `payment`, `api_key` or `demo`.

Example 402 body:

```json
{
  "x402Version": 1,
  "error": "Payment required",
  "accepts": [{
    "scheme": "solana-pay-reference",
    "network": "solana-devnet",
    "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    "assetSymbol": "USDC",
    "decimals": 6,
    "maxAmountRequired": "100000",
    "payTo": "<treasury>",
    "resource": "/api/v1/verify/threshold",
    "maxTimeoutSeconds": 600,
    "extra": { "reference": "<one-time pubkey>", "token": "<signed token>", "header": "X-PAYMENT" }
  }]
}
```

`web/examples/agent-client.ts` (`npm run agent:demo -- <wallet>`) runs the whole loop for a lending-style question: "has this wallet earned at least ₦500,000 every month for the last 3 months?"

### API keys

`Authorization: Bearer <key>` skips payment. Keys are listed in `DOXXI_API_KEYS`; an unknown key gets HTTP 401.

### MCP server

`POST /api/mcp` speaks MCP over Streamable HTTP with stateless JSON responses (`initialize`, `ping`, `tools/list`, `tools/call`, batches).

| Tool | Access | Does |
| --- | --- | --- |
| `verify_statement` | Free | Verdict, checks and totals for a statement account |
| `check_income_threshold` | API key on the connection, or `demo: true` | Same as the threshold endpoint |
| `income_report` | API key on the connection, or `demo: true` | Income summary for the last `days` (7–365) |

Without a key, a paid tool returns an error explaining the options, including paying per call through the REST endpoints.

```json
{ "mcpServers": { "doxxi": {
    "url": "https://<your-doxxi-host>/api/mcp",
    "headers": { "Authorization": "Bearer <api key>" } } } }
```

### Confidence score

Both paid endpoints and the earner's page show a 0–100 score with a label (High ≥ 80, Moderate ≥ 60, Low ≥ 40, Very low below).

**Score = 100 × (0.6 × T + 0.2 × G + 0.2 × C)**

- **T, trust mix**: value-weighted, payer confirmed 1.0, known payer 0.8, self-declared 0.4.
- **G, price quality**: value-weighted, grade A 1.0, B 0.9, C 0.7, D 0.4.
- **C, consistency**: share of months in the period with any income.

### Free endpoints used by the web app

`/api/v1/scan`, `/api/v1/statements`, `/finalize` and `/api/v1/payments` are for Doxxi's own pages: requests from other origins are refused, and each IP is limited to 20 requests a minute (10 for building statements). Programmatic access goes through the paid endpoints.

---

## 11. Security and trust model

Doxxi proves three things: the document hasn't changed since it was issued, the wallet owner and Doxxi both signed it, and every payment in it is a real onchain transfer valued by a stated method. It does not prove that a self-declared payment was for work; the trust level on each line says how far each payment can be relied on.

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Earner edits the PDF or JSON | Hash anchored onchain; any change fails the hash check | None for anchored statements |
| Earner inflates values in the browser | Server re-scans and re-prices before co-signing; browser values are ignored | None |
| Earner pays themselves from another wallet | Declared own wallets excluded; round-trip rule (14 days, ≥ 50%); line shown as self-declared | An undeclared second wallet with no round-trip pattern still counts, as self-declared |
| Fake payer confirmation | Confirmation address seeded by the real sender; scan checks payer, earner, signature, mint and amount | None |
| Someone issues a statement for another person's wallet | Program requires the earner to sign | None |
| Price manipulation through a thin pool | Grades B/C/D by pool liquidity; grade shown per line and in the score | A grade D line still counts toward the total |
| Spam airdrops inflate income | Only the 60 most frequent mints are priced; unpriced and < $1 lines excluded | A spam token with a real pool and value ≥ $1 can appear, as self-declared |
| Issuer key leaks | Admin rotates it with `set_issuer`; verification checks the current issuer | Statements signed by the old key fail the issuer check after rotation |
| API payment replay | Signature and reference each usable once; token bound to route and amount, 10-minute expiry | None |
| Forged payment token | HMAC-SHA256 with `PAYMENT_SECRET`, compared in constant time | Depends on keeping the secret |
| Free endpoints used as a free API | Cross-origin requests refused; 20 requests a minute per IP | Requests without an Origin header (scripts) still pass the origin check; only the rate limit applies |
| Doxxi's database altered or lost | Verification reads the chain; uploaded copies verify without the database | A lost document can't be shown, but its hash still proves any copy |

**Privacy.** Wallet history is public, so Doxxi reveals nothing that isn't already onchain, but it makes it legible. The threshold endpoint returns pass/fail only, never amounts; detailed figures come from the income endpoint or a statement the earner chose to share.

---

## 12. Configuration, deployment and operations

Doxxi runs locally on demo data with no keys at all. Live scanning needs only a CoinGecko key; anchoring needs the deployed program and an issuer key; paid calls need a treasury and a payment secret.

### Environment variables (`web/.env.example`)

| Variable | Purpose | Needed for |
| --- | --- | --- |
| `COINGECKO_API_KEY` | CoinGecko key | Live scans |
| `COINGECKO_PLAN` | `pro` (Analyst/Pro, default) or `demo` | Live scans |
| `MAINNET_RPC_URL` | Mainnet RPC for wallet history; defaults to the public endpoint | Live scans (recommended: a free Alchemy or QuickNode URL) |
| `HELIUS_API_KEY` | Use Helius instead of the RPC reader | Optional |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `devnet` or `mainnet-beta` | All onchain features |
| `NEXT_PUBLIC_RPC_URL`, `RPC_URL` | Statement network RPC for the browser and the server | All onchain features |
| `NEXT_PUBLIC_DOXXI_PROGRAM_ID` | Deployed program id | Anchoring, confirmations |
| `DOXXI_ISSUER_SECRET` | Issuer secret key, base58 or JSON array | Anchoring |
| `DOXXI_TREASURY` | Wallet that receives API payments; its USDC token account must exist | Pay per call |
| `PAYMENT_SECRET` | Long random string that signs 402 tokens | Pay per call |
| `PAYMENT_USDC_MINT` | Override USDC mint; defaults to Circle USDC for the cluster | Optional |
| `DOXXI_API_KEYS` | Comma-separated subscription keys | API keys |
| `UPSTASH_REDIS_REST_URL`, `_TOKEN` | Persistent store | Required on Vercel |
| `PUBLIC_BASE_URL` | Base URL printed in PDFs, QR codes and the OpenAPI spec | Production |

`GET /api/v1/health` reports which of these features are configured, without exposing secrets.

### Run locally

```bash
cd web
npm install
cp .env.example .env.local   # add COINGECKO_API_KEY for live scans
npm run dev                  # http://localhost:3000
npm test                     # 21 unit tests
```

### Deploy

**In short:** deploy program → generate issuer key → initialise config → create treasury USDC account → deploy web app on Vercel → smoke test.

1. **Program.** `anchor keys sync` (generates your program id and updates `declare_id!` and `Anchor.toml`), then `anchor build` and `anchor deploy --provider.cluster devnet`.
2. **Issuer key.** `npx tsx scripts/keygen.ts`; keep the secret in `DOXXI_ISSUER_SECRET`.
3. **Config account.** As the upgrade authority: `NEXT_PUBLIC_DOXXI_PROGRAM_ID=<id> DOXXI_ISSUER_SECRET=<secret> npx tsx scripts/init-config.ts`.
4. **Treasury.** Create the treasury's devnet USDC token account (mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`).
5. **Web.** Vercel project with root directory `web`; set the variables above, including Upstash. API routes that scan allow up to 60 seconds.
6. **Check.** Issue one statement and one payer confirmation on devnet, open the verify page, and run `npm run agent:demo` against the deployment.

### Operating limits

| Limit | Value |
| --- | --- |
| Statement period | Up to 12 months |
| Lines per statement | 1–2,000 |
| Token accounts scanned (RPC reader) | 150 |
| Transactions scanned (RPC reader) | 1,500, most recent first |
| Transactions scanned (Helius) | 4,000 |
| Tokens priced per scan | 60 most frequent |
| Own wallets declared | 20 |
| Payment token lifetime | 10 minutes |
| Scan time on the public RPC | Roughly 10–60 seconds depending on activity (estimate, not measured) |

---

## 13. Business model, roadmap and known limits

Doxxi earns from whoever needs to trust a wallet's income, not from the earner: checking a shared statement stays free so every statement spreads the product, and software pays per question.

### Revenue lines

| Line | Who pays | Price | Status |
| --- | --- | --- | --- |
| Pay-per-call verification | Lending agents, rental platforms, AI agents | $0.10 threshold, $0.25 income report | Built |
| API subscriptions | Platforms with steady volume | Monthly, by API key | Built (keys); billing not built |
| Anchored statements | Earners | Free in beta; proposed $5 per statement after launch | Free today |
| Payroll confirmations | DAOs and companies | Proposed plan for automatic confirmation of every payout | Not built |

### Roadmap (proposed)

<img src="images/roadmap.png" alt="Roadmap: hackathon build, mainnet launch, payroll and partners" width="100%">

Only the first phase has dates; the later phases are proposals and start when their gate is met.

### Known limits

- The Anchor program compiles and its codec is tested, but it has not been built for deployment or run against a validator yet; that is the first deploy step.
- The RPC history reader and the CoinGecko client have been tested only with fixture data; the first live wallet scan is still to be done.
- During the hackathon, income is read from mainnet while statements and confirmations live on devnet. On mainnet both would be on one network.
- Pool liquidity is today's reserve, not the reserve at the time of payment.
- A second wallet the earner doesn't declare can still send funds that count, as self-declared.
- The known-payer registry ships empty apart from automatic Squads detection; entries should be added only from organisations' own published addresses.
- Busy wallets on the public RPC are slow and capped at 150 token accounts and 1,500 transactions.
