import { guardAppRequest, handle, parseBody, scanSchema } from "@/lib/server/http";
import { json } from "@/lib/server/payments";
import { scanIncome } from "@/lib/server/scan";

/** Free income preview for the Doxxi web app (same-origin, rate limited). Agents should use /api/v1/verify/*. */
export const POST = handle(async (req: Request) => {
  await guardAppRequest(req);
  const p = await parseBody(req, scanSchema);
  return json(await scanIncome(p), 200);
});

/** Scans on a public RPC can take a while for busy wallets. */
export const maxDuration = 300;
