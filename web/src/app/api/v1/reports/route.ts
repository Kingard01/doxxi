import { z } from "zod";
import { CATEGORIES } from "@/lib/types";
import { handle, parseBody, requireLiveData, scanFields, withScanChecks } from "@/lib/server/http";
import { apiKeyAuth, json, PAID_ROUTES, readPayment } from "@/lib/server/payments";
import { createReport } from "@/lib/server/reports";

const body = withScanChecks(
  z.object({
    ...scanFields,
    selections: z
      .record(
        z.string(),
        z.object({
          included: z.boolean().optional(),
          category: z.enum(CATEGORIES.map((c) => c.id) as [string, ...string[]]).optional(),
        }),
      )
      .default({}),
  }),
);

/**
 * Paid third-party wallet report for any wallet (USDC or SOL over HTTP 402, or an API key). Returns the report id,
 * its verification link and its PDF link. The wallet's owner doesn't sign it, so it is labelled as a third-party
 * report everywhere. Retrying with the same X-PAYMENT returns the same report; `demo: true` is free.
 */
export const POST = handle(async (req: Request) => {
  const p = await parseBody(req.clone(), body);
  requireLiveData(p.demo);
  const { selections, ...scan } = p;
  const sel = selections as Parameters<typeof createReport>[1];
  if (p.demo) return json({ ...(await createReport(scan, sel, { via: "demo" })), billing: { route: PAID_ROUTES.report.id, via: "demo" } }, 200);

  const key = apiKeyAuth(req);
  if (key && !key.ok) return key.response;
  if (key?.ok) return json({ ...(await createReport(scan, sel, { via: "api_key" })), billing: { route: PAID_ROUTES.report.id, via: "api_key" } }, 200);

  const pay = await readPayment(req, PAID_ROUTES.report, { allowExpired: true });
  if (!pay.ok) return pay.response;
  const r = await createReport(scan, sel, { via: "payment", payment: pay.payment });
  return json(
    { ...r, billing: { route: PAID_ROUTES.report.id, via: "payment", asset: pay.payment.asset, signature: pay.payment.signature } },
    200,
  );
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
