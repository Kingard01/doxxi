# Running and deploying Doxxi

A short, practical guide: run it locally, deploy the one Solana program, switch on the paid API, and what to check before you put it online.

---

## 1. Run it locally (5 minutes, no keys)

**You need:** Node.js 20 or newer, npm, git.

```bash
cd web
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 → **Get my statement** → **Use the demo wallet**.

Without keys the app runs on the built-in demo wallet. You can scan, review and "issue" statements, but they are **demo statements, not anchored on Solana**, until you finish step 3.

Useful commands (from `web/`):

| Command | What it does |
| --- | --- |
| `npm test` | 21 unit tests (codec, income rules, pricing, hashing, payments) |
| `npx tsc --noEmit` | Type check |
| `npm run build && npm start` | Production build on http://localhost:3000 |
| `node preview/build.mjs` | Rebuild the browser preview into `preview/dist/index.html` |

---

## 2. Turn on live wallet scans

Add to `web/.env.local`:

```bash
COINGECKO_API_KEY=your-key
COINGECKO_PLAN=pro            # "pro" for an Analyst/Pro key, "demo" for a Demo key
MAINNET_RPC_URL=              # optional but strongly recommended (see below)
```

- **CoinGecko** is required for live data. It prices every payment.
- **Wallet history** comes from a Solana mainnet RPC. Empty `MAINNET_RPC_URL` uses the public endpoint, which works but is slow and rate-limited (busy wallets can take up to a minute). A free mainnet URL from Alchemy or QuickNode is much faster.
- **Helius is optional.** If you ever get a key, set `HELIUS_API_KEY` and it replaces the RPC reader.

Restart `npm run dev`, then paste a real wallet address you know and compare a few totals with Solana Explorer. **This is the first time the live code path runs against real data — do it before recording your demo.**

> A value that is only a comment (`HELIUS_API_KEY=   # paste key here`) counts as **unset**, the same way Next.js reads it. If scans say "Could not read wallet history from the Solana RPC (429…)", your Helius key or `MAINNET_RPC_URL` is probably empty.

### 2.1 Other chains (Ethereum, Base, Arbitrum, Optimism, Polygon)

Pick the chain in the builder, or just paste a `0x…` address (the picker switches to Base; change it if the wallet is paid elsewhere). The same CoinGecko pricing applies: native coins and listed tokens via `/coins/{platform}/contract/{address}`, the long tail via the onchain pools of that network.

- **History provider.** With `ALCHEMY_API_KEY` set (free at alchemy.com, one key covers all five chains), EVM history comes from Alchemy. Without it, Doxxi uses Blockscout's free public API. **Blockscout's Base, Arbitrum and Polygon hosts put a bot check in front of server requests** (only Ethereum and Optimism answered from a Mac in testing), so set `ALCHEMY_API_KEY` for production. `BLOCKSCOUT_API_KEY` and per-chain host overrides (`BLOCKSCOUT_BASE_URL`, …) are also supported.
- **Who signs.** Statements are always anchored on Solana. For an EVM wallet, the earner signs a message with MetaMask (or any injected EVM wallet) that names the Solana wallet allowed to issue for it, then signs the issue transaction with that Solana wallet (Phantom etc.). The EVM signature is stored in the statement, and the verify page checks it.
- **Trust.** Safe multisig payouts count as `known_payer`. Payer confirmations are Solana-only, so EVM lines are `known_payer` or `self_declared`.

---

## 3. Deploy the Solana program (devnet)

There is **one program to deploy**: `programs/doxxi` (Anchor). It stores statements and payer confirmations. Nothing else goes onchain.

### 3.1 Install the toolchain (once)

```bash
# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Solana CLI (Agave)
sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"

# Anchor 0.31.1 via avm
cargo install --git https://github.com/coral-xyz/anchor avm --force
avm install 0.31.1 && avm use 0.31.1
```

### 3.2 Wallet and devnet SOL

```bash
solana config set --url devnet
solana-keygen new            # skip if ~/.config/solana/id.json already exists
solana airdrop 2             # often rate-limited; if it fails use the web faucet below
```

Deploying needs about **2.5 SOL** (program rent) plus fees. `solana airdrop` is limited per IP and often fails. Use **https://faucet.solana.com** (sign in with GitHub for higher limits), choose devnet, paste `solana address`, and request 5 SOL. Check with `solana balance -ud`.

This keypair becomes the program's **upgrade authority**. Keep it safe: it is the only key that can rotate the Doxxi issuer later.

### 3.3 Build and deploy

**Don't use `anchor build` / `anchor deploy` for devnet.** Devnet only accepts sBPF **v3** programs in the *older* v3 ELF header layout. Use this recipe, from the repo root, with Solana CLI **4.3.0**:

```bash
anchor keys sync
rm -rf target/sbpfv3-solana-solana target/deploy/doxxi.so
cargo build-sbf --manifest-path programs/doxxi/Cargo.toml --arch v3 --tools-version v1.56 --sbf-out-dir target/deploy
xxd -p -s 18 -l 2 target/deploy/doxxi.so
xxd -p -s 48 -l 4 target/deploy/doxxi.so
solana program deploy target/deploy/doxxi.so --program-id target/deploy/doxxi-keypair.json -ud --skip-feature-verify
```

`anchor keys sync` writes your program id into `lib.rs` and `Anchor.toml`. The first `xxd` must print `f700` and the second `03000000`. If either differs, the build used the wrong tools version, and devnet will reject the program.

Why the other builds fail:

| Build | Result |
| --- | --- |
| `anchor build` (CLI 2.x, platform-tools v1.48, sBPF v1) | Builds after pinning `blake3 = 1.8.2` in `Cargo.lock` (newer crates need Rust 1.85), but devnet rejects sBPF v1 programs. |
| `cargo build-sbf --arch v3` with platform-tools **v1.57** | Emits the newer v3 header (`e_machine 0701`), which devnet rejects. |
| `solana program deploy` with CLI **4.4.x** | Rejects the older v3 layout locally, before sending. Use CLI 4.3.0. |

If a deploy stops halfway, get the SOL in the abandoned buffer back with `solana program close --buffers -ud`, then run the deploy again.

**zsh gotchas.** Paste the commands without `# comments`, because zsh passes them to the command. A glob that matches nothing (e.g. `rm target/*.so` when there is none) aborts the whole line.

Keep a copy of `target/deploy/doxxi-keypair.json`. It is the program id.

Copy the program id it prints into `web/.env.local`:

```bash
NEXT_PUBLIC_DOXXI_PROGRAM_ID=<your program id>
NEXT_PUBLIC_SOLANA_CLUSTER=devnet
NEXT_PUBLIC_RPC_URL=https://api.devnet.solana.com
```

### 3.4 Create the issuer key and initialise the program

The issuer key co-signs every statement (it vouches that Doxxi computed the values).

```bash
cd web
npx tsx scripts/keygen.ts                       # prints a public key and a base58 secret
```

Put the secret in `web/.env.local` as `DOXXI_ISSUER_SECRET=...`, then register it onchain (run once, as the upgrade authority):

```bash
ADMIN_KEYPAIR=~/.config/solana/id.json \
NEXT_PUBLIC_DOXXI_PROGRAM_ID=<your program id> \
DOXXI_ISSUER_SECRET=<issuer secret> \
RPC_URL=https://api.devnet.solana.com \
npx tsx scripts/init-config.ts
```

### 3.5 Test it end to end

1. Restart `npm run dev`.
2. Set Phantom (or Solflare) to **devnet** and fund it with a little devnet SOL.
3. Scan that wallet with **Use demo data** ticked, then **Sign and issue statement**. Each statement costs about 0.002 SOL rent.
4. Open the statement: it should say **genuine** with all checks passing.
5. Switch Phantom to a second wallet, open **For payers**, tick **Use demo data**, enter the first wallet and confirm a payment. Rescan the first wallet: that line now shows **Payer confirmed**.

---

## 4. Turn on the paid API (optional)

```bash
DOXXI_TREASURY=<wallet that receives USDC>
PAYMENT_SECRET=<run: openssl rand -hex 32>
DOXXI_API_KEYS=doxxi_test_123            # optional, comma-separated subscription keys
```

The treasury needs a **devnet USDC token account** before it can receive payments:

```bash
spl-token create-account 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU --owner <DOXXI_TREASURY>
```

Test the full HTTP 402 flow with a paying agent (the agent wallet needs devnet SOL plus devnet USDC from https://faucet.circle.com):

```bash
DOXXI_URL=http://localhost:3000 AGENT_SECRET=<agent secret> npm run agent:demo -- <wallet to check>
```

Free test calls: add `"demo": true` to any request, or use the **Try it** console on `/developers`.

---

## 5. Deploy the web app (Vercel)

1. Push the repo to GitHub.
2. In Vercel: **New project** → import the repo → **Root directory: `web`** → framework: Next.js.
3. Create a free **Upstash Redis** database and add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. This is required: Vercel has no persistent disk, so statements would vanish without it.
4. Add every variable from your `.env.local` (section 6), with `PUBLIC_BASE_URL` and `NEXT_PUBLIC_SITE_URL` set to your Vercel URL.
5. Deploy, then repeat the test in 3.5 on the live URL.

Scanning routes are allowed up to 60 seconds, which Vercel's plans support.

---

## 6. Environment variables at a glance

| Variable | Needed for | Secret? |
| --- | --- | --- |
| `COINGECKO_API_KEY`, `COINGECKO_PLAN` | Live scans | Yes (key) |
| `MAINNET_RPC_URL` | Faster wallet history | Yes if it contains a key |
| `HELIUS_API_KEY` | Optional history provider | Yes |
| `ALCHEMY_API_KEY` | EVM wallet history (recommended for Base, Arbitrum, Polygon) | Yes |
| `BLOCKSCOUT_API_KEY`, `BLOCKSCOUT_<CHAIN>_URL` | Optional EVM history via Blockscout | Yes (key) |
| `NEXT_PUBLIC_SOLANA_CLUSTER`, `NEXT_PUBLIC_RPC_URL`, `RPC_URL` | Onchain features | No |
| `NEXT_PUBLIC_DOXXI_PROGRAM_ID` | Anchoring, confirmations | No |
| `DOXXI_ISSUER_SECRET` | Anchoring | **Yes** |
| `DOXXI_TREASURY`, `PAYMENT_SECRET`, `DOXXI_API_KEYS` | Paid API | **Yes** (secret, keys) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Storage on Vercel | **Yes** |
| `PUBLIC_BASE_URL`, `NEXT_PUBLIC_SITE_URL` | Links in PDFs, QR codes, share links | No |

`GET /api/v1/health` shows which features are switched on, without revealing secrets.

---

## 7. Checklist before you deploy

- [ ] `npm test`, `npx tsc --noEmit` and `npm run build` pass in `web/`; `cargo test` passes at the root.
- [ ] `anchor build` succeeded and the program is deployed; `NEXT_PUBLIC_DOXXI_PROGRAM_ID` matches it.
- [ ] `init-config.ts` ran once and the issuer key in `DOXXI_ISSUER_SECRET` is the one it registered.
- [ ] You issued, opened and verified at least one statement on devnet, and confirmed one payment.
- [ ] You scanned at least one **real** mainnet wallet with your CoinGecko key and the totals look right.
- [ ] Upstash is set on Vercel; `PUBLIC_BASE_URL` / `NEXT_PUBLIC_SITE_URL` point to your domain.
- [ ] Secrets live only in Vercel and `.env.local` (git-ignored); nothing secret is committed.
- [ ] The upgrade-authority keypair is backed up.
- [ ] Optional: add verified treasury addresses to `web/src/data/known-payers.json` (only from each organisation's own published sources).

---

## 8. Troubleshooting

| You see | Fix |
| --- | --- |
| "Pricing is not configured on this server" | Set `COINGECKO_API_KEY` (and `COINGECKO_PLAN=demo` for a Demo key). |
| "Could not read wallet history from the Solana RPC" | Public RPC is rate-limiting you — retry, or set `MAINNET_RPC_URL` (check it isn't just a comment). |
| "The Base explorer … refused the request (bot protection)" | Set `ALCHEMY_API_KEY` (section 2.1). |
| "No EVM wallet found in this browser" when issuing for a 0x wallet | Install MetaMask (or another EVM wallet extension) and switch it to the scanned address. |
| Statements come out as "Demo statement, not anchored" | `DOXXI_ISSUER_SECRET` isn't set. |
| Wallet error `WrongIssuer` when signing | `init-config.ts` wasn't run, or registered a different issuer key. |
| Wallet says the transaction would fail / insufficient funds | Your wallet is on mainnet or has no devnet SOL — switch to devnet and airdrop. |
| "Statement account not found onchain yet" after signing | The RPC is lagging; the app retries automatically — wait a few seconds. |
| Paid API always answers 401 | Set `DOXXI_TREASURY` and `PAYMENT_SECRET`, or send `Authorization: Bearer <key>`. |
