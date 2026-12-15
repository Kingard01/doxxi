"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { useState } from "react";
import { Notice, TrustBadge } from "@/components/ui";
import { WalletButton } from "@/components/wallet-button";
import { explorerTx, shortAddr } from "@/lib/constants";
import { formatMoney } from "@/lib/currencies";
import { confirmPaymentIx } from "@/lib/program";
import { CATEGORIES, type Category, type IncomeLine } from "@/lib/types";
import { readJson } from "@/lib/read-json";

const PER_TX = 5;

export function ConfirmPayments() {
  const { publicKey, signAllTransactions, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [earner, setEarner] = useState("");
  const [demo, setDemo] = useState(false);
  const [lines, setLines] = useState<IncomeLine[] | null>(null);
  const [picked, setPicked] = useState<Record<string, Category>>({});
  const [busy, setBusy] = useState<"find" | "sign" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string[] | null>(null);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey) return;
    setError(null);
    setDone(null);
    setBusy("find");
    try {
      const to = Math.floor(Date.now() / 1000);
      const res = await fetch("/api/v1/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payer: publicKey.toBase58(), earner: earner.trim(), from: to - 365 * 86400, to, demo }),
      });
      const json = await readJson(res);
      if (!res.ok) throw new Error(json.error ?? "Could not load payments");
      setLines(json.lines);
      setPicked({});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!publicKey || !lines) return;
    const chosen = lines.filter((l) => picked[l.id]);
    setBusy("sign");
    setError(null);
    try {
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const txs: Transaction[] = [];
      for (let i = 0; i < chosen.length; i += PER_TX) {
        const tx = new Transaction({ feePayer: publicKey, recentBlockhash: blockhash });
        for (const l of chosen.slice(i, i + PER_TX)) {
          tx.add(
            confirmPaymentIx(publicKey, {
              signature: l.signature,
              earner: new PublicKey(earner.trim()),
              mint: new PublicKey(l.mint),
              amount: BigInt(l.rawAmount),
              category: CATEGORIES.find((c) => c.id === picked[l.id])!.code,
            }),
          );
        }
        txs.push(tx);
      }
      const sigs: string[] = [];
      if (signAllTransactions) {
        const signed = await signAllTransactions(txs);
        for (const s of signed) sigs.push(await connection.sendRawTransaction(s.serialize()));
      } else {
        for (const t of txs) sigs.push(await sendTransaction(t, connection));
      }
      await Promise.all(sigs.map((s) => connection.confirmTransaction(s, "confirmed")));
      setDone(sigs);
      setLines((ls) => ls?.map((l) => (picked[l.id] ? { ...l, trust: "payer_confirmed", category: picked[l.id] } : l)) ?? null);
      setPicked({});
    } catch (e) {
      const msg = (e as Error).message;
      setError(/reject|denied|cancel/i.test(msg) ? "You cancelled the signature in your wallet." : msg);
    } finally {
      setBusy(null);
    }
  }

  const count = Object.keys(picked).length;

  if (!publicKey) {
    return (
      <div className="card max-w-xl p-8">
        <h2 className="type-wide text-xl">Connect the wallet you paid from</h2>
        <p className="mt-2 text-ink-2">
          Confirmations are tied to the paying wallet, so only the real payer can make one. Multisig? Connect a member wallet
          of a Squads vault and propose it there.
        </p>
        <div className="mt-6">
          <WalletButton className="btn btn-primary" />
        </div>
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={find} className="card flex max-w-3xl flex-wrap items-end gap-3 p-5">
        <div className="min-w-[260px] flex-1">
          <label className="field-label" htmlFor="earner">
            Who did you pay?
          </label>
          <input id="earner" className="field type-mono" placeholder="Their Solana address" value={earner} onChange={(e) => setEarner(e.target.value)} spellCheck={false} />
        </div>
        <button className="btn btn-primary" disabled={busy !== null || earner.trim().length < 32}>
          {busy === "find" && <span className="spinner" aria-hidden />}
          Find my payments to them
        </button>
        <label className="flex w-full items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-stamp)]" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
          Use demo data (shows you as one of the demo earner&apos;s bounty payers)
        </label>
      </form>

      {error && (
        <div className="mt-6 max-w-3xl">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {done && (
        <div className="mt-6 max-w-3xl">
          <Notice>
            Confirmed. These payments now count as payer-confirmed on any statement the earner issues.{" "}
            {done.map((s) => (
              <a key={s} className="ml-1 underline" href={explorerTx(s)} target="_blank" rel="noreferrer">
                {shortAddr(s, 5)}
              </a>
            ))}
          </Notice>
        </div>
      )}

      {lines && (
        <div className="mt-8">
          {lines.length === 0 ? (
            <Notice>No payments from {shortAddr(publicKey.toBase58())} to this wallet in the last 12 months.</Notice>
          ) : (
            <>
              <div className="card overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm [&_td]:pr-4 [&_th]:pr-4">
                  <thead className="text-left text-xs text-ink-2">
                    <tr className="border-b border-rule">
                      <th className="w-10 py-3 pl-4"><span className="sr-only">Select</span></th>
                      <th className="py-3 font-medium">Date</th>
                      <th className="py-3 font-medium">You sent</th>
                      <th className="py-3 text-right font-medium">Worth then</th>
                      <th className="py-3 pl-6 font-medium">Status</th>
                      <th className="py-3 pr-4 font-medium">What it was for</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => {
                      const confirmed = l.trust === "payer_confirmed";
                      return (
                        <tr key={l.id} className="border-b border-rule/60 last:border-0">
                          <td className="py-2.5 pl-4">
                            <input
                              type="checkbox"
                              disabled={confirmed}
                              checked={confirmed || !!picked[l.id]}
                              onChange={(e) =>
                                setPicked((p) => {
                                  const n = { ...p };
                                  if (e.target.checked) n[l.id] = "bounty";
                                  else delete n[l.id];
                                  return n;
                                })
                              }
                              className="h-4 w-4 accent-[var(--color-stamp)]"
                              aria-label="Confirm this payment"
                            />
                          </td>
                          <td className="py-2.5 text-ink-2 tnum">{new Date(l.timestamp * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })}</td>
                          <td className="py-2.5 tnum">
                            {l.amount.toLocaleString("en-US", { maximumFractionDigits: 4 })} <span className="font-semibold">{l.symbol}</span>
                          </td>
                          <td className="py-2.5 text-right tnum">{l.valueUsd != null ? formatMoney(l.valueUsd, "USD") : "—"}</td>
                          <td className="py-2.5 pl-6">{confirmed ? <TrustBadge trust="payer_confirmed" /> : <span className="text-ink-3">Not confirmed</span>}</td>
                          <td className="py-2.5 pr-4">
                            {picked[l.id] ? (
                              <select
                                className="h-8 rounded-md bg-transparent px-1.5 text-sm shadow-[inset_0_0_0_1px_var(--color-rule)]"
                                value={picked[l.id]}
                                onChange={(e) => setPicked((p) => ({ ...p, [l.id]: e.target.value as Category }))}
                                aria-label="Category"
                              >
                                {CATEGORIES.map((c) => (
                                  <option key={c.id} value={c.id}>{c.label}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-ink-3">{confirmed ? CATEGORIES.find((c) => c.id === l.category)?.label : "—"}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <button className="btn btn-stamp h-12 px-6" disabled={count === 0 || busy !== null} onClick={confirm}>
                  {busy === "sign" && <span className="spinner" aria-hidden />}
                  {count === 0 ? "Select payments to confirm" : `Confirm ${count} ${count === 1 ? "payment" : "payments"}`}
                </button>
                <span className="text-sm text-ink-2">Each confirmation stores a small record on Solana, about 0.0022 SOL in rent.</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
