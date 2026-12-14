// Tiny event bus between the mock wallet/api and the preview shell (approval dialogs, toasts).
type Approval = { title: string; rows: [string, string][]; approve: string; resolve: (ok: boolean) => void };
type Listener = () => void;

const listeners = new Set<Listener>();
export const bus = {
  approval: null as Approval | null,
  toasts: [] as { id: number; text: string }[],
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  emit() {
    listeners.forEach((l) => l());
  },
};

export function askApproval(title: string, rows: [string, string][], approve = "Approve"): Promise<boolean> {
  return new Promise((resolve) => {
    bus.approval = { title, rows, approve, resolve: (ok) => { bus.approval = null; bus.emit(); resolve(ok); } };
    bus.emit();
  });
}

let tid = 0;
export function toast(text: string) {
  const id = ++tid;
  bus.toasts = [...bus.toasts, { id, text }];
  bus.emit();
  setTimeout(() => {
    bus.toasts = bus.toasts.filter((t) => t.id !== id);
    bus.emit();
  }, 3200);
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const rb58 = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => B58[b % 58]).join("");

/** A valid 32-byte base58 value (blockhash-shaped). */
export const rand32 = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const x of b) {
    if (x !== 0) break;
    out = "1" + out;
  }
  return out;
};
