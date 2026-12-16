import { z } from "zod";
import { anyWallet, chainSchema, checkWallet, currencySchema, handle, parseBody, requireLiveData } from "@/lib/server/http";
import { json, PAID_ROUTES, requirePayment } from "@/lib/server/payments";
import { thresholdCheck } from "@/lib/server/verify";

const body = z.object({
  chain: chainSchema,
  wallet: anyWallet,
  currency: currencySchema.default("USD"),
  monthlyMin: z.number().positive(),
  months: z.number().int().min(1).max(12).default(3),
  minTrust: z.enum(["any", "known_payer", "payer_confirmed"]).default("any"),
  ownWallets: z.array(anyWallet).max(20).default([]),
  demo: z.boolean().default(false),
});

/** Paid (PRICES_USDC.threshold, in USDC or SOL, or an API key). Answers yes/no without revealing amounts. */
export const POST = handle(async (req: Request) => {
  const raw = await parseBody(req.clone(), body);
  // Validate the wallet for its chain before taking payment.
  const p = { ...raw, wallet: checkWallet(raw.chain, raw.wallet), ownWallets: raw.ownWallets.map((w) => (w.startsWith("0x") ? w.toLowerCase() : w)) };
  requireLiveData(p.demo);
  let via = "demo";
  if (!p.demo) {
    const pay = await requirePayment(req, PAID_ROUTES.threshold);
    if (!pay.ok) return pay.response;
    via = pay.via;
  }
  return json({ ...(await thresholdCheck(p)), billing: { route: PAID_ROUTES.threshold.id, via } }, 200);
});

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type, authorization, x-payment",
    },
  });
}

/** Scans on a public RPC can take a while for busy wallets. */
export const maxDuration = 300;
