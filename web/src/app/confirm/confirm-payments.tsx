"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useState } from "react";
import { Notice, TrustBadge } from "@/components/ui";
import { WalletButton } from "@/components/wallet-button";
import { shortAddr } from "@/lib/constants";
import { formatMoney } from "@/lib/currencies";
import { CATEGORIES, type Category, type IncomeLine } from "@/lib/types";

export function ConfirmPayments() {
  const { publicKey } = useWallet();
  const [earner, setEarner] = useState("");
  const [demo, setDemo] = useState(false);
  const [lines, setLines] = useState<IncomeLine[] | null>(null);
  const [picked, setPicked] = useState<Record<string, Category>>({});
  const [busy, setBusy] = useState<"find" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey) return;
    setError(null);
    setBusy("find");
    try {
      const to = Math.floor(Date.now() / 1000);
      const res = await fetch("/api/v1/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payer: publicKey.toBase58(), earner: earner.trim(), from: to - 365 * 86400, to, demo }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not load payments");
      setLines(json.lines);
      setPicked({});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!publicKey) {
    return (
      <div className="card max-w-xl p-8">
        <h2 className="type-wide text-xl">Connect the wallet you paid from</h2>
        <p className="mt-2 text-ink-2">
          USDC is collected when the statement is issued. This page lists transfers from the connected wallet.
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
              <div className="mt-5">
                <Notice>USDC is collected when the statement is issued. This program has no separate confirmation instruction.</Notice>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
