import Link from "next/link";
import { addressUrl, chainName } from "@/lib/chains";
import { explorerAddress, explorerTx, shortAddr } from "@/lib/constants";
import { formatMoney } from "@/lib/currencies";
import type { Verdict } from "@/lib/server/statements";
import { CATEGORIES } from "@/lib/types";
import { DoxxiSheet, type StampKind } from "./doxxi-sheet";
import { TRUST_META } from "./ui";

const fmtDate = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function headline(v: Verdict): { title: string; body: string; tone: "ok" | "warn" | "bad" | "info" } {
  const demo = v.document?.dataSource === "demo";
  switch (v.status) {
    case "report":
      return demo
        ? { title: "Demo wallet report.", body: "A genuine Doxxi report, but built from made-up data for demonstration.", tone: "warn" }
        : {
            title: "Genuine third-party wallet report.",
            body: "Doxxi prepared this report from public chain data and signed it, and it hasn't been changed. The wallet's owner didn't sign it, so it shows what the wallet received, not who controls it.",
            tone: "info",
          };
    case "valid":
      return demo
        ? { title: "Genuine, but built from demo data.", body: "The record on Solana matches, but the payments in it are made up for demonstration.", tone: "warn" }
        : {
            title: "This statement is genuine.",
            body: `It matches the record written to Solana on ${v.onchain ? fmtDate(v.onchain.createdAt) : "issue"}, signed by the earner and co-signed by Doxxi.`,
            tone: "ok",
          };
    case "tampered":
      return { title: "This statement has been changed.", body: "Its contents don't match the fingerprint recorded on Solana. Don't rely on it.", tone: "bad" };
    case "revoked":
      return { title: "The earner withdrew this statement.", body: "It was valid when issued, but its owner has revoked it onchain.", tone: "bad" };
    case "demo":
      return { title: "Demo statement, not anchored.", body: "It was created on a server without a Solana issuer key, so there's nothing onchain to check it against.", tone: "warn" };
    case "unanchored":
      return { title: "Not anchored on Solana yet.", body: "The earner created this statement but hasn't signed it onchain. Ask them to finish issuing it.", tone: "warn" };
    default:
      return { title: "No statement at this address.", body: "Check the link or QR code you were given.", tone: "bad" };
  }
}

function stampFor(v: Verdict): StampKind | null {
  if (v.status === "valid") return v.document?.dataSource === "demo" ? "anchored-demo" : "verified";
  if (v.status === "tampered") return "tampered";
  if (v.status === "revoked") return "revoked";
  if (v.status === "demo") return "demo";
  if (v.status === "unanchored") return "draft";
  if (v.status === "report") return v.document?.dataSource === "demo" ? "demo" : "report";
  return null;
}

export function VerdictView({ v, uploaded = false, qr = null, extra }: { v: Verdict; uploaded?: boolean; qr?: string | null; extra?: React.ReactNode }) {
  const h = headline(v);
  const d = v.document;
  const tone =
    h.tone === "ok"
      ? { box: "bg-stamp text-white", icon: "✓", sub: "text-white/80" }
      : h.tone === "info"
        ? { box: "bg-ink text-white", icon: "i", sub: "text-white/80" }
        : h.tone === "warn"
          ? { box: "bg-warn-soft text-warn", icon: "!", sub: "text-warn/80" }
          : { box: "bg-alert text-white", icon: "✕", sub: "text-white/85" };
  const live = d?.dataSource === "live";
  const isReport = d?.kind === "report";
  const walletChain = d?.subject?.chain ?? d?.chain ?? "solana";
  const passed = v.checks.filter((c) => c.ok === true).length;

  return (
    <div>
      <div className={`rounded-[22px] p-6 sm:p-8 ${tone.box}`}>
        <div className="flex flex-wrap items-start gap-5">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/20 text-2xl font-bold" aria-hidden>
            {tone.icon}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="type-display text-[1.9rem] sm:text-[2.5rem]">{h.title}</h1>
            <p className={`mt-2 max-w-2xl ${tone.sub}`}>{h.body}</p>
            {uploaded && <p className={`mt-1 text-sm ${tone.sub}`}>Checked the file you uploaded, not Doxxi&apos;s copy.</p>}
          </div>
          {v.checks.length > 0 && (
            <div className="rounded-xl bg-white/15 px-4 py-3 text-right">
              <div className="type-figure text-2xl leading-none">
                {passed}/{v.checks.length}
              </div>
              <div className={`text-xs ${tone.sub}`}>checks passed</div>
            </div>
          )}
        </div>
      </div>

      {d && (
        <div className="mt-8 grid gap-8 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <DoxxiSheet
              earner={d.subject?.address ?? d.earner}
              chainName={chainName(walletChain)}
              period={`${fmtDate(d.period.start)} – ${fmtDate(d.period.end)} · valued in ${d.currency}`}
              currency={d.currency}
              total={Number(d.totals.total)}
              monthlyAverage={Number(d.totals.monthlyAverage)}
              payments={d.totals.lineCount}
              payers={d.totals.payerCount}
              stamp={stampFor(v)}
              animateStamp
              maxRows={60}
              qr={qr}
              statementNo={d.statementId.slice(-6)}
              rows={d.lines.map((l, i) => ({
                key: `${l.signature}:${i}`,
                date: new Date(l.timestamp * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }),
                payer: l.payerLabel ?? shortAddr(l.payer, 4),
                received: `${Number(l.amount).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${l.symbol}`,
                value: Number(l.value),
                trust: l.trust,
              }))}
              footer={
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {(["payer_confirmed", "known_payer", "self_declared"] as const).map((t) => (
                    <span key={t} className="inline-flex items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${TRUST_META[t].bg}`} />
                      {TRUST_META[t].label} {formatMoney(Number(d.totals.byTrust[t]), d.currency)}
                    </span>
                  ))}
                </div>
              }
            />
            {Object.keys(d.totals.byCategory).length > 0 && (
              <div className="card mt-6 p-5">
                <h2 className="type-wide text-base">By category</h2>
                <dl className="mt-3 grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
                  {Object.entries(d.totals.byCategory).map(([k, val]) => (
                    <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5">
                      <dt className="text-ink-2">{CATEGORIES.find((c) => c.id === k)?.label ?? k}</dt>
                      <dd className="font-semibold tnum">{formatMoney(Number(val), d.currency)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>

          <aside className="space-y-6">
            <div className="card p-5">
              <h2 className="type-wide text-lg">What was checked</h2>
              <ul className="mt-3">
                {v.checks.map((c) => (
                  <li key={c.id} className="flex gap-3 border-t border-line py-3 first:border-0">
                    <span
                      className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.72rem] font-bold text-white ${c.ok === true ? "bg-stamp" : c.ok === false ? "bg-alert" : "bg-ink-3"}`}
                      aria-label={c.ok === true ? "passed" : c.ok === false ? "failed" : "not applicable"}
                    >
                      {c.ok === true ? "✓" : c.ok === false ? "✕" : "–"}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium">{c.label}</div>
                      {c.detail && <div className="type-mono mt-0.5 break-all text-ink-2">{c.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {extra}

            {isReport ? (
              <div className="card p-5">
                <h2 className="type-wide text-lg">About this report</h2>
                <dl className="mt-3 space-y-3 text-sm">
                  <Fact label={`Wallet (${chainName(walletChain)})`}>
                    {live ? (
                      <a className="type-mono break-all hover:underline" href={addressUrl(walletChain, d.earner)} target="_blank" rel="noreferrer">
                        {d.earner}
                      </a>
                    ) : (
                      <span className="type-mono break-all">{d.earner}</span>
                    )}
                  </Fact>
                  <Fact label="Report id">
                    <span className="type-mono break-all">{v.account}</span>
                  </Fact>
                  {v.report?.payment && (
                    <Fact label={`Paid in ${v.report.payment.asset}`}>
                      <a className="type-mono break-all hover:underline" href={explorerTx(v.report.payment.signature, d.cluster)} target="_blank" rel="noreferrer">
                        {shortAddr(v.report.payment.signature, 10)}
                      </a>
                    </Fact>
                  )}
                  <Fact label="Signed by the Doxxi issuer">
                    <span className="type-mono break-all">{d.issuer}</span>
                  </Fact>
                  <Fact label="Document fingerprint (SHA-256)">
                    <span className="type-mono break-all">{v.computedHash}</span>
                  </Fact>
                </dl>
                <p className="mt-4 text-xs text-ink-3">
                  Anyone can buy a report for any wallet. To prove a wallet is theirs, its owner issues a signed Doxxi statement instead.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <a className="btn btn-primary h-10 text-sm" href={`/api/v1/statements/${v.account}/pdf`} target="_blank" rel="noreferrer">
                    Download PDF
                  </a>
                  <a className="btn btn-ghost h-10 text-sm" href={`/api/v1/statements/${v.account}?format=document`} download={`doxxi-report-${v.account.slice(0, 8)}.json`}>
                    Report JSON
                  </a>
                </div>
              </div>
            ) : (
            <div className="card p-5">
              <h2 className="type-wide text-lg">Record on Solana</h2>
              <dl className="mt-3 space-y-3 text-sm">
                <Fact label="Statement account">
                  <a className="type-mono break-all hover:underline" href={explorerAddress(v.account, d.cluster)} target="_blank" rel="noreferrer">
                    {v.account}
                  </a>
                </Fact>
                {v.txSignature && (
                  <Fact label="Issued in transaction">
                    <a className="type-mono break-all hover:underline" href={explorerTx(v.txSignature, d.cluster)} target="_blank" rel="noreferrer">
                      {shortAddr(v.txSignature, 10)}
                    </a>
                  </Fact>
                )}
                {d.subject && (
                  <Fact label={`Income wallet (${chainName(d.subject.chain)})`}>
                    {live ? (
                      <a className="type-mono break-all hover:underline" href={addressUrl(d.subject.chain, d.subject.address)} target="_blank" rel="noreferrer">
                        {d.subject.address}
                      </a>
                    ) : (
                      <span className="type-mono break-all">{d.subject.address}</span>
                    )}
                  </Fact>
                )}
                <Fact label={d.subject ? "Signed by (Solana wallet)" : "Earner"}>
                  {d.subject ? (
                    <a className="type-mono break-all hover:underline" href={explorerAddress(d.earner, d.cluster)} target="_blank" rel="noreferrer">
                      {d.earner}
                    </a>
                  ) : live ? (
                    <a className="type-mono break-all hover:underline" href={explorerAddress(d.earner, "mainnet-beta")} target="_blank" rel="noreferrer">
                      {d.earner}
                    </a>
                  ) : (
                    <span className="type-mono break-all">{d.earner}</span>
                  )}
                </Fact>
                <Fact label="Document fingerprint (SHA-256)">
                  <span className="type-mono break-all">{v.computedHash}</span>
                </Fact>
                <Fact label="Network">Solana {d.cluster}</Fact>
              </dl>
              <div className="mt-5 flex flex-wrap gap-2">
                {v.status !== "unanchored" && (
                  <a className="btn btn-primary h-10 text-sm" href={`/api/v1/statements/${v.account}/pdf`} target="_blank" rel="noreferrer">
                    Download PDF
                  </a>
                )}
                <a className="btn btn-ghost h-10 text-sm" href={`/api/v1/statements/${v.account}?format=document`} download={`doxxi-${v.account.slice(0, 8)}.json`}>
                  Statement JSON
                </a>
              </div>
            </div>
            )}

            <details className="card p-5 text-sm text-ink-2">
              <summary className="cursor-pointer font-semibold text-ink">How this {isReport ? "report" : "statement"} was calculated</summary>
              <p className="mt-2 leading-relaxed">{d.methodology}</p>
              <p className="mt-2">
                {isReport
                  ? "Check it: download the JSON, hash it with SHA-256 after sorting keys, and check the Doxxi issuer's Ed25519 signature over that hash — or upload it at "
                  : "Check it without trusting Doxxi: download the JSON, hash it with SHA-256 after sorting keys, and compare it with the account on Solana Explorer — or upload it at "}
                <Link className="underline" href="/verify">
                  /verify
                </Link>
                .
              </p>
            </details>
          </aside>
        </div>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-2">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
