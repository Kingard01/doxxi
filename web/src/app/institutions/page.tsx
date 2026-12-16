import type { Metadata } from "next";
import Link from "next/link";
import { PRICES_USDC, usd } from "@/lib/prices";

export const metadata: Metadata = { title: "For institutions" };

const WHO = [
  { name: "Banks and lenders", use: "Check steady income before an account, card or loan — in the applicant's local currency." },
  { name: "Embassies and visa services", use: "Confirm the applicant's income over the last months without reading a block explorer." },
  { name: "Landlords and letting agents", use: "Replace “six months of payslips” with one link that can't be edited." },
  { name: "Fintechs and AI agents", use: "Ask a yes/no income question over an API and pay per request in USDC." },
];

const STEPS = [
  { t: "The applicant sends a link or PDF", d: "Every Doxxi statement carries a QR code and a short link to its public verification page." },
  { t: "Open it — no account needed", d: "Doxxi reads the statement's record on Solana and recomputes the document's fingerprint." },
  { t: "Read the verdict and the trust mix", d: "Genuine or changed, signed by whom, and how much of the income each payer has vouched for." },
];

const READ = [
  { k: "Payer confirmed", c: "bg-stamp", d: "The paying company, DAO or client signed onchain that the transfer was payment for work. The strongest evidence." },
  { k: "Known payer", c: "bg-known", d: "Paid from a recognised treasury, payroll program or multisig." },
  { k: "Self-declared", c: "bg-ink-3", d: "A real transfer the earner vouches for. Weigh it like an unverified invoice." },
];

export default function InstitutionsPage() {
  return (
    <>
      <section className="bg-night text-paper">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <span className="chip bg-white/10 text-paper">For institutions</span>
            <h1 className="type-display mt-5 text-[2.6rem] sm:text-[3.6rem]">Verify crypto-earned income without touching crypto.</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-paper/70">
              More of your applicants are paid in stablecoins and tokens. Doxxi turns that into an income statement in local
              currency that you can check in seconds — free, with no wallet and no blockchain knowledge.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/verify" className="btn bg-paper text-ink hover:bg-white">
                Verify a statement
              </Link>
              <Link href="/developers" className="btn text-paper shadow-[inset_0_0_0_1px_rgba(238,242,236,.35)] hover:bg-night-2">
                Integrate the API
              </Link>
            </div>
          </div>
          <div className="rounded-[22px] bg-stamp p-6 text-white shadow-2xl sm:p-7">
            <div className="flex items-center gap-4">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-white/20 text-xl font-bold">✓</span>
              <div>
                <div className="type-wide text-xl">This statement is genuine.</div>
                <div className="text-sm text-white/75">Checked against Solana · 6/6 checks passed</div>
              </div>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-4 rounded-2xl bg-white/10 p-4">
              <div>
                <div className="text-xs text-white/70">Income, Jun – Nov</div>
                <div className="type-figure text-2xl">₦51,906,400</div>
              </div>
              <div>
                <div className="text-xs text-white/70">Per month</div>
                <div className="type-figure text-2xl">₦8,651,067</div>
              </div>
            </div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-white/15">
              <div className="bg-white" style={{ width: "29%" }} />
              <div className="bg-white/60" style={{ width: "45%" }} />
              <div className="bg-white/30" style={{ width: "26%" }} />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 text-xs text-white/75">
              <span>29% payer confirmed</span>
              <span>45% known payer</span>
              <span>26% self-declared</span>
            </div>
            <p className="mt-5 text-xs text-white/60">Sample verdict.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-20">
        <h2 className="type-wide text-[1.75rem] sm:text-[2.1rem]">Who it&apos;s for</h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {WHO.map((w) => (
            <div key={w.name} className="card p-6">
              <h3 className="type-wide text-lg">{w.name}</h3>
              <p className="mt-2 text-ink-2">{w.use}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-20">
        <div className="card grid gap-10 p-6 sm:p-10 lg:grid-cols-2">
          <div>
            <h2 className="type-wide text-[1.6rem]">Checking a statement</h2>
            <ol className="mt-6 space-y-6">
              {STEPS.map((s, i) => (
                <li key={s.t} className="flex gap-4">
                  <span className="type-display text-[2rem] leading-none text-guilloche">{i + 1}</span>
                  <span>
                    <span className="type-wide block">{s.t}</span>
                    <span className="mt-1 block text-ink-2">{s.d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h2 className="type-wide text-[1.6rem]">Reading the trust mix</h2>
            <p className="mt-3 text-ink-2">Every payment carries one of three trust levels. Your policy decides how much each counts.</p>
            <ul className="mt-6 space-y-4">
              {READ.map((r) => (
                <li key={r.k} className="flex gap-3">
                  <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${r.c}`} />
                  <span>
                    <span className="font-semibold">{r.k}</span>
                    <span className="block text-ink-2">{r.d}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-ink-3">
              Each payment also has a price grade: A for listed coins, B–D for tokens priced from DEX pools by liquidity depth.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-6 px-5 pb-24 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="card p-6 sm:p-8">
          <h2 className="type-wide text-[1.6rem]">Integrate it</h2>
          <p className="mt-3 max-w-lg text-ink-2">Run the same checks from your own systems. Pay per request in USDC or SOL with no contract, or use a monthly API key.</p>
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[460px] text-sm">
              <tbody>
                {[
                  ["Income threshold", "Pass or fail per month against your minimum — amounts never disclosed", usd(PRICES_USDC.threshold)],
                  ["Income report", "Totals, monthly breakdown, trust mix, confidence score", usd(PRICES_USDC.income)],
                  ["Wallet report (PDF)", "Printable third-party report for any wallet, signed by Doxxi", usd(PRICES_USDC.report)],
                  ["Statement check", "Verdict for a statement an applicant shared", "Free"],
                ].map(([a, b, c]) => (
                  <tr key={a} className="border-t border-line align-top">
                    <td className="py-3 pr-4 font-semibold">{a}</td>
                    <td className="py-3 pr-4 text-ink-2">{b}</td>
                    <td className="py-3 text-right font-semibold tnum">{c}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Link href="/developers" className="btn btn-primary mt-6">
            Read the API docs
          </Link>
        </div>
        <div className="card guilloche p-6 sm:p-8">
          <h2 className="type-wide text-[1.6rem]">Privacy by design</h2>
          <ul className="mt-5 space-y-4 text-ink-2">
            <li>
              <span className="font-semibold text-ink">The earner chooses what to share.</span> A statement covers the period and payments they selected.
            </li>
            <li>
              <span className="font-semibold text-ink">Yes/no checks reveal no amounts.</span> The threshold API answers pass or fail per month only.
            </li>
            <li>
              <span className="font-semibold text-ink">Nothing to trust but the chain.</span> Verification re-reads Solana every time; an uploaded copy is checked without Doxxi&apos;s database.
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
