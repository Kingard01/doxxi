import { z } from "zod";
import { guardAppRequest, handle, parseBody, solAddress } from "@/lib/server/http";
import { json } from "@/lib/server/payments";
import { scanIncome } from "@/lib/server/scan";

/** For payers: list transfers this payer sent to an earner, with their confirmation status. */
export const POST = handle(async (req: Request) => {
  await guardAppRequest(req);
  const p = await parseBody(
    req,
    z.object({
      payer: solAddress,
      earner: solAddress,
      from: z.number().int().positive(),
      to: z.number().int().positive(),
      demo: z.boolean().default(false),
    }),
  );
  const scan = await scanIncome({
    address: p.earner,
    from: p.from,
    to: p.to,
    currency: "USD",
    ownWallets: [],
    demo: p.demo,
    payerOverride: p.demo ? p.payer : undefined,
  });
  const lines = scan.lines.filter((l) => l.payer === p.payer && l.exclusion !== "nft");
  return json({ dataSource: scan.dataSource, lines, warnings: scan.warnings }, 200);
});

/** Scans on a public RPC can take a while for busy wallets. */
export const maxDuration = 60;
