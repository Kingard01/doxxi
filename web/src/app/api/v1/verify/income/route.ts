import { z } from "zod";
import { handle, parseBody, requireLiveData, scanFields, withScanChecks } from "@/lib/server/http";
import { json, PAID_ROUTES, requirePayment } from "@/lib/server/payments";
import { incomeReport } from "@/lib/server/verify";

const body = withScanChecks(z.object({ ...scanFields, detail: z.boolean().default(false) }));

/** Paid (PRICES_USDC.income, in USDC or SOL, or an API key). `demo: true` requests are free so integrators can test. */
export const POST = handle(async (req: Request) => {
  const p = await parseBody(req.clone(), body);
  requireLiveData(p.demo);
  let via = "demo";
  if (!p.demo) {
    const pay = await requirePayment(req, PAID_ROUTES.income);
    if (!pay.ok) return pay.response;
    via = pay.via;
  }
  const { detail, ...scan } = p;
  return json({ ...(await incomeReport(scan, detail)), billing: { route: PAID_ROUTES.income.id, via } }, 200);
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
