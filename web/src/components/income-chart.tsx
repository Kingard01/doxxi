"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/currencies";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Monthly income as an engraved column chart with hover read-out. Columns are HTML, so labels never distort. */
export function IncomeChart({ months, currency, height = 190 }: { months: { month: string; total: number; count: number }[]; currency: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...months.map((m) => m.total));
  const avg = months.length ? months.reduce((s, m) => s + m.total, 0) / months.length : 0;
  const active = hover ?? months.length - 1;
  const cur = months[active];
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <div className="text-sm text-ink-2">
          {cur ? (
            <>
              <span className="font-semibold text-ink">{MON[Number(cur.month.slice(5, 7)) - 1]} {cur.month.slice(0, 4)}</span> · {cur.count} payments
            </>
          ) : null}
        </div>
        <div className="type-figure text-lg">{cur ? formatMoney(cur.total, currency) : ""}</div>
      </div>
      <div className="relative mt-4" style={{ height }} role="img" aria-label="Income by month">
        <div
          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-3/60"
          style={{ bottom: `${(avg / max) * 100}%` }}
          aria-hidden
        >
          <span className="absolute -top-5 right-0 rounded bg-surface px-1 text-[0.6875rem] text-ink-3">avg {formatMoney(avg, currency, { compact: true })}</span>
        </div>
        <div className="flex h-full items-end gap-[6px]">
          {months.map((m, i) => (
            <button
              key={m.month}
              type="button"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="group flex h-full flex-1 flex-col justify-end"
              aria-label={`${m.month}: ${formatMoney(m.total, currency)}`}
            >
              <span
                className={`block w-full rounded-t-[5px] transition-colors ${i === active ? "bg-stamp" : "bg-ink group-hover:bg-night-3"}`}
                style={{
                  height: `${Math.max(1.5, (m.total / max) * 100)}%`,
                  backgroundImage: "repeating-linear-gradient(90deg, rgba(255,255,255,.12) 0 1px, transparent 1px 4px)",
                }}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex gap-[6px]">
        {months.map((m, i) => (
          <span key={m.month} className={`flex-1 text-center text-[0.6875rem] ${i === active ? "font-semibold text-ink" : "text-ink-3"}`}>
            {MON[Number(m.month.slice(5, 7)) - 1]}
          </span>
        ))}
      </div>
    </div>
  );
}
