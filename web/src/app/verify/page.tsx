import type { Metadata } from "next";
import { VerifyForm } from "./verify-form";

export const metadata: Metadata = { title: "Verify a statement" };

const CHECKS = [
  ["Fingerprint matches", "The document's SHA-256 equals the one written to Solana. One changed digit fails."],
  ["Signed by the earner", "Only the wallet owner could have created the onchain record."],
  ["Valuation co-signed", "Doxxi re-priced every payment before signing; the earner can't type in numbers."],
  ["Totals match", "Total, currency and payment count equal the onchain record."],
  ["Not withdrawn", "The earner hasn't revoked it since issuing."],
];

export default function VerifyPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 pb-24 pt-10">
      <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr]">
        <div>
          <span className="chip bg-stamp-soft text-stamp">Free · no account · no crypto knowledge needed</span>
          <h1 className="type-display mt-4 text-[2.3rem] sm:text-[3rem]">Verify a Doxxi statement</h1>
          <p className="mt-3 max-w-2xl text-lg text-ink-2">
            Someone handed you an income statement? Scan its QR code, paste its link, or upload the file. Doxxi checks it against Solana in seconds.
          </p>
          <div className="mt-8">
            <VerifyForm />
          </div>
        </div>
        <aside className="card self-start p-6">
          <h2 className="type-wide text-lg">What we check</h2>
          <ul className="mt-4 space-y-4">
            {CHECKS.map(([t, d]) => (
              <li key={t} className="flex gap-3">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-stamp text-[0.72rem] text-white">✓</span>
                <span>
                  <span className="font-semibold">{t}</span>
                  <span className="block text-sm text-ink-2">{d}</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
