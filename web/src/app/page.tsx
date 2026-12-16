import Link from "next/link";
import { PRICES_USDC, usd } from "@/lib/prices";
import { DoxxiSheet, type DoxxiRow } from "@/components/doxxi-sheet";
import { GradeBadge, TRUST_META } from "@/components/ui";
import { GRADE_INFO } from "@/lib/pricing-core";
import type { Grade, Trust } from "@/lib/types";

const SAMPLE_ROWS: DoxxiRow[] = [
  { key: "1", date: "01 Nov", payer: "Orbit DAO treasury", received: "2,500 USDC", value: 3_850_000, trust: "known_payer" },
  { key: "2", date: "09 Nov", payer: "6Hqr…Vx2a", received: "800 USDC", value: 1_232_000, trust: "payer_confirmed" },
  { key: "3", date: "15 Nov", payer: "Ecosystem grants", received: "1,800 JUP", value: 2_217_600, trust: "payer_confirmed" },
  { key: "4", date: "22 Nov", payer: "7Fk2…9aQe", received: "6.2 SOL", value: 1_527_680, trust: "self_declared" },
  { key: "5", date: "12 Oct", payer: "4tGm…pL7c", received: "2,000,000 GLOW", value: 1_262_800, trust: "self_declared" },
];

const ASKS = [
  { ask: "Six months of payslips, please.", who: "A landlord in Yaba" },
  { ask: "Show regular income for the last three months.", who: "A visa application" },
  { ask: "Upload bank statements showing your salary.", who: "A loan app" },
  { ask: "Declare your income in local currency.", who: "The tax office" },
];

const COMPARE: { row: string; doxxi: string; snapshot: string }[] = [
  { row: "What it proves", doxxi: "Income over months, payment by payment", snapshot: "A balance on one day" },
  { row: "Valuation", doxxi: "Local currency at the hour each payment arrived", snapshot: "Usually today's price" },
  { row: "Tokens without a listing", doxxi: "Priced from their deepest DEX pool, graded by liquidity", snapshot: "Often left out or zero" },
  { row: "Self-transfers, swaps, round-trips", doxxi: "Detected and left out, with the reason shown", snapshot: "Counted as funds" },
  { row: "Who vouches for each payment", doxxi: "Payer confirmations onchain, known treasuries, or self-declared", snapshot: "The holder only" },
  { row: "Checking it", doxxi: "Anyone re-hashes it against Solana, free", snapshot: "Trust the PDF" },
  { row: "Software access", doxxi: "Pay-per-call API and MCP tools for agents", snapshot: "Manual upload" },
];

const LADDER: { trust: Trust; proves: string }[] = [
  { trust: "payer_confirmed", proves: "The company, DAO or client that paid signed onchain that it was payment for work. It takes them a minute." },
  { trust: "known_payer", proves: "The money came from a recognised treasury, payroll program or Squads multisig." },
  { trust: "self_declared", proves: "A real transfer into the wallet that only the earner vouches for. It still counts, and verifiers see the difference." },
];

const GRADES: Grade[] = ["A", "B", "C", "D"];

function HeroVisual() {
  return (
    <div className="relative mx-auto max-w-[560px] lg:mr-0">
      <div className="rise [--tilt:-1.5deg]" style={{ transform: "rotate(-1.5deg)" }}>
        <DoxxiSheet
          earner="9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"
          period="1 Jun – 30 Nov 2026 · valued in NGN"
          currency="NGN"
          total={51_906_400}
          monthlyAverage={8_651_067}
          payments={41}
          payers={9}
          rows={SAMPLE_ROWS}
          stamp="verified"
          animateStamp
          statementNo="1047"
          footer={<>Sample statement · every value is in naira at the moment the payment arrived.</>}
        />
      </div>
      <div className="card rise absolute -bottom-10 -left-4 hidden w-64 p-4 [animation-delay:900ms] sm:block lg:-left-16">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-stamp text-[0.7rem] text-white">✓</span>
          Checked against Solana
        </div>
        <ul className="mt-3 space-y-1.5 text-[0.8125rem] text-ink-2">
          {["Fingerprint matches", "Signed by the earner", "Valuation co-signed", "Not revoked"].map((c) => (
            <li key={c} className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-stamp" />
              {c}
            </li>
          ))}
        </ul>
      </div>
      <div className="card rise absolute -right-3 top-28 hidden items-center gap-2 px-3 py-2 text-[0.8125rem] font-semibold [animation-delay:1100ms] md:flex lg:-right-8">
        <GradeBadge grade="B" /> GLOW priced from its DEX pool
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-7xl items-center gap-16 px-5 pb-28 pt-14 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
          <div>
            <span className="chip bg-stamp-soft text-stamp">For freelancers, contributors and bounty hunters paid in crypto</span>
            <h1 className="type-display mt-5 text-[2.9rem] sm:text-[4rem] lg:text-[4.6rem]">Proof of income for people paid onchain.</h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-2">
              Doxxi turns the USDC, SOL and long-tail tokens you earned into an income statement in naira, rupees or baht —
              priced at the moment each payment arrived, and checkable by anyone on Solana.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app" className="btn btn-stamp h-12 px-6 text-[1.0625rem]">
                Get my statement
              </Link>
              <Link href="/verify" className="btn btn-ghost h-12 px-6 text-[1.0625rem]">
                Verify a statement
              </Link>
            </div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-6 border-t border-rule pt-6">
              <div>
                <dt className="text-xs text-ink-2">Local currencies</dt>
                <dd className="type-figure mt-1 text-2xl">16</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Tokens priced</dt>
                <dd className="type-figure mt-1 text-2xl">Long tail</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">To verify</dt>
                <dd className="type-figure mt-1 text-2xl">Free</dd>
              </div>
            </dl>
          </div>
          <HeroVisual />
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-7xl px-5 py-16">
          <h2 className="type-wide max-w-xl text-[1.75rem] leading-tight sm:text-[2.1rem]">Everyone asks for proof. A wallet explorer link answers none of them.</h2>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {ASKS.map((a) => (
              <li key={a.who} className="rounded-2xl bg-paper p-5">
                <p className="text-[1.2rem] leading-snug" style={{ fontVariationSettings: '"wdth" 92' }}>
                  “{a.ask}”
                </p>
                <p className="mt-3 text-sm text-ink-2">{a.who}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-24">
        <h2 className="type-wide text-[1.75rem] sm:text-[2.1rem]">From wallet to signed statement in three steps</h2>
        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          <li className="card p-6">
            <div className="type-display text-[2.6rem] leading-none text-guilloche">1</div>
            <h3 className="type-wide mt-3 text-lg">Pick a wallet and a period</h3>
            <p className="mt-2 text-ink-2">Paste any address or connect. Doxxi reads every payment that arrived in the months you choose.</p>
            <div className="mt-5 rounded-xl bg-paper p-3">
              <div className="field type-mono flex items-center text-ink-2">9xQe…VFin</div>
              <div className="seg mt-2">
                <button type="button" tabIndex={-1}>3 mo</button>
                <button type="button" tabIndex={-1} aria-pressed="true">6 mo</button>
                <button type="button" tabIndex={-1}>12 mo</button>
              </div>
            </div>
          </li>
          <li className="card p-6">
            <div className="type-display text-[2.6rem] leading-none text-guilloche">2</div>
            <h3 className="type-wide mt-3 text-lg">Each payment priced when it landed</h3>
            <p className="mt-2 text-ink-2">In your currency, at that hour — even tokens that only trade on a DEX. Swaps, self-transfers and round-trips are taken out.</p>
            <div className="mt-5 space-y-2 rounded-xl bg-paper p-3 text-sm">
              {[
                ["2,500 USDC", "A", "₦3,850,000"],
                ["2,000,000 GLOW", "B", "₦1,262,800"],
                ["3.1 SOL · swap", "—", "left out"],
              ].map(([t, g, v]) => (
                <div key={t} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2">
                  <span className="tnum">{t}</span>
                  <span className="flex items-center gap-2">
                    {g !== "—" && <GradeBadge grade={g as Grade} />}
                    <span className={`tnum font-semibold ${v === "left out" ? "text-ink-3" : ""}`}>{v}</span>
                  </span>
                </div>
              ))}
            </div>
          </li>
          <li className="card p-6">
            <div className="type-display text-[2.6rem] leading-none text-guilloche">3</div>
            <h3 className="type-wide mt-3 text-lg">Sign it and share the link</h3>
            <p className="mt-2 text-ink-2">You sign, Doxxi co-signs the valuation, and the fingerprint goes to Solana. The PDF carries a QR code anyone can scan.</p>
            <div className="mt-5 grid place-items-center rounded-xl bg-paper py-6">
              <div className="stamp text-stamp">
                <span className="text-[0.625rem]">Verified</span>
                <span className="text-[1.05rem]">ON SOLANA</span>
              </div>
            </div>
          </li>
        </ol>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-24">
        <div className="card overflow-hidden">
          <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <h2 className="type-wide text-[1.75rem] leading-tight sm:text-[2rem]">Income, not a balance snapshot</h2>
              <p className="mt-3 max-w-md leading-relaxed text-ink-2">
                A balance on one day says you have money. Landlords, lenders and visa officers want to know you earn it,
                steadily. That needs every payment, valued when it arrived, with a note on who vouches for it.
              </p>
              <Link href="/app" className="btn btn-primary mt-6">
                See your income
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink-2">
                    <th className="pb-3 font-medium" />
                    <th className="pb-3 font-semibold text-ink">Doxxi statement</th>
                    <th className="pb-3 font-medium">Typical proof-of-funds statement</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARE.map((c) => (
                    <tr key={c.row} className="border-t border-line align-top">
                      <td className="py-3 pr-4 font-medium text-ink-2">{c.row}</td>
                      <td className="py-3 pr-4">
                        <span className="flex gap-2">
                          <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-stamp text-[0.6rem] text-white">✓</span>
                          {c.doxxi}
                        </span>
                      </td>
                      <td className="py-3 text-ink-3">{c.snapshot}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-6 px-5 pb-24 lg:grid-cols-2">
        <div className="card p-6 sm:p-8">
          <h2 className="type-wide text-[1.5rem]">Not every payment proves the same thing</h2>
          <p className="mt-3 max-w-lg leading-relaxed text-ink-2">Every line says how much weight it can bear, so a verifier doesn&apos;t have to take the earner&apos;s word for all of it.</p>
          <div className="mt-8">
            {LADDER.map((l, i) => (
              <div key={l.trust} className="flex gap-5 pb-6">
                <div className="flex flex-col items-center">
                  <span className={`mt-1 h-4 w-4 rounded-full ${TRUST_META[l.trust].bg}`} />
                  {i < LADDER.length - 1 && <span className="mt-1 w-px flex-1 bg-rule" />}
                </div>
                <div>
                  <div className={`type-wide ${TRUST_META[l.trust].color}`}>{TRUST_META[l.trust].label}</div>
                  <p className="mt-1 max-w-md text-[0.9375rem] leading-relaxed text-ink-2">{l.proves}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="card p-6 sm:p-8">
          <h2 className="type-wide text-[1.5rem]">Priced at the moment it arrived</h2>
          <p className="mt-3 max-w-lg leading-relaxed text-ink-2">
            Listed coins use CoinGecko&apos;s historical price in your currency. Everything else — the bounty paid in a
            community token — is priced from its deepest DEX pool through CoinGecko&apos;s onchain data, and graded by how deep that pool is.
          </p>
          <dl className="mt-6 divide-y divide-line">
            {GRADES.map((g) => (
              <div key={g} className="flex items-start gap-4 py-3.5">
                <GradeBadge grade={g} />
                <div>
                  <dt className="font-semibold">{GRADE_INFO[g].label}</dt>
                  <dd className="text-[0.9375rem] text-ink-2">{GRADE_INFO[g].detail}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="bg-night text-paper">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 lg:grid-cols-2">
          <div>
            <h2 className="type-display text-[2.3rem] sm:text-[2.9rem]">Banks, embassies and landlords check it in seconds.</h2>
            <p className="mt-5 max-w-md leading-relaxed text-paper/70">
              No account, no blockchain knowledge. Scan the QR code and Doxxi re-checks the statement against Solana: who
              signed it, whether one digit was changed, whether the earner withdrew it.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/institutions" className="btn bg-paper text-ink hover:bg-white">
                For institutions
              </Link>
              <Link href="/developers" className="btn text-paper shadow-[inset_0_0_0_1px_rgba(238,242,236,.35)] hover:bg-night-2">
                API for agents
              </Link>
            </div>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-night-2 p-6 text-[0.8125rem] leading-relaxed text-paper/90">
            <code className="type-mono">{`POST /api/v1/verify/threshold
{ "wallet": "9xQe…VFin", "currency": "NGN",
  "monthlyMin": 500000, "months": 3 }

← 402 Payment Required · ${PRICES_USDC.threshold.toFixed(2)} USDC

POST again with X-PAYMENT: <proof>

← 200 OK
{ "pass": true, "monthsMeeting": 3,
  "confidence": { "score": 84, "label": "High" } }`}</code>
          </pre>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-24">
        <h2 className="type-wide text-[1.75rem] sm:text-[2.1rem]">What it costs</h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            { who: "If you earn", price: "Free", text: "Previews and anchored statements are free in beta. You pay the Solana fee and about 0.002 SOL rent." },
            { who: "If someone hands you a statement", price: "Free", text: "Scan the QR or open the link. Checking a statement never costs anything." },
            { who: "If you check wallets at scale", price: `${usd(PRICES_USDC.threshold)}–${usd(PRICES_USDC.report)}`, text: `Per request in USDC or SOL, paid by your software over HTTP 402, or a monthly API key. A printable report for any wallet is ${usd(PRICES_USDC.report)}.` },
          ].map((p) => (
            <div key={p.who} className="card p-6">
              <h3 className="type-wide text-lg">{p.who}</h3>
              <p className="type-figure mt-3 text-4xl">{p.price}</p>
              <p className="mt-3 text-ink-2">{p.text}</p>
            </div>
          ))}
        </div>
        <div className="mt-16 flex flex-wrap items-center gap-4 rounded-2xl bg-stamp-soft p-6 sm:p-8">
          <p className="type-wide mr-auto text-xl sm:text-2xl">Your next landlord will want this.</p>
          <Link href="/app" className="btn btn-stamp h-12 px-6">
            Get my statement
          </Link>
        </div>
      </section>
    </>
  );
}
