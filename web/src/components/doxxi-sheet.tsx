import { formatMoney } from "@/lib/currencies";
import { shortAddr } from "@/lib/constants";
import type { Trust } from "@/lib/types";
import { TRUST_META } from "./ui";

export type StampKind = "verified" | "demo" | "anchored-demo" | "tampered" | "revoked" | "draft" | "report";

const STAMPS: Record<StampKind, { top: string; main: string; bottom: string; color: string }> = {
  verified: { top: "Verified", main: "ON SOLANA", bottom: "hash matches chain", color: "text-stamp" },
  "anchored-demo": { top: "Anchored", main: "DEMO DATA", bottom: "not real income", color: "text-stamp" },
  demo: { top: "Sample", main: "DEMO", bottom: "not anchored", color: "text-ink-3" },
  tampered: { top: "Altered", main: "NO MATCH", bottom: "differs from chain", color: "text-alert" },
  revoked: { top: "Withdrawn", main: "REVOKED", bottom: "by the earner", color: "text-alert" },
  draft: { top: "Draft", main: "UNSIGNED", bottom: "not yet anchored", color: "text-ink-3" },
  report: { top: "Third-party", main: "REPORT", bottom: "owner not attested", color: "text-ink-2" },
};

export interface DoxxiRow {
  key: string;
  date: string;
  payer: string;
  received: string;
  value: number;
  trust: Trust;
}

export interface DoxxiSheetProps {
  earner: string;
  /** Chain of the income wallet, shown as a chip (e.g. "Base"). */
  chainName?: string;
  period: string;
  currency: string;
  total: number;
  monthlyAverage: number;
  payments: number;
  payers: number;
  rows: DoxxiRow[];
  stamp?: StampKind | null;
  animateStamp?: boolean;
  footer?: React.ReactNode;
  maxRows?: number;
  statementNo?: string;
  qr?: string | null;
  compact?: boolean;
}

/** The statement document: a pay stub on security paper. The product's hero object. */
export function DoxxiSheet(p: DoxxiSheetProps) {
  const rows = p.maxRows ? p.rows.slice(0, p.maxRows) : p.rows;
  const hidden = p.rows.length - rows.length;
  const st = p.stamp ? STAMPS[p.stamp] : null;
  const pad = p.compact ? "px-5 sm:px-6" : "px-6 sm:px-8";
  return (
    <div className="doc perforated guilloche relative overflow-visible [--perf-bg:var(--color-paper)]">
      <div className={`flex items-start justify-between gap-4 border-b border-dashed border-guilloche pb-5 pt-7 ${pad}`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="type-display text-[1.15rem]">doxxi</span>
            <span className="h-1.5 w-1.5 rounded-full bg-stamp" aria-hidden />
            {!p.compact && <span className="type-wide ml-1 text-[0.75rem] text-ink-2">Income statement{p.statementNo ? ` · No. ${p.statementNo}` : ""}</span>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="type-mono text-ink">{shortAddr(p.earner, 6)}</span>
            {p.chainName && <span className="chip bg-paper-2 text-[0.6875rem] text-ink-2">{p.chainName}</span>}
          </div>
          <div className="mt-0.5 text-sm text-ink-2">{p.period}</div>
        </div>
        {st && (
          <div className={`stamp ${p.animateStamp ? "stamp-land" : ""} ${st.color} shrink-0`} aria-label={`${st.top} ${st.main}`}>
            <span className="text-[0.625rem]">{st.top}</span>
            <span className={p.compact ? "text-[0.95rem]" : "text-[1.1rem]"}>{st.main}</span>
            <span className="text-[0.5625rem] font-semibold opacity-80" style={{ fontVariationSettings: '"wdth" 100' }}>
              {st.bottom}
            </span>
          </div>
        )}
      </div>

      <div className={`grid grid-cols-2 gap-x-6 gap-y-4 py-5 ${pad}`}>
        <div className="col-span-2">
          <div className="text-[0.8125rem] text-ink-2">Total income ({p.currency})</div>
          <div className={`type-figure mt-0.5 leading-none ${p.compact ? "text-[2.2rem]" : "text-[2.6rem] sm:text-[3.2rem]"}`}>{formatMoney(p.total, p.currency)}</div>
        </div>
        <div>
          <div className="text-[0.8125rem] text-ink-2">Per month</div>
          <div className="type-figure mt-1 text-xl">{formatMoney(p.monthlyAverage, p.currency)}</div>
        </div>
        <div>
          <div className="text-[0.8125rem] text-ink-2">Payments</div>
          <div className="type-figure mt-1 text-xl">
            {p.payments} <span className="text-sm font-medium text-ink-2">from {p.payers} payers</span>
          </div>
        </div>
      </div>

      <table className="w-full table-fixed border-t border-rule text-[0.875rem]">
        <caption className="sr-only">Payments</caption>
        <colgroup>
          <col className={p.compact ? "w-[26%]" : "w-[18%]"} />
          <col />
          {!p.compact && <col className="hidden w-[24%] sm:table-column" />}
          <col className={p.compact ? "w-[36%]" : "w-[26%]"} />
        </colgroup>
        <thead className="text-left text-[0.75rem] text-ink-2">
          <tr>
            <th className={`py-2 font-medium ${p.compact ? "pl-5 sm:pl-6" : "pl-6 sm:pl-8"}`}>Date</th>
            <th className="py-2 font-medium">Paid by</th>
            {!p.compact && <th className="hidden py-2 font-medium sm:table-cell">Received</th>}
            <th className={`py-2 text-right font-medium ${p.compact ? "pr-5 sm:pr-6" : "pr-6 sm:pr-8"}`}>Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-rule/70">
              <td className={`whitespace-nowrap py-2.5 text-ink-2 tnum ${p.compact ? "pl-5 sm:pl-6" : "pl-6 sm:pl-8"}`}>{r.date}</td>
              <td className="py-2.5 pr-3">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${TRUST_META[r.trust].bg}`} title={TRUST_META[r.trust].label} />
                  <span className="truncate">{r.payer}</span>
                </span>
              </td>
              {!p.compact && <td className="hidden whitespace-nowrap py-2.5 text-ink-2 tnum sm:table-cell">{r.received}</td>}
              <td className={`whitespace-nowrap py-2.5 text-right font-semibold tnum ${p.compact ? "pr-5 sm:pr-6" : "pr-6 sm:pr-8"}`}>{formatMoney(r.value, p.currency)}</td>
            </tr>
          ))}
          {hidden > 0 && (
            <tr className="border-t border-rule/70">
              <td colSpan={4} className={`py-2.5 text-ink-2 ${p.compact ? "pl-5 sm:pl-6" : "pl-6 sm:pl-8"}`}>
                and {hidden} more {hidden === 1 ? "payment" : "payments"}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {(p.footer || p.qr) && (
        <div className={`flex items-end justify-between gap-4 border-t border-dashed border-guilloche py-4 text-[0.8125rem] text-ink-2 ${pad}`}>
          <div className="min-w-0">{p.footer}</div>
          {p.qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.qr} alt="QR code linking to this statement's verification page" width={76} height={76} className="shrink-0 rounded" />
          )}
        </div>
      )}
    </div>
  );
}
