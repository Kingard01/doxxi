"use client";

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import type { ReactNode } from "react";
import { PUBLIC_RPC_URL } from "@/lib/constants";

/** Wallets are discovered through the Wallet Standard (Phantom, Solflare, Backpack, …) — no adapter list needed. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={PUBLIC_RPC_URL} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={[]} autoConnect>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
