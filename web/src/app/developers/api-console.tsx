"use client";

import { useState } from "react";
import { PRICES_USDC, usd } from "@/lib/prices";

const DEMO_WALLET = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

const PATHS = { threshold: "/api/v1/verify/threshold", income: "/api/v1/verify/income" } as const;

/** Only call from event handlers: reads the clock. */
function bodies() {
  const to = Math.floor(Date.now() / 1000);
  return {
    threshold: { path: "/api/v1/verify/threshold", body: { wallet: DEMO_WALLET, currency: "NGN", monthlyMin: 500000, months: 3, minTrust: "any", demo: true } },
    income: { path: "/api/v1/verify/income", body: { address: DEMO_WALLET, from: to - 183 * 86400, to, currency: "INR", detail: false, demo: true } },
  };
}

/** Live console against this server. `demo: true` requests are free; remove it to see the 402 payment flow. */
export function ApiConsole() {
  const [ep, setEp] = useState<"threshold" | "income">("threshold");
  const [text, setText] = useState(() => JSON.stringify({ wallet: DEMO_WALLET, currency: "NGN", monthlyMin: 500000, months: 3, minTrust: "any", demo: true }, null, 2));
  const [res, setRes] = useState<{ status: number; body: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const r = await fetch(PATHS[ep], { method: "POST", headers: { "content-type": "application/json" }, body: text });
      const t = await r.text();
      let pretty = t;
      try {
        pretty = JSON.stringify(JSON.parse(t), null, 2);
      } catch {
        /* not JSON */
      }
      setRes({ status: r.status, body: pretty });
    } catch (e) {
      setRes({ status: 0, body: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <div className="seg">
          {(["threshold", "income"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={ep === k}
              onClick={() => {
                setEp(k);
                setText(JSON.stringify(bodies()[k].body, null, 2));
                setRes(null);
              }}
            >
              {k === "threshold" ? `Threshold · ${usd(PRICES_USDC.threshold)}` : `Income · ${usd(PRICES_USDC.income)}`}
            </button>
          ))}
        </div>
        <code className="type-mono text-ink-2">POST {PATHS[ep]}</code>
        <button className="btn btn-stamp ml-auto h-10 text-sm" onClick={send} disabled={busy}>
          {busy && <span className="spinner" aria-hidden />}
          Send request
        </button>
      </div>
      <div className="grid md:grid-cols-2">
        <textarea
          className="type-mono min-h-[280px] w-full resize-y bg-night p-4 text-[0.8125rem] leading-relaxed text-paper/90 outline-none"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          aria-label="Request body"
        />
        <div className="min-h-[280px] bg-night-2 p-4">
          {res ? (
            <>
              <span className={`chip ${res.status === 200 ? "bg-stamp text-white" : res.status === 402 ? "bg-warn-soft text-warn" : "bg-alert-soft text-alert"}`}>
                HTTP {res.status || "error"}
              </span>
              <pre className="type-mono mt-3 max-h-[420px] overflow-auto whitespace-pre text-[0.8125rem] leading-relaxed text-paper/90">{res.body}</pre>
            </>
          ) : (
            <p className="text-sm text-paper/60">The response appears here. With &quot;demo&quot;: true the call is free; remove it to see the 402 payment requirements.</p>
          )}
        </div>
      </div>
    </div>
  );
}
