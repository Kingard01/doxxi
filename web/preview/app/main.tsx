// Preview shell: renders the real Doxxi pages with hash routing, a simulated wallet and an in-browser API.
import QRCode from "qrcode";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import Home from "@/app/page";
import { StatementBuilder } from "@/app/app/statement-builder";
import VerifyPage from "@/app/verify/page";
import UploadedVerdictPage from "@/app/verify/uploaded/page";
import ConfirmPage from "@/app/confirm/page";
import DevelopersPage from "@/app/developers/page";
import InstitutionsPage from "@/app/institutions/page";
import { Footer, Nav } from "@/components/site-chrome";
import { VerdictView } from "@/components/verdict-view";
import { shortAddr } from "@/lib/constants";
import type { Verdict } from "@/lib/server/statements";
import { installMockApi } from "../mocks/api";
import { bus, toast } from "../mocks/bus";
import { ACCOUNTS, walletStore } from "../mocks/wallet-adapter-react";

installMockApi();

function useHash() {
  const [h, setH] = useState(() => location.hash.slice(1) || "home");
  useEffect(() => {
    const on = () => setH(location.hash.slice(1) || "home");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return h;
}

function VerifyById({ id }: { id: string }) {
  const [v, setV] = useState<Verdict | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    setV(null);
    fetch(`/api/v1/statements/${id}`)
      .then((r) => r.json())
      .then(setV);
    QRCode.toDataURL(`https://doxxi.example/verify/${id}`, { margin: 1, width: 200, color: { dark: "#0f1f18", light: "#f9fbf7" } }).then(setQr, () => setQr(null));
  }, [id]);
  return (
    <div className="mx-auto max-w-7xl px-5 pb-24 pt-10">
      {v ? (
        <VerdictView v={v} qr={qr} extra={<TamperTest v={v} />} />
      ) : (
        <div className="flex items-center gap-3 py-24 text-ink-2">
          <span className="spinner" /> Checking the statement against Solana…
        </div>
      )}
    </div>
  );
}

/** Preview-only: edit one value of the statement and re-verify it with the real verification code. */
function TamperTest({ v }: { v: Verdict }) {
  const first = v.document?.lines[0];
  const [val, setVal] = useState(first?.value ?? "");
  const [res, setRes] = useState<Verdict | null>(null);
  if (!first || !v.document) return null;
  async function check() {
    const doc = structuredClone(v.document!);
    doc.lines[0].value = Number(val).toFixed(2);
    const r = await fetch("/api/v1/statements/verify-document", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ document: doc }) });
    setRes(await r.json());
  }
  return (
    <div className="card border-dashed p-5">
      <span className="chip bg-warn-soft text-warn">Preview only</span>
      <h2 className="type-wide mt-3 text-lg">Try to fake it</h2>
      <p className="mt-1 text-sm text-ink-2">Change the first payment&apos;s value and re-check it exactly as a verifier would.</p>
      <div className="mt-3 flex gap-2">
        <input className="field tnum" value={val} onChange={(e) => setVal(e.target.value)} inputMode="decimal" aria-label="First payment value" />
        <button className="btn btn-primary shrink-0" onClick={check}>
          Re-check
        </button>
      </div>
      {res && (
        <div className={`mt-3 rounded-xl px-4 py-3 text-sm font-semibold ${res.status === "valid" ? "bg-stamp-soft text-stamp" : "bg-alert-soft text-alert"}`}>
          {res.status === "valid" ? "Still genuine — nothing changed." : "Tampered — the fingerprint no longer matches Solana."}
        </div>
      )}
    </div>
  );
}

function Route({ h }: { h: string }) {
  if (h === "home") return <Home />;
  if (h === "app") return <StatementBuilder />;
  if (h === "verify") return <VerifyPage />;
  if (h === "verify-uploaded") return <UploadedVerdictPage />;
  if (h.startsWith("verify-")) return <VerifyById id={h.slice(7)} />;
  if (h === "confirm") return <ConfirmPage />;
  if (h === "developers") return <DevelopersPage />;
  if (h === "institutions") return <InstitutionsPage />;
  return <Home />;
}

function useBus() {
  return useSyncExternalStore(
    bus.subscribe,
    () => bus.approval?.title + "|" + bus.toasts.map((t) => t.id).join(","),
    () => "",
  );
}

/** Rendered as a modal <dialog> so it stacks above the app's own wallet picker (also a modal dialog). */
function Approval() {
  useBus();
  const a = bus.approval;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (a && d && !d.open) d.showModal();
    if (!a && d?.open) d.close();
  }, [a]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        a?.resolve(false);
      }}
      className="card m-auto w-[min(92vw,380px)] p-0 backdrop:bg-ink/45 backdrop:backdrop-blur-[2px]"
      aria-label={a?.title ?? "Wallet"}
    >
      {a && (
        <div className="p-6">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-stamp text-white">◆</span>
            Preview wallet <span className="font-normal text-ink-3">(simulated)</span>
          </div>
          <h2 className="type-wide mt-4 text-xl">{a.title}</h2>
          <dl className="mt-4 space-y-2 rounded-xl bg-paper p-4 text-sm">
            {a.rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-ink-2">{k}</dt>
                <dd className="tnum text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 flex gap-2">
            <button className="btn btn-ghost flex-1" onClick={() => a.resolve(false)}>
              Reject
            </button>
            <button className="btn btn-stamp flex-1" onClick={() => a.resolve(true)} autoFocus>
              {a.approve}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

function Toasts() {
  useBus();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[70] flex flex-col items-center gap-2 px-4">
      {bus.toasts.map((t) => (
        <div key={t.id} className="card pointer-events-auto max-w-md px-4 py-3 text-sm">
          {t.text}
        </div>
      ))}
    </div>
  );
}

function PreviewBar() {
  const s = useSyncExternalStore(walletStore.subscribe, walletStore.get, walletStore.get);
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-warn/20 bg-warn-soft text-warn">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 text-[0.8125rem]">
        <span>
          <b>Preview.</b> Made-up demo payments; wallet and Solana are simulated. Income rules, totals and fingerprints are Doxxi&apos;s real code.
        </span>
        <div className="relative ml-auto">
          <button className="font-semibold underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {s.connected ? `Wallet: ${ACCOUNTS[s.account].name}` : "Switch preview wallet"}
          </button>
          {open && (
            <div className="card absolute right-0 z-50 mt-2 w-72 p-2 text-ink">
              {ACCOUNTS.map((a, i) => (
                <button
                  key={a.id}
                  className={`w-full rounded-lg px-3 py-2 text-left hover:bg-paper ${s.connected && s.account === i ? "bg-paper" : ""}`}
                  onClick={() => {
                    walletStore.switchTo(i);
                    setOpen(false);
                    toast(`Connected as the ${a.name.toLowerCase()} (${shortAddr(a.address)}).`);
                  }}
                >
                  <div className="text-sm font-semibold">{a.name}</div>
                  <div className="text-xs text-ink-2">
                    {a.note} · <span className="type-mono">{shortAddr(a.address)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function App() {
  const h = useHash();
  useEffect(() => {
    // Server-generated files and real explorer links don't exist in the preview.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("/api/") || href.endsWith(".txt")) {
        e.preventDefault();
        toast("PDFs, JSON downloads and the OpenAPI file come from the server. Run Doxxi locally to get them.");
      } else if (href.includes("explorer.solana.com")) {
        e.preventDefault();
        toast("Simulated in the preview — this account or transaction isn't on Solana.");
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return (
    <div className="flex min-h-dvh flex-col">
      <PreviewBar />
      <Nav />
      <main className="flex-1">
        <Route h={h} key={h} />
      </main>
      <Footer />
      <Approval />
      <Toasts />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
