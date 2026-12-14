// Simulated Solana wallet for the preview. Implements the parts of @solana/wallet-adapter-react the app uses.
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { PublicKey, Transaction } from "@solana/web3.js";
import { useSyncExternalStore, type ReactNode } from "react";
import { askApproval, wait, rb58, rand32 } from "./bus";
import { applyRawTx, describeTx } from "./chain";
import DATA from "../data.json";

export const ACCOUNTS = [
  { id: "earner", name: "Earner wallet", note: "the demo earner who was paid", address: DATA.address },
  { id: "payer", name: "Payer wallet", note: "a bounty payer who paid the earner", address: DATA.payers.bountyB.address },
];

const ICON =
  "data:image/svg+xml;base64," +
  btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5b3df5"/><path d="M9 11h14M9 16h9M9 21h11" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>');

const state = { connected: false, account: 0, connecting: false };
const subs = new Set<() => void>();
let snap = { ...state };
const set = (p: Partial<typeof state>) => {
  Object.assign(state, p);
  snap = { ...state };
  subs.forEach((s) => s());
};
export const walletStore = {
  subscribe: (l: () => void) => {
    subs.add(l);
    return () => subs.delete(l);
  },
  get: () => snap,
  switchTo: (i: number) => set({ account: i, connected: true }),
  disconnect: () => set({ connected: false }),
};

const adapter = { name: "Doxxi preview wallet", icon: ICON, url: "" };
const walletEntry = { adapter, readyState: WalletReadyState.Installed };

async function connect() {
  if (state.connected) return;
  set({ connecting: true });
  const ok = await askApproval("Connect to Doxxi", [["Site", "Doxxi (preview)"], ["Account", ACCOUNTS[state.account].name]], "Connect");
  set({ connecting: false, connected: ok });
  if (!ok) throw new Error("User rejected the request");
}

async function approveTxs(txs: Transaction[]) {
  const d = describeTx(txs[0]);
  const count = txs.reduce((n, t) => n + describeTx(t).count, 0);
  const rows: [string, string][] = [
    ["Program", d.label],
    ["Instructions", String(count)],
    ["Network fee", `${(0.000005 * txs.length).toFixed(6)} SOL`],
    ["Account rent", d.label.includes("issue") ? "≈ 0.002 SOL" : `≈ ${(0.0022 * count).toFixed(4)} SOL`],
  ];
  const ok = await askApproval(txs.length > 1 ? `Approve ${txs.length} transactions` : "Approve transaction", rows);
  if (!ok) throw new Error("User rejected the request");
}

/** The simulated wallet doesn't hold a real key, so "signed" transactions serialize without the earner's signature. */
function asSigned(tx: Transaction): Transaction {
  const raw = tx.serialize.bind(tx);
  tx.serialize = (cfg) => raw({ ...cfg, requireAllSignatures: false, verifySignatures: false });
  return tx;
}

export function useWallet() {
  const s = useSyncExternalStore(walletStore.subscribe, walletStore.get, walletStore.get);
  const publicKey = s.connected ? new PublicKey(ACCOUNTS[s.account].address) : null;
  return {
    wallets: [walletEntry],
    wallet: walletEntry,
    publicKey,
    connected: s.connected,
    connecting: s.connecting,
    select: () => {
      connect().catch(() => {});
    },
    connect,
    disconnect: async () => walletStore.disconnect(),
    signTransaction: async (tx: Transaction) => {
      await approveTxs([tx]);
      return asSigned(tx);
    },
    signAllTransactions: async (txs: Transaction[]) => {
      await approveTxs(txs);
      return txs.map(asSigned);
    },
    sendTransaction: async (tx: Transaction) => {
      await approveTxs([tx]);
      return applyRawTx(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
    },
  };
}

const connection = {
  getLatestBlockhash: async () => ({ blockhash: rand32(), lastValidBlockHeight: 1 }),
  sendRawTransaction: async (raw: Uint8Array) => {
    await wait(350);
    return applyRawTx(raw);
  },
  confirmTransaction: async () => {
    await wait(900);
    return { value: { err: null } };
  },
};

export function useConnection() {
  return { connection };
}

export function ConnectionProvider({ children }: { children: ReactNode; endpoint?: string; config?: unknown }) {
  return <>{children}</>;
}
export function WalletProvider({ children }: { children: ReactNode; wallets?: unknown; autoConnect?: boolean }) {
  return <>{children}</>;
}
