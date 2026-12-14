"use client";

import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { shortAddr } from "@/lib/constants";

// False during SSR and hydration, true afterwards. Wallet extensions only exist in the
// browser, so anything that depends on them must wait for this or hydration mismatches.
const noop = () => () => {};
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

export function WalletButton({ className = "btn btn-ghost", label = "Connect wallet" }: { className?: string; label?: string }) {
  // WalletProvider has autoConnect on, so select() is enough to start the connection.
  const { wallets, select, disconnect, publicKey, connecting } = useWallet();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const hydrated = useHydrated();

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  if (hydrated && publicKey) {
    return (
      <div className="relative">
        <button className={className} onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
          <span className="inline-block h-2 w-2 rounded-full bg-known" aria-hidden />
          <span className="type-mono text-[0.9rem]">{shortAddr(publicKey.toBase58())}</span>
        </button>
        {menu && (
          <div className="doc absolute right-0 z-30 mt-2 w-48 p-1.5 text-sm">
            <button
              className="w-full rounded-md px-3 py-2 text-left hover:bg-paper-2"
              onClick={() => navigator.clipboard.writeText(publicKey.toBase58()).then(() => setMenu(false))}
            >
              Copy address
            </button>
            <button
              className="w-full rounded-md px-3 py-2 text-left hover:bg-paper-2"
              onClick={() => {
                setMenu(false);
                disconnect();
              }}
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }

  const available = hydrated
    ? wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable)
    : [];

  return (
    <>
      <button className={className} onClick={() => setOpen(true)} disabled={hydrated && connecting}>
        {hydrated && connecting ? <span className="spinner" aria-hidden /> : null}
        {hydrated && connecting ? "Connecting" : label}
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        className="doc m-auto w-[min(92vw,380px)] p-0 backdrop:bg-ink/40 backdrop:backdrop-blur-[2px]"
      >
        <div className="p-6">
          <h2 className="type-wide text-xl">Connect a wallet</h2>
          <p className="mt-1 text-sm text-ink-2">Doxxi only asks your wallet to sign. It never moves your funds.</p>
          <ul className="mt-5 space-y-2">
            {available.map((w) => (
              <li key={w.adapter.name}>
                <button
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left shadow-[inset_0_0_0_1.5px_var(--color-rule)] hover:shadow-[inset_0_0_0_1.5px_var(--color-ink)]"
                  onClick={() => {
                    setError(null);
                    try {
                      select(w.adapter.name);
                    } catch (e) {
                      setError((e as Error).message || "The wallet refused the connection");
                    }
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" width={24} height={24} className="rounded" />
                  <span className="font-semibold">{w.adapter.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {hydrated && available.length === 0 && (
            <p className="mt-4 text-sm">
              No Solana wallet found in this browser.{" "}
              <a className="font-semibold text-stamp underline" href="https://phantom.com/download" target="_blank" rel="noreferrer">
                Install Phantom
              </a>{" "}
              or Solflare, then reload.
            </p>
          )}
          {error && <p className="mt-4 rounded-md bg-alert-soft px-3 py-2 text-sm text-alert">{error}</p>}
          <button className="btn btn-ghost mt-6 w-full" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </dialog>
    </>
  );
}
