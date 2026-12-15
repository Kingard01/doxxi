import { z } from "zod";
import { CATEGORIES } from "@/lib/types";
import { guardAppRequest, handle, parseBody, scanFields, solAddress, withScanChecks } from "@/lib/server/http";
import { json } from "@/lib/server/payments";
import { createStatement } from "@/lib/server/statements";

const body = withScanChecks(
  z.object({
    ...scanFields,
    /** EVM income wallets only: the Solana wallet that signs the statement onchain. */
    earner: solAddress.optional(),
    /** EVM income wallets only: personal_sign by the income wallet over ownershipMessage(address, earner). */
    ownershipSignature: z
      .string()
      .regex(/^0x[0-9a-fA-F]+$/, "Expected a hex signature")
      .optional(),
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
 * Build a statement draft. The server re-scans and re-prices (it never trusts client values), stores the document,
 * and returns an issue transaction already signed by the Doxxi issuer. The earner signs and sends it.
 */
export const POST = handle(async (req: Request) => {
  await guardAppRequest(req, 10);
  const p = await parseBody(req, body);
  const { selections, earner, ownershipSignature, ...scan } = p;
  return json(await createStatement(scan, selections as Parameters<typeof createStatement>[1], { earner, ownershipSignature }), 200);
});

/** Scans on a public RPC can take a while for busy wallets. */
export const maxDuration = 300;
