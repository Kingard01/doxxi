"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useState } from "react";
import { Notice } from "@/components/ui";
import { WalletButton } from "@/components/wallet-button";
import { buildPaymentTx, formatAmount, parseQuote, paymentHeader, type PayOption, type Quote } from "@/lib/pay";
import { PRICES_USDC, usd } from "@/lib/prices";
import { readJson } from "@/lib/read-json";

type Phase =
  | { kind: "idle" }
  | { kind: "quoting" }
  | { kind: "choose"; quote: Quote }
  | { kind: "paying"; asset: string }
  | { kind: "confirming" }
  | { kind: "building" }
  | { kind: "done"; id: string }
  | { kind: "error"; message: string };

/** Request body for POST /api/v1/reports: the same scan the page shows, with the same lines ticked. */
export interface ReportRequest {
  chain: string;
  address: string;
  from: number;
  to: number;
  currency: string;
  ownWallets: string[];
  demo: boolean;
  selections: Record<string, unknown>;
}

/** Buy a third-party wallet report (any wallet) with USDC or SOL over HTTP 402. */
export function ReportPurchase({ request, disabled }: { request: ReportRequest; disabled: boolean }) {
  const { publicKey, signTransaction, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  // A payment already made but not yet turned into a report: retrying reuses it, so nobody pays twice.
  const [paid, setPaid] = useState<string | null>(null);
  const price = usd(PRICES_USDC.report);
  const busy = ["quoting", "paying", "confirming", "building"].includes(phase.kind);

  const post = (headers: Record<string, string> = {}) =>
    fetch("/api/v1/reports", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(request) });

  const fail = (e: unknown) => {
    const msg = (e as Error).message ?? String(e);
    setPhase({ kind: "error", message: /reject|denied|cancel/i.test(msg) ? "You cancelled the payment in your wallet." : msg });
  };

  async function start() {
    if (paid) return redeem(paid);
    setPhase({ kind: "quoting" });
    try {
      const res = await post();
      const json = await readJson(res);
      if (res.ok) return setPhase({ kind: "done", id: json.id });
      if (res.status !== 402) throw new Error(json.error ?? `Could not get a price (${res.status})`);
      setPhase({ kind: "choose", quote: parseQuote(json) });
    } catch (e) {
      fail(e);
    }
  }

  async function pay(o: PayOption) {
    if (!publicKey) return;
    try {
      setPhase({ kind: "paying", asset: o.asset });
      const tx = await buildPaymentTx(connection, publicKey, o);
      let sig: string;
      if (signTransaction) sig = await connection.sendRawTransaction((await signTransaction(tx)).serialize());
      else sig = await sendTransaction(tx, connection);
      setPhase({ kind: "confirming" });
      await connection.confirmTransaction({ signature: sig, blockhash: tx.recentBlockhash!, lastValidBlockHeight: tx.lastValidBlockHeight! }, "confirmed");
      const header = paymentHeader(o.token, sig);
      setPaid(header);
      await redeem(header);
    } catch (e) {
      fail(e);
    }
  }

  async function redeem(header: string) {
    setPhase({ kind: "building" });
    try {
      for (let i = 0; i < 6; i++) {
        const res = await post({ "x-payment": header });
        const json = await readJson(res);
        if (res.ok) {
          setPaid(null);
          return setPhase({ kind: "done", id: json.id });
        }
        // The payment can take a moment to show up on the RPC the server reads.
        if (res.status === 402 && /not found/i.test(json.error ?? "")) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        // A 402 here means the payment itself was rejected, so retrying it can't help: start over with a new quote.
        if (res.status === 402) setPaid(null);
        throw new Error(json.error ?? `Could not build the report (${res.status})`);
      }
      throw new Error("Your payment went through but hasn't reached the server yet. Try again in a moment; you won't be charged twice.");
    } catch (e) {
      fail(e);
    }
  }

  if (phase.kind === "done")
    return (
      <div className="card p-5">
        <div className="text-sm font-semibold">Wallet report ready</div>
        <p className="mt-1 text-[0.8125rem] text-ink-2">Signed by Doxxi and labelled as a third-party report. The link is permanent.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a className="btn btn-stamp h-10 text-sm" href={`/api/v1/statements/${phase.id}/pdf`} target="_blank" rel="noreferrer">
            Download PDF
          </a>
          <Link className="btn btn-ghost h-10 text-sm" href={`/verify/${phase.id}`}>
            Open report
          </Link>
        </div>
      </div>
    );

  return (
    <div className="card p-5">
      <div className="text-sm font-semibold">Not your wallet?</div>
      <p className="mt-1 text-[0.8125rem] text-ink-2">
        {request.demo ? (
          "Get a free demo report to see what a third-party wallet report looks like."
        ) : (
          <>
            Get a printable report for any wallet for {price} in USDC or SOL. It&apos;s marked as a third-party report, because the wallet&apos;s owner doesn&apos;t
            sign it.
          </>
        )}
      </p>
      {phase.kind === "error" && (
        <div className="mt-3">
          <Notice tone="error">{phase.message}</Notice>
        </div>
      )}
      {phase.kind === "choose" ? (
        <div className="mt-3 space-y-2">
          {phase.quote.options.map((o) => (
            <button key={o.asset} className="btn btn-primary h-11 w-full" onClick={() => pay(o)}>
              Pay {formatAmount(o)}
            </button>
          ))}
          <button className="btn btn-quiet h-9 w-full text-sm" onClick={() => setPhase({ kind: "idle" })}>
            Cancel
          </button>
          <p className="text-xs text-ink-3">The SOL price is fixed for 10 minutes.</p>
        </div>
      ) : !publicKey && !request.demo ? (
        <WalletButton className="btn btn-ghost mt-3 h-11 w-full" label="Connect a wallet to pay" />
      ) : (
        <button className="btn btn-ghost mt-3 h-11 w-full" disabled={disabled || busy} onClick={start}>
          {busy && <span className="spinner" aria-hidden />}
          {phase.kind === "quoting"
            ? "Getting a price…"
            : phase.kind === "paying"
              ? `Approve the ${phase.asset} payment…`
              : phase.kind === "confirming"
                ? "Confirming payment…"
                : phase.kind === "building"
                  ? "Building your report…"
                  : paid
                    ? "Try again (already paid)"
                    : request.demo
                      ? "Get a demo report"
                      : `Get a wallet report · ${price}`}
        </button>
      )}
    </div>
  );
}
