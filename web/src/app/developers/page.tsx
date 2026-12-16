import type { Metadata } from "next";
import Link from "next/link";
import { PRICES_USDC, usd } from "@/lib/prices";
import { ApiConsole } from "./api-console";

export const metadata: Metadata = { title: "API and agents" };

function Code({ children }: { children: string }) {
  return (
    <pre className="mt-4 overflow-x-auto rounded-lg bg-night p-5 text-[0.8125rem] leading-relaxed text-paper/90">
      <code className="type-mono">{children}</code>
    </pre>
  );
}

function Endpoint({ method, path, price, children }: { method: string; path: string; price: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-rule py-10">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <span className="type-wide rounded bg-ink px-2 py-0.5 text-sm text-sheet">{method}</span>
        <code className="type-mono text-base text-ink">{path}</code>
        <span className="ml-auto text-sm font-semibold text-stamp">{price}</span>
      </div>
      {children}
    </section>
  );
}

const USES = [
  { who: "Lending agents", what: "Check that a borrower has earned enough, every month, before offering credit." },
  { who: "Rental and housing platforms", what: "Replace “send us six bank statements” with one API call." },
  { who: "Payroll and grant programs", what: "Confirm payments onchain so contributors' statements carry your name." },
  { who: "Visa and relocation services", what: "Turn an applicant's Doxxi link into a pass/fail you can file." },
];

export default function DevelopersPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 pb-24 pt-10">
      <span className="chip bg-stamp-soft text-stamp">REST · HTTP 402 · MCP</span>
      <h1 className="type-display mt-4 text-[2.25rem] sm:text-[3rem]">API and agents</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-2">
        Ask what a Solana wallet earned, valued in local currency at the moment each payment arrived, with a note on how
        much each payment can be trusted. Humans get an API key. Software agents can just pay per request in USDC.
      </p>

      <ul className="mt-10 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {USES.map((u) => (
          <li key={u.who} className="card p-5">
            <div className="type-wide">{u.who}</div>
            <p className="mt-1 text-ink-2">{u.what}</p>
          </li>
        ))}
      </ul>

      <section className="mt-12">
        <h2 className="type-wide text-2xl">Try it</h2>
        <p className="mt-2 max-w-2xl text-ink-2">A live call to this server. Requests with <code className="type-mono">&quot;demo&quot;: true</code> are free and use synthetic data.</p>
        <div className="mt-5">
          <ApiConsole />
        </div>
      </section>

      <section className="mt-14">
        <h2 className="type-wide text-2xl">Paying for a request</h2>
        <p className="mt-3 max-w-2xl leading-relaxed text-ink-2">
          Send <code className="type-mono">Authorization: Bearer &lt;key&gt;</code> if you have an API key. Without one, paid
          endpoints answer <strong>402 Payment Required</strong> in the x402 format, and your agent pays as it goes:
        </p>
        <ol className="mt-6 space-y-4">
          {[
            "Call the endpoint. The 402 response names the price in USDC, the treasury, and a one-time reference key.",
            "Send the USDC to the treasury, adding the reference key to the transfer instruction (the Solana Pay convention).",
            "Call again with an X-PAYMENT header holding the token from step 1 and your transaction signature. Each payment works once.",
          ].map((s, i) => (
            <li key={s} className="flex gap-4">
              <span className="type-display w-6 shrink-0 text-2xl leading-none text-guilloche">{i + 1}</span>
              <p className="leading-relaxed">{s}</p>
            </li>
          ))}
        </ol>
        <Code>{`// examples/agent-client.ts (in the repo) does all three steps
const res = await fetch(url, { method: "POST", body });
if (res.status === 402) {
  const { accepts: [req] } = await res.json();
  const ix = createTransferCheckedInstruction(agentUsdc, mint, treasuryUsdc, agent,
                                              BigInt(req.maxAmountRequired), 6);
  ix.keys.push({ pubkey: new PublicKey(req.extra.reference), isSigner: false, isWritable: false });
  const signature = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [agentKey]);
  const proof = btoa(JSON.stringify({ token: req.extra.token, signature }));
  await fetch(url, { method: "POST", body, headers: { "X-PAYMENT": proof } });
}`}</Code>
        <p className="mt-4 text-sm text-ink-2">
          Every paid endpoint also accepts <code className="type-mono">&quot;demo&quot;: true</code> for free, with synthetic data, so you can build
          your integration before spending anything.
        </p>
      </section>

      <div className="mt-14">
        <Endpoint method="POST" path="/api/v1/verify/threshold" price={`${usd(PRICES_USDC.threshold)} per call`}>
          <p className="mt-3 max-w-2xl text-ink-2">
            Did the wallet earn at least <code className="type-mono">monthlyMin</code> in each of the last <code className="type-mono">months</code> full
            months? You get pass or fail per month and a confidence score. Amounts are never returned, so the earner&apos;s
            finances stay private.
          </p>
          <Code>{`{
  "wallet": "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
  "currency": "NGN",
  "monthlyMin": 500000,
  "months": 3,
  "minTrust": "known_payer"        // any | known_payer | payer_confirmed
}

→ { "pass": true, "monthsMeeting": 3, "monthsEvaluated": 3,
    "months": [{ "month": "2026-09", "meets": true }, …],
    "confidence": { "score": 84, "label": "High" } }`}</Code>
        </Endpoint>

        <Endpoint method="POST" path="/api/v1/verify/income" price={`${usd(PRICES_USDC.income)} per call`}>
          <p className="mt-3 max-w-2xl text-ink-2">
            The full picture for a period of up to 12 months: total and monthly income in the currency you ask for, the
            share confirmed by payers, the price quality of every token, and line items if you set <code className="type-mono">detail</code>.
          </p>
          <Code>{`{ "address": "9xQe…VFin", "from": 1764547200, "to": 1780272000,
  "currency": "INR", "detail": false }

→ { "income": { "total": 1840211.4, "monthlyAverage": 306701.9,
                "months": [...], "payments": 41, "distinctPayers": 9 },
    "trust": { "payerConfirmedPct": 38.2, "knownPayerPct": 45.1, "selfDeclaredPct": 16.7 },
    "priceQuality": { "A": 91.3, "B": 7.9, "C": 0, "D": 0.8, "U": 0 },
    "confidence": { "score": 84, "label": "High" } }`}</Code>
        </Endpoint>

        <Endpoint method="POST" path="/api/v1/reports" price={`${usd(PRICES_USDC.report)} per report`}>
          <p className="mt-3 max-w-2xl text-ink-2">
            A printable report for any wallet, in USDC or SOL. It has the same figures, pricing and evidence as a statement, and the Doxxi issuer key signs it.
            The wallet&apos;s owner doesn&apos;t sign it, so the report, its PDF and its verify page all say it&apos;s a third-party report that doesn&apos;t
            prove who owns the wallet. Retrying with the same <code className="type-mono">X-PAYMENT</code> returns the same report.
          </p>
          <Code>{`{ "chain": "solana", "address": "9xQe…VFin",
  "from": 1764547200, "to": 1780272000, "currency": "NGN" }

← 402 · accepts: ${PRICES_USDC.report} USDC or the same in SOL

→ { "id": "Gk3…", "url": ".../verify/Gk3…",
    "pdf": ".../api/v1/statements/Gk3…/pdf" }`}</Code>
        </Endpoint>

        <Endpoint method="GET" path="/api/v1/statements/{account}" price="Free">
          <p className="mt-3 max-w-2xl text-ink-2">
            Check a statement someone shared. Returns <code className="type-mono">valid</code>, <code className="type-mono">tampered</code>,{" "}
            <code className="type-mono">revoked</code> or <code className="type-mono">unanchored</code>, with each check spelled out. Add{" "}
            <code className="type-mono">?format=document</code> for the exact document the onchain hash covers, or POST a document you
            were given to <code className="type-mono">/api/v1/statements/verify-document</code>.
          </p>
        </Endpoint>

        <Endpoint method="MCP" path="/api/mcp" price="Free + paid tools">
          <p className="mt-3 max-w-2xl text-ink-2">
            Add Doxxi to Claude or any MCP client as a remote server. Tools: <code className="type-mono">verify_statement</code> (free),{" "}
            <code className="type-mono">check_income_threshold</code> and <code className="type-mono">income_report</code> (API key on the connection, or{" "}
            <code className="type-mono">demo: true</code>).
          </p>
          <Code>{`{ "mcpServers": { "doxxi": {
    "url": "https://<your-doxxi-host>/api/mcp",
    "headers": { "Authorization": "Bearer <api key>" } } } }`}</Code>
        </Endpoint>
      </div>

      <section className="border-t border-rule pt-10">
        <h2 className="type-wide text-2xl">Reference</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <a className="btn btn-primary" href="/api/v1/openapi.json">OpenAPI 3.1 spec</a>
          <a className="btn btn-ghost" href="/llms.txt">llms.txt</a>
          <Link className="btn btn-ghost" href="/verify">Try a statement check</Link>
        </div>
      </section>
    </div>
  );
}
