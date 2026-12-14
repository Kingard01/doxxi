import type { Grade, Trust } from "@/lib/types";
import { GRADE_INFO } from "@/lib/pricing-core";

export const TRUST_META: Record<Trust, { label: string; short: string; color: string; bg: string; soft: string; explain: string }> = {
  payer_confirmed: {
    label: "Payer confirmed",
    short: "Confirmed",
    color: "text-stamp",
    bg: "bg-stamp",
    soft: "bg-stamp-soft",
    explain: "The wallet that paid signed an onchain confirmation that this was payment for work.",
  },
  known_payer: {
    label: "Known payer",
    short: "Known payer",
    color: "text-known",
    bg: "bg-known",
    soft: "bg-known-soft",
    explain: "Sent by a recognised treasury, payroll program or multisig.",
  },
  self_declared: {
    label: "Self-declared",
    short: "Declared",
    color: "text-ink-2",
    bg: "bg-ink-3",
    soft: "bg-paper-2",
    explain: "A real transfer to the wallet, but only the earner vouches that it was income.",
  },
};

export function TrustBadge({ trust }: { trust: Trust }) {
  const m = TRUST_META[trust];
  return (
    <span className={`chip ${m.soft} ${m.color}`} title={m.explain}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.bg}`} aria-hidden />
      {m.short}
    </span>
  );
}

export function GradeBadge({ grade }: { grade: Grade }) {
  const tone =
    grade === "A"
      ? "bg-ink text-white"
      : grade === "B"
        ? "bg-known text-white"
        : grade === "C"
          ? "bg-paper-2 text-ink"
          : grade === "D"
            ? "bg-alert-soft text-alert"
            : "bg-paper-2 text-ink-3";
  return (
    <span
      className={`type-wide inline-grid h-6 w-6 place-items-center rounded-md text-[0.72rem] ${tone}`}
      title={`${GRADE_INFO[grade].label}: ${GRADE_INFO[grade].detail}`}
      aria-label={`Price grade ${grade}: ${GRADE_INFO[grade].label}`}
    >
      {grade}
    </span>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: React.ReactNode }) {
  const cls =
    tone === "error"
      ? "bg-alert-soft text-alert"
      : tone === "warn"
        ? "bg-warn-soft text-warn"
        : tone === "ok"
          ? "bg-stamp-soft text-stamp"
          : "bg-paper-2 text-ink-2";
  return <div className={`rounded-xl px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

const AVATAR_TONES = ["#5b3df5", "#0e7c66", "#c2410c", "#2563c9", "#8a6110", "#7a2e8f", "#0f1f18", "#b4235a"];

/** Token avatar: a coloured disc with the symbol's initials (no remote images needed). */
export function TokenAvatar({ symbol, size = 28 }: { symbol: string; size?: number }) {
  let h = 0;
  for (const c of symbol) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const bg = AVATAR_TONES[h % AVATAR_TONES.length];
  return (
    <span
      className="type-wide inline-grid shrink-0 place-items-center rounded-full text-white"
      style={{ width: size, height: size, background: bg, fontSize: size * 0.36 }}
      aria-hidden
    >
      {symbol.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "?"}
    </span>
  );
}

export function ConfidenceRing({ score, label, size = 64 }: { score: number; label: string; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const tone = score >= 80 ? "var(--color-stamp)" : score >= 60 ? "var(--color-known)" : score >= 40 ? "var(--color-warn)" : "var(--color-alert)";
  return (
    <div className="flex items-center gap-3">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Confidence ${score} of 100, ${label}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-paper-2)" strokeWidth="6" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text x="50%" y="54%" textAnchor="middle" dominantBaseline="middle" className="type-figure" fontSize={size * 0.3} fill="var(--color-ink)">
          {score}
        </text>
      </svg>
      <div>
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-ink-2">confidence</div>
      </div>
    </div>
  );
}

export function Stepper({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Choose wallet", "Review income", "Sign and share"];
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" aria-label="Progress">
      {steps.map((s, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        const state = n < step ? "done" : n === step ? "now" : "next";
        return (
          <li key={s} className="flex items-center gap-3" aria-current={state === "now" ? "step" : undefined}>
            <span className="flex items-center gap-2">
              <span
                className={`type-wide grid h-6 w-6 place-items-center rounded-full text-[0.72rem] ${
                  state === "done" ? "bg-known text-white" : state === "now" ? "bg-ink text-white" : "bg-paper-2 text-ink-3"
                }`}
              >
                {state === "done" ? "✓" : n}
              </span>
              <span className={state === "next" ? "text-ink-3" : "font-semibold"}>{s}</span>
            </span>
            {i < steps.length - 1 && <span className="hidden h-px w-8 bg-rule sm:block" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-[0.8125rem] text-ink-2">{label}</div>
      <div className="type-figure mt-1 text-[1.6rem] leading-none">{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-3">{sub}</div>}
    </div>
  );
}
