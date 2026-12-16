"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { DoxxiSheet } from "@/components/doxxi-sheet";
import { IncomeChart } from "@/components/income-chart";
import { ConfidenceRing, GradeBadge, Notice, Stepper, TokenAvatar, TRUST_META, TrustBadge } from "@/components/ui";
import { WalletButton } from "@/components/wallet-button";
import { applySelections, summarize, type Selection } from "@/lib/classify";
import { addressUrl, CHAIN_LIST, CHAINS, familyOfAddress, isEvm, normalizeAddress, ownershipMessage, txUrl, type ChainId } from "@/lib/chains";
import { explorerTx, PUBLIC_CLUSTER, shortAddr } from "@/lib/constants";
import { CURRENCIES, formatMoney } from "@/lib/currencies";
import { confidenceScore, scoreLabel } from "@/lib/score";
import { CATEGORIES, EXCLUSION_LABELS, type Category, type IncomeLine, type ScanResult, type Trust } from "@/lib/types";
import { readJson } from "@/lib/read-json";
import { ReportPurchase } from "./report-purchase";

const PERIODS = [
  { id: "3", label: "3 months", days: 91 },
  { id: "6", label: "6 months", days: 183 },
  { id: "12", label: "12 months", days: 365 },
];
const DEMO_ADDRESS = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateFmt = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const shortDate = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]}`;
};
/** Any wallet address we accept (Solana or EVM), e.g. for "your other wallets". */
const isAddress = (s: string) => familyOfAddress(s) !== null;
/** The EVM chain picked when someone pastes a 0x address while Solana is selected. */
const DEFAULT_EVM_CHAIN: ChainId = "base";

type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };
const injectedEvm = (): Eip1193 | null => (typeof window === "undefined" ? null : ((window as unknown as { ethereum?: Eip1193 }).ethereum ?? null));
const utf8Hex = (s: string) => `0x${Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("")}`;

/** Ask the injected EVM wallet (MetaMask, Rabby, Coinbase…) to personal_sign the ownership message as `address`. */
async function signOwnership(address: string, solanaSigner: string): Promise<string> {
  const eth = injectedEvm();
  if (!eth) throw new Error("No EVM wallet found in this browser. Install MetaMask (or another EVM wallet) to prove you own this address.");
  const accounts = ((await eth.request({ method: "eth_requestAccounts" })) as string[]).map((a) => a.toLowerCase());
  if (!accounts.includes(address.toLowerCase()))
    throw new Error(`Your EVM wallet is on ${shortAddr(accounts[0] ?? "no account", 5)}. Switch it to ${shortAddr(address, 5)}, the wallet you scanned, and try again.`);
  return (await eth.request({ method: "personal_sign", params: [utf8Hex(ownershipMessage(address, solanaSigner)), address] })) as string;
}
const amountFmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : n < 1000 ? 3 : 0 });

type Phase =
  | { kind: "idle" }
  | { kind: "proving" }
  | { kind: "building" }
  | { kind: "signing" }
  | { kind: "confirming"; sig: string }
  | { kind: "done"; account: string; sig: string | null; demo: boolean }
  | { kind: "error"; message: string };

export function StatementBuilder() {
  const { publicKey, signTransaction, sendTransaction } = useWallet();
  const { connection } = useConnection();

  const [chain, setChain] = useState<ChainId>("solana");
  const [address, setAddress] = useState("");
  const [addressTouched, setAddressTouched] = useState(false);
  const [period, setPeriod] = useState("6");
  const [currency, setCurrency] = useState("NGN");
  const [ownWallets, setOwnWallets] = useState<string[]>([]);
  const [ownInput, setOwnInput] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [demo, setDemo] = useState(false);

  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const [tab, setTab] = useState<"in" | "out">("in");
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);

  const evm = isEvm(chain);
  const shownAddress = addressTouched ? address : address || (evm ? "" : publicKey?.toBase58() || "");

  /** Typing or pasting an address of the other family switches the chain picker to match. */
  function onAddressInput(v: string) {
    setAddressTouched(true);
    setAddress(v);
    const fam = familyOfAddress(v);
    if (fam === "evm" && !evm) setChain(DEFAULT_EVM_CHAIN);
    if (fam === "solana" && evm) setChain("solana");
  }

  async function runScan(opts: { demo?: boolean; period?: string; currency?: string; chain?: ChainId; address?: string } = {}) {
    const useDemo = opts.demo ?? demo;
    const per = opts.period ?? period;
    const cur = opts.currency ?? currency;
    const ch = opts.chain ?? chain;
    const raw = opts.address ?? (shownAddress.trim() || (useDemo && !isEvm(ch) ? (publicKey?.toBase58() ?? DEMO_ADDRESS) : ""));
    const addr = normalizeAddress(ch, raw);
    if (!addr) {
      setScanError(
        isEvm(ch)
          ? `Enter a ${CHAINS[ch].name} address (0x…).`
          : "Enter a Solana wallet address, or connect your wallet.",
      );
      return;
    }
    setDemo(useDemo);
    setChain(ch);
    setAddress(addr);
    const days = PERIODS.find((p) => p.id === per)!.days;
    const to = Math.floor(Date.now() / 1000);
    const from = to - days * 86400;
    setRange({ from, to });
    setScanning(true);
    setScanError(null);
    setPhase({ kind: "idle" });
    try {
      const res = await fetch("/api/v1/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: ch, address: addr, from, to, currency: cur, ownWallets, demo: useDemo }),
      });
      const json = await readJson(res);
      if (!res.ok) throw new Error(json.error ?? `Scan failed (${res.status})`);
      setScan(json as ScanResult);
    } catch (e) {
      setScanError((e as Error).message);
    } finally {
      setScanning(false);
    }
  }

  const lines = useMemo(() => (scan ? applySelections(scan.lines, selections) : []), [scan, selections]);
  const summary = useMemo(() => (scan && range ? summarize(lines, scan.currency, range.from, range.to) : null), [lines, scan, range]);
  const included = lines.filter((l) => l.included);
  const excluded = lines.filter((l) => !l.included);
  const score = summary ? confidenceScore(summary) : 0;
  const isLive = scan?.dataSource === "live";
  const scanEvm = !!scan && isEvm(scan.chain);
  // EVM income wallets are signed for by any Solana wallet (authorised by the EVM wallet's signature).
  const walletMatches = !!publicKey && (scanEvm || publicKey.toBase58() === scan?.address);
  const busy = ["proving", "building", "signing", "confirming"].includes(phase.kind);
  const step: 1 | 2 | 3 = !scan ? 1 : phase.kind === "done" ? 3 : 2;

  const payers = useMemo(() => {
    const m = new Map<string, { label: string; total: number; count: number; trust: Trust }>();
    for (const l of included) {
      const k = l.payer;
      const cur = m.get(k) ?? { label: l.payerLabel ?? shortAddr(l.payer, 4), total: 0, count: 0, trust: l.trust };
      cur.total += l.value;
      cur.count += 1;
      if (l.trust === "payer_confirmed" || (l.trust === "known_payer" && cur.trust === "self_declared")) cur.trust = l.trust;
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [included]);

  const q = query.trim().toLowerCase();
  const filter = (l: IncomeLine) => !q || [l.symbol, l.payerLabel ?? "", l.payer, l.tokenName].some((s) => s.toLowerCase().includes(q));

  function setSel(id: string, s: Selection) {
    setSelections((prev) => ({ ...prev, [id]: { ...prev[id], ...s } }));
  }

  async function issue() {
    if (!scan || !range) return;
    try {
      let signer: { earner?: string; ownershipSignature?: string } = {};
      if (isEvm(scan.chain)) {
        if (!publicKey) throw new Error("Connect a Solana wallet first: it signs the statement for your EVM wallet.");
        setPhase({ kind: "proving" });
        signer = { earner: publicKey.toBase58(), ownershipSignature: await signOwnership(scan.address, publicKey.toBase58()) };
      }
      setPhase({ kind: "building" });
      const res = await fetch("/api/v1/statements", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: scan.chain,
          address: scan.address,
          from: range.from,
          to: range.to,
          currency: scan.currency,
          ownWallets,
          demo: scan.dataSource === "demo",
          selections,
          ...signer,
        }),
      });
      const json = await readJson(res);
      if (!res.ok) throw new Error(json.error ?? `Could not build the statement (${res.status})`);
      if (!json.transaction) {
        setPhase({ kind: "done", account: json.account, sig: null, demo: true });
        return;
      }
      if (!publicKey) throw new Error("Connect a Solana wallet to sign the statement.");
      if (!isEvm(scan.chain) && publicKey.toBase58() !== scan.address) throw new Error("Connect the wallet you scanned — only its owner can sign this statement.");
      // The signer pays the fee and ~0.003 SOL rent for the statement account. Wallets report an
      // empty balance only as a vague simulation failure, so check first and say what to do.
      const lamports = await connection.getBalance(publicKey, "confirmed");
      if (lamports < 5_000_000) {
        const net = PUBLIC_CLUSTER === "devnet" ? "devnet " : "";
        throw new Error(
          `${shortAddr(publicKey.toBase58())} has ${(lamports / 1e9).toFixed(4)} ${net}SOL. Issuing needs about 0.005 ${net}SOL for the fee and storage.` +
            (net ? " Mainnet SOL doesn't count. Get free devnet SOL at faucet.solana.com, and set your wallet to Devnet." : ""),
        );
      }
      const tx = Transaction.from(Buffer.from(json.transaction, "base64"));
      setPhase({ kind: "signing" });
      let sig: string;
      if (signTransaction) {
        const signed = await signTransaction(tx);
        sig = await connection.sendRawTransaction(signed.serialize());
      } else {
        sig = await sendTransaction(tx, connection);
      }
      setPhase({ kind: "confirming", sig });
      await connection.confirmTransaction(sig, "confirmed");
      let fin: Response | null = null;
      for (let i = 0; i < 5; i++) {
        fin = await fetch(`/api/v1/statements/${json.account}/finalize`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ txSignature: sig }),
        });
        if (fin.ok) break;
        await new Promise((r) => setTimeout(r, 1200));
      }
      if (!fin?.ok) throw new Error((await fin?.json())?.error ?? "Anchored, but the statement could not be finalised");
      setPhase({ kind: "done", account: json.account, sig, demo: scan.dataSource === "demo" });
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      setPhase({ kind: "error", message: /reject|denied|cancel/i.test(msg) ? "You cancelled the signature in your wallet." : msg });
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-5 pb-32 pt-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="type-display text-[2.1rem] sm:text-[2.6rem]">{scan ? "Your income statement" : "Make an income statement"}</h1>
          <p className="mt-2 max-w-2xl text-ink-2">
            {scan
              ? "Every payment into the wallet, valued in your currency when it arrived. Untick anything that wasn't pay, then sign."
              : "Doxxi reads payments into a wallet, values each one at the moment it arrived and leaves out anything that isn't income."}
          </p>
        </div>
        <Stepper step={step} />
      </div>

      {!scan && (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <form
            className="card p-6 sm:p-8"
            onSubmit={(e) => {
              e.preventDefault();
              runScan();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
              <div>
                <label className="field-label" htmlFor="chain">
                  Chain
                </label>
                <select id="chain" className="field h-12" value={chain} onChange={(e) => setChain(e.target.value as ChainId)}>
                  {CHAIN_LIST.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="field-label" htmlFor="addr">
                  Wallet address
                </label>
                <input
                  id="addr"
                  className="field type-mono h-12 text-base"
                  placeholder={evm ? `Paste a ${CHAINS[chain].name} address (0x…)` : "Paste a Solana address"}
                  value={shownAddress}
                  onChange={(e) => onAddressInput(e.target.value.trim())}
                  spellCheck={false}
                  autoComplete="off"
                />
              </div>
            </div>
            {evm && (
              <p className="mt-2 text-xs text-ink-3">
                To issue, you&apos;ll sign a message with this {CHAINS[chain].name} wallet and sign the statement with any Solana wallet.
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              {!publicKey && !evm && <WalletButton className="btn btn-quiet h-8 px-2 text-sm" label="Connect a wallet instead" />}
              <button type="button" className="btn btn-quiet h-8 px-2 text-sm" onClick={() => runScan({ demo: true, chain: "solana", address: publicKey?.toBase58() ?? DEMO_ADDRESS })}>
                Use the demo wallet
              </button>
            </div>

            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <fieldset>
                <legend className="field-label">Period</legend>
                <div className="seg">
                  {PERIODS.map((p) => (
                    <button type="button" key={p.id} onClick={() => setPeriod(p.id)} aria-pressed={period === p.id}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div>
                <label className="field-label" htmlFor="cur">
                  Value it in
                </label>
                <select id="cur" className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button type="button" className="mt-5 text-sm font-semibold text-ink-2 hover:text-ink" onClick={() => setShowAdvanced((s) => !s)} aria-expanded={showAdvanced}>
              {showAdvanced ? "− Hide" : "+ Add"} your other wallets
            </button>
            {showAdvanced && <OwnWallets {...{ ownWallets, setOwnWallets, ownInput, setOwnInput }} />}

            <label className="mt-5 flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-stamp)]" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
              <span>
                <span className="font-semibold">Use demo data</span>
                <span className="block text-ink-2">A made-up six-month history, for trying Doxxi out.</span>
              </span>
            </label>

            <button type="submit" className="btn btn-stamp mt-7 h-12 w-full text-base" disabled={scanning}>
              {scanning && <span className="spinner" aria-hidden />}
              {scanning ? "Reading payments and prices…" : "Find my income"}
            </button>
            {scanError && (
              <div className="mt-4">
                <Notice tone="error">{scanError}</Notice>
              </div>
            )}
          </form>

          <div className="card guilloche flex flex-col justify-between overflow-hidden p-6 sm:p-8">
            <div>
              <h2 className="type-wide text-xl">What you&apos;ll get</h2>
              <ul className="mt-4 space-y-3 text-[0.9375rem]">
                {[
                  ["Every payment, valued when it arrived", "In your currency, using CoinGecko prices for that hour."],
                  ["Only real income", "Swaps, self-transfers, dust, NFTs and round-trips are left out, with the reason shown."],
                  ["A trust level on every line", "Payer confirmed, known payer, or self-declared."],
                  ["A link anyone can check", "Signed by you, co-signed by Doxxi, fingerprinted on Solana."],
                ].map(([t, d]) => (
                  <li key={t} className="flex gap-3">
                    <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-stamp text-[0.65rem] text-white">✓</span>
                    <span>
                      <span className="font-semibold">{t}</span>
                      <span className="block text-ink-2">{d}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-6 text-sm text-ink-3">Previewing is free and needs no wallet. You only sign when you issue.</p>
          </div>
        </div>
      )}

      {scanning && !scan && (
        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className="space-y-4">
            <div className="skeleton h-40" />
            <div className="skeleton h-64" />
          </div>
          <div className="skeleton h-96" />
        </div>
      )}

      {scan && summary && range && (
        <>
          <div className="card mt-8 flex flex-wrap items-center gap-3 p-3">
            <span className="chip bg-paper-2 text-ink">
              <span className="type-mono">{shortAddr(scan.address, 5)}</span>
            </span>
            <span className="chip bg-paper-2 text-ink-2">{CHAINS[scan.chain].name}</span>
            {scan.dataSource === "demo" && <span className="chip bg-warn-soft text-warn">Demo data</span>}
            <div className="seg w-full sm:w-auto">
              {PERIODS.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  aria-pressed={period === p.id}
                  onClick={() => {
                    setPeriod(p.id);
                    setSelections({});
                    runScan({ period: p.id });
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <select
              className="field h-10 w-auto"
              value={currency}
              aria-label="Currency"
              onChange={(e) => {
                setCurrency(e.target.value);
                runScan({ currency: e.target.value });
              }}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-quiet h-10 text-sm" onClick={() => setShowAdvanced((s) => !s)}>
              Own wallets{ownWallets.length ? ` (${ownWallets.length})` : ""}
            </button>
            <div className="ml-auto flex items-center gap-2">
              {scanning && <span className="spinner text-ink-3" aria-label="Updating" />}
              <button
                type="button"
                className="btn btn-ghost h-10 text-sm"
                onClick={() => {
                  setScan(null);
                  setSelections({});
                  setPhase({ kind: "idle" });
                }}
              >
                Change wallet
              </button>
            </div>
            {showAdvanced && (
              <div className="w-full border-t border-line px-1 pt-3">
                <OwnWallets {...{ ownWallets, setOwnWallets, ownInput, setOwnInput }} />
                <button type="button" className="btn btn-primary mt-3 h-9 text-sm" onClick={() => runScan()}>
                  Rescan
                </button>
              </div>
            )}
          </div>

          {scan.warnings
            .filter((w) => !/demo/i.test(w))
            .map((w) => (
              <div className="mt-4" key={w}>
                <Notice tone="warn">{w}</Notice>
              </div>
            ))}

          <div className={`mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] ${scanning ? "opacity-60 transition-opacity" : ""}`}>
            <div className="min-w-0 space-y-6">
              <div className="card p-6 sm:p-7">
                <div className="flex flex-wrap items-end justify-between gap-6">
                  <div>
                    <div className="text-sm text-ink-2">
                      Income · {dateFmt(range.from)} – {dateFmt(range.to)}
                    </div>
                    <div className="type-figure mt-1 text-[2.8rem] leading-none sm:text-[3.6rem]">{formatMoney(summary.total, scan.currency)}</div>
                  </div>
                  <ConfidenceRing score={score} label={scoreLabel(score)} />
                </div>
                <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-line pt-5">
                  <div>
                    <dt className="text-[0.8125rem] text-ink-2">Per month</dt>
                    <dd className="type-figure mt-1 text-xl">{formatMoney(summary.monthlyAverage, scan.currency)}</dd>
                  </div>
                  <div>
                    <dt className="text-[0.8125rem] text-ink-2">Payments</dt>
                    <dd className="type-figure mt-1 text-xl">{summary.lineCount}</dd>
                  </div>
                  <div>
                    <dt className="text-[0.8125rem] text-ink-2">Payers</dt>
                    <dd className="type-figure mt-1 text-xl">{summary.payerCount}</dd>
                  </div>
                </dl>
              </div>

              <div className="card p-6 sm:p-7">
                <h2 className="type-wide text-lg">By month</h2>
                <div className="mt-4">
                  <IncomeChart months={summary.months} currency={scan.currency} />
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="card p-6">
                  <h2 className="type-wide text-lg">Who vouches for it</h2>
                  <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-paper-2">
                    {(["payer_confirmed", "known_payer", "self_declared"] as Trust[]).map((t) => (
                      <div key={t} className={TRUST_META[t].bg} style={{ width: `${summary.total > 0 ? (summary.byTrust[t] / summary.total) * 100 : 0}%` }} />
                    ))}
                  </div>
                  <dl className="mt-4 space-y-3 text-sm">
                    {(["payer_confirmed", "known_payer", "self_declared"] as Trust[]).map((t) => (
                      <div key={t} className="flex items-center justify-between gap-3" title={TRUST_META[t].explain}>
                        <dt className="flex items-center gap-2 text-ink-2">
                          <span className={`h-2.5 w-2.5 rounded-full ${TRUST_META[t].bg}`} />
                          {TRUST_META[t].label}
                        </dt>
                        <dd className="tnum font-semibold">
                          {formatMoney(summary.byTrust[t], scan.currency)}
                          <span className="ml-2 font-normal text-ink-3">{summary.total ? Math.round((summary.byTrust[t] / summary.total) * 100) : 0}%</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-4 text-xs text-ink-3">
                    Paid by a DAO or client? <Link className="underline" href="/confirm">Ask them to confirm</Link> and those lines move up.
                  </p>
                </div>
                <div className="card p-6">
                  <h2 className="type-wide text-lg">Top payers</h2>
                  <ul className="mt-4 space-y-3">
                    {payers.slice(0, 5).map((p) => (
                      <li key={p.label}>
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${TRUST_META[p.trust].bg}`} />
                            <span className="truncate font-medium">{p.label}</span>
                            <span className="shrink-0 text-ink-3">×{p.count}</span>
                          </span>
                          <span className="tnum shrink-0 font-semibold">{formatMoney(p.total, scan.currency, { compact: true })}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-2">
                          <div className={`h-full rounded-full ${TRUST_META[p.trust].bg}`} style={{ width: `${(p.total / (payers[0]?.total || 1)) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                    {payers.length === 0 && <li className="text-sm text-ink-3">No income counted yet.</li>}
                  </ul>
                </div>
              </div>

              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
                  <div className="seg">
                    <button type="button" aria-pressed={tab === "in"} onClick={() => setTab("in")}>
                      Counted ({included.length})
                    </button>
                    <button type="button" aria-pressed={tab === "out"} onClick={() => setTab("out")}>
                      Left out ({excluded.length})
                    </button>
                  </div>
                  <input className="field h-10 sm:ml-auto sm:max-w-[240px]" placeholder="Search token or payer" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search payments" />
                </div>
                {tab === "in" ? (
                  <LinesTable lines={included.filter(filter)} currency={scan.currency} live={isLive} chain={scan.chain} onSel={setSel} />
                ) : (
                  <ExcludedTable lines={excluded.filter(filter)} currency={scan.currency} live={isLive} chain={scan.chain} onSel={setSel} />
                )}
              </div>
            </div>

            <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
              <div className="text-sm font-semibold text-ink-2">Statement preview</div>
              <DoxxiSheet
                compact
                earner={scan.address}
                chainName={CHAINS[scan.chain].name}
                period={`${dateFmt(range.from)} – ${dateFmt(range.to)}`}
                currency={scan.currency}
                total={summary.total}
                monthlyAverage={summary.monthlyAverage}
                payments={summary.lineCount}
                payers={summary.payerCount}
                stamp="draft"
                maxRows={5}
                rows={included.map((l) => ({
                  key: l.id,
                  date: shortDate(l.timestamp),
                  payer: l.payerLabel ?? shortAddr(l.payer, 4),
                  received: `${amountFmt(l.amount)} ${l.symbol}`,
                  value: l.value,
                  trust: l.trust,
                }))}
              />
              <div className="card p-5">
                {phase.kind === "error" && (
                  <div className="mb-3">
                    <Notice tone="error">{phase.message}</Notice>
                  </div>
                )}
                {!walletMatches && scan.dataSource === "live" && !publicKey ? (
                  <WalletButton className="btn btn-primary h-12 w-full" label={scanEvm ? "Connect a Solana wallet to sign" : "Connect to sign"} />
                ) : (
                  <button className="btn btn-stamp h-12 w-full text-base" disabled={summary.lineCount === 0 || busy} onClick={issue}>
                    {busy && <span className="spinner" aria-hidden />}
                    {phase.kind === "proving" ? "Sign in your EVM wallet…" : phase.kind === "building" ? "Re-checking prices…" : phase.kind === "signing" ? "Approve in your wallet…" : phase.kind === "confirming" ? "Writing to Solana…" : "Sign and issue statement"}
                  </button>
                )}
                <ol className="mt-4 space-y-2 text-[0.8125rem] text-ink-2">
                  {scanEvm && <li>0. Your {CHAINS[scan.chain].name} wallet signs a message proving it&apos;s yours.</li>}
                  <li>1. Doxxi re-prices every payment on the server.</li>
                  <li>2. You sign{scanEvm ? " with your Solana wallet" : ""}; Doxxi co-signs the valuation.</li>
                  <li>3. The fingerprint is written to Solana (≈ 0.002 SOL rent).</li>
                </ol>
                {!walletMatches && publicKey && scan.dataSource === "live" && !scanEvm && (
                  <p className="mt-3 text-xs text-warn">The connected wallet isn&apos;t the one you scanned. Only the owner can sign, but you can get a wallet report below.</p>
                )}
              </div>
              <ReportPurchase
                disabled={summary.lineCount === 0 || busy || scanning}
                request={{
                  chain: scan.chain,
                  address: scan.address,
                  from: range.from,
                  to: range.to,
                  currency: scan.currency,
                  ownWallets,
                  demo: scan.dataSource === "demo",
                  selections,
                }}
              />
            </aside>
          </div>

          {phase.kind !== "done" && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur lg:hidden">
              <div className="mx-auto flex max-w-7xl items-center gap-3 px-5 py-3">
                <div className="mr-auto text-sm">
                  <div className="type-figure text-lg leading-tight">{formatMoney(summary.total, scan.currency)}</div>
                  <div className="text-ink-2">{summary.lineCount} payments</div>
                </div>
                <button className="btn btn-stamp" disabled={summary.lineCount === 0 || busy} onClick={issue}>
                  {busy && <span className="spinner" aria-hidden />}
                  Sign and issue
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {busy && <ProgressDialog phase={phase.kind} evm={scanEvm} />}
      {phase.kind === "done" && <IssuedPanel account={phase.account} sig={phase.sig} demo={phase.demo} onClose={() => setPhase({ kind: "idle" })} />}
    </div>
  );
}

function OwnWallets({
  ownWallets,
  setOwnWallets,
  ownInput,
  setOwnInput,
}: {
  ownWallets: string[];
  setOwnWallets: (f: (w: string[]) => string[]) => void;
  ownInput: string;
  setOwnInput: (s: string) => void;
}) {
  return (
    <div className="mt-3">
      <div className="flex gap-2">
        <input className="field type-mono" placeholder="Another wallet you own" value={ownInput} onChange={(e) => setOwnInput(e.target.value.trim())} spellCheck={false} aria-label="Another wallet you own" />
        <button
          type="button"
          className="btn btn-ghost shrink-0"
          disabled={!isAddress(ownInput) || ownWallets.includes(ownInput)}
          onClick={() => {
            setOwnWallets((w) => [...w, ownInput]);
            setOwnInput("");
          }}
        >
          Add
        </button>
      </div>
      <p className="mt-1.5 text-xs text-ink-3">Money moved between your own wallets isn&apos;t income, so it&apos;s left out.</p>
      {ownWallets.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {ownWallets.map((w) => (
            <li key={w} className="chip bg-paper-2">
              <span className="type-mono">{shortAddr(w, 5)}</span>
              <button type="button" className="text-ink-3 hover:text-alert" onClick={() => setOwnWallets((x) => x.filter((y) => y !== w))} aria-label={`Remove ${w}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PayerCell({ l, live, chain }: { l: IncomeLine; live: boolean; chain: ChainId }) {
  const name = l.payerLabel ?? shortAddr(l.payer, 5);
  return live ? (
    <a href={addressUrl(chain, l.payer)} target="_blank" rel="noreferrer" className={`hover:underline ${l.payerLabel ? "" : "type-mono"}`}>
      {name}
    </a>
  ) : (
    <span className={l.payerLabel ? "" : "type-mono"}>{name}</span>
  );
}

function LinesTable({ lines, currency, live, chain, onSel }: { lines: IncomeLine[]; currency: string; live: boolean; chain: ChainId; onSel: (id: string, s: Selection) => void }) {
  if (lines.length === 0) return <div className="p-6 text-sm text-ink-2">Nothing here.</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm [&_td]:pr-4 [&_th]:pr-4">
        <thead className="text-left text-xs text-ink-2">
          <tr className="border-b border-line">
            <th className="w-12 py-3 pl-4">
              <span className="sr-only">Include</span>
            </th>
            <th className="py-3 font-medium">Date</th>
            <th className="py-3 font-medium">Received</th>
            <th className="py-3 font-medium">Paid by</th>
            <th className="py-3 text-center font-medium">Price</th>
            <th className="py-3 text-right font-medium">Value</th>
            <th className="py-3 font-medium">Trust</th>
            <th className="py-3 font-medium">Category</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-line/70 last:border-0 hover:bg-paper/60">
              <td className="py-2.5 pl-4">
                <input type="checkbox" checked onChange={() => onSel(l.id, { included: false })} className="h-4 w-4 accent-[var(--color-stamp)]" aria-label={`Exclude payment from ${l.payerLabel ?? l.payer}`} />
              </td>
              <td className="whitespace-nowrap py-2.5 text-ink-2 tnum">
                {live ? (
                  <a href={txUrl(chain, l.signature)} target="_blank" rel="noreferrer" className="hover:underline">
                    {dateFmt(l.timestamp)}
                  </a>
                ) : (
                  dateFmt(l.timestamp)
                )}
              </td>
              <td className="whitespace-nowrap py-2.5" title={l.tokenName}>
                <span className="flex items-center gap-2">
                  <TokenAvatar symbol={l.symbol} size={24} />
                  <span className="tnum">{amountFmt(l.amount)}</span>
                  <span className="font-semibold">{l.symbol}</span>
                </span>
              </td>
              <td className="max-w-[180px] truncate py-2.5">
                <PayerCell l={l} live={live} chain={chain} />
              </td>
              <td className="py-2.5 text-center" title={l.priceSource}>
                <GradeBadge grade={l.grade} />
              </td>
              <td className="whitespace-nowrap py-2.5 text-right font-semibold tnum">{formatMoney(l.value, currency)}</td>
              <td className="py-2.5">
                <TrustBadge trust={l.trust} />
              </td>
              <td className="py-2.5">
                <select
                  className="h-8 rounded-lg bg-transparent px-1.5 text-sm shadow-[inset_0_0_0_1px_var(--color-rule)] focus:shadow-[inset_0_0_0_2px_var(--color-stamp)] focus:outline-none"
                  value={l.category}
                  onChange={(e) => onSel(l.id, { category: e.target.value as Category })}
                  aria-label="Category"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExcludedTable({ lines, currency, live, chain, onSel }: { lines: IncomeLine[]; currency: string; live: boolean; chain: ChainId; onSel: (id: string, s: Selection) => void }) {
  if (lines.length === 0) return <div className="p-6 text-sm text-ink-2">Nothing was left out.</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] text-sm text-ink-2 [&_td]:pr-4">
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-line/70 last:border-0">
              <td className="whitespace-nowrap py-2.5 pl-4 tnum">{dateFmt(l.timestamp)}</td>
              <td className="whitespace-nowrap py-2.5">
                <span className="flex items-center gap-2">
                  <TokenAvatar symbol={l.symbol} size={22} />
                  <span className="tnum">{amountFmt(l.amount)}</span> {l.symbol}
                </span>
              </td>
              <td className="max-w-[160px] truncate py-2.5">
                <PayerCell l={l} live={live} chain={chain} />
              </td>
              <td className="whitespace-nowrap py-2.5 text-right tnum">{l.value ? formatMoney(l.value, currency) : "—"}</td>
              <td className="py-2.5">
                {l.exclusion === "user_excluded" ? (
                  <button className="font-semibold text-ink underline" onClick={() => onSel(l.id, { included: true })}>
                    Count it again
                  </button>
                ) : (
                  <span className="chip bg-paper-2 text-ink-2">{EXCLUSION_LABELS[l.exclusion!]}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProgressDialog({ phase, evm }: { phase: string; evm: boolean }) {
  const steps = [
    ...(evm ? [{ id: "proving", label: "Proving you own the EVM wallet" }] : []),
    { id: "building", label: "Re-checking every price on the server" },
    { id: "signing", label: "Waiting for your wallet's signature" },
    { id: "confirming", label: "Writing the fingerprint to Solana" },
  ];
  const at = steps.findIndex((s) => s.id === phase);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal aria-label="Issuing statement">
      <div className="card w-full max-w-sm p-6">
        <h2 className="type-wide text-xl">Issuing your statement</h2>
        <ol className="mt-4 space-y-3">
          {steps.map((s, i) => (
            <li key={s.id} className={`flex items-center gap-3 text-sm ${i > at ? "text-ink-3" : ""}`}>
              <span className={`grid h-6 w-6 place-items-center rounded-full text-[0.7rem] ${i < at ? "bg-known text-white" : i === at ? "bg-stamp-soft text-stamp" : "bg-paper-2"}`}>
                {i < at ? "✓" : i === at ? <span className="spinner h-3 w-3" /> : i + 1}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function IssuedPanel({ account, sig, demo, onClose }: { account: string; sig: string | null; demo: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const base = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== "undefined" ? window.location.origin : "");
  const url = `${base}/verify/${account}`;
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: "#0f1f18", light: "#f9fbf7" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/45 p-4 backdrop-blur-[2px]" role="dialog" aria-modal aria-labelledby="issued-title">
      <div className="doc guilloche perforated relative w-full max-w-lg px-7 pb-7 pt-10 [--perf-bg:transparent]">
        <div className={`stamp stamp-land absolute right-7 top-8 ${sig ? "text-stamp" : "text-ink-3"}`}>
          <span className="text-[0.625rem]">{sig ? "Anchored" : "Created"}</span>
          <span className="text-base">{sig ? (demo ? "DEMO DATA" : "ON SOLANA") : "DEMO"}</span>
        </div>
        <h2 id="issued-title" className="type-display max-w-[13ch] text-3xl">
          {sig ? "Statement issued." : "Demo statement created."}
        </h2>
        <p className="mt-3 max-w-xs text-ink-2">
          {sig ? "Share the link or the QR code. Anyone can check it matches the record on Solana." : "This server isn't set up to anchor statements, so this one isn't onchain."}
        </p>
        <div className="mt-6 flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR code for the verification link" width={112} height={112} className="rounded-lg" />}
          <div className="min-w-0 flex-1">
            <div className="type-mono truncate rounded-lg bg-surface px-3 py-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--color-rule)]">{url}</div>
            <button className="btn btn-primary mt-2 h-9 w-full text-sm" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href={`/verify/${account}`} className="btn btn-stamp">
            Open statement
          </Link>
          <a href={`/api/v1/statements/${account}/pdf`} target="_blank" rel="noreferrer" className="btn btn-ghost">
            Download PDF
          </a>
          <button className="btn btn-quiet ml-auto" onClick={onClose}>
            Close
          </button>
        </div>
        {sig && (
          <a href={explorerTx(sig)} target="_blank" rel="noreferrer" className="mt-4 block text-sm text-ink-2 underline">
            View the transaction on Solana Explorer
          </a>
        )}
      </div>
    </div>
  );
}
