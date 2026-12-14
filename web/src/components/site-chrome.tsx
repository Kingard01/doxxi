import Link from "next/link";
import { WalletButton } from "./wallet-button";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`type-display inline-flex items-baseline gap-[0.08em] text-[1.6rem] ${className}`}>
      doxxi
      <span className="inline-block h-[0.26em] w-[0.26em] rounded-full bg-stamp" aria-hidden />
    </span>
  );
}

const LINKS = [
  { href: "/app", label: "Make a statement" },
  { href: "/verify", label: "Verify" },
  { href: "/institutions", label: "For institutions" },
  { href: "/confirm", label: "For payers" },
  { href: "/developers", label: "API" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-5">
        <Link href="/" aria-label="Doxxi home">
          <Wordmark />
        </Link>
        <nav className="hidden flex-1 items-center gap-1 text-[0.9375rem] font-medium text-ink-2 lg:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-lg px-3 py-2 hover:bg-paper-2 hover:text-ink">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <Link href="/app" className="btn btn-primary hidden h-10 text-sm sm:inline-flex">
            Get my statement
          </Link>
          <WalletButton className="btn btn-ghost h-10 text-sm" />
        </div>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2 text-sm font-medium text-ink-2 lg:hidden">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="shrink-0 rounded-lg px-3 py-1.5 hover:bg-paper-2 hover:text-ink">
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="bg-night text-paper">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 text-sm md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <Wordmark className="text-paper" />
          <p className="mt-3 max-w-xs text-paper/65">
            Verifiable income statements for people paid onchain. Priced by CoinGecko, anchored on Solana.
          </p>
        </div>
        <div className="space-y-2.5 text-paper/70">
          <div className="font-semibold text-paper">Earners</div>
          <Link className="block hover:text-paper" href="/app">Make a statement</Link>
          <Link className="block hover:text-paper" href="/verify">Check a statement</Link>
        </div>
        <div className="space-y-2.5 text-paper/70">
          <div className="font-semibold text-paper">Organisations</div>
          <Link className="block hover:text-paper" href="/institutions">For institutions</Link>
          <Link className="block hover:text-paper" href="/confirm">Confirm payments</Link>
        </div>
        <div className="space-y-2.5 text-paper/70">
          <div className="font-semibold text-paper">Developers</div>
          <Link className="block hover:text-paper" href="/developers">API and agents</Link>
          <a className="block hover:text-paper" href="/api/v1/openapi.json">OpenAPI spec</a>
          <a className="block hover:text-paper" href="/llms.txt">llms.txt</a>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-5 py-5 text-xs text-paper/50">
          <span>Built for the Long Tail hackathon · CoinGecko API × Superteam</span>
          <span>Statements are anchored on Solana devnet during the hackathon.</span>
        </div>
      </div>
    </footer>
  );
}
