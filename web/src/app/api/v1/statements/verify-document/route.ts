import { z } from "zod";
import type { StatementDocument } from "@/lib/types";
import { handle, parseBody, solAddress } from "@/lib/server/http";
import { json } from "@/lib/server/payments";
import { verifyStatement } from "@/lib/server/statements";

/** Verify a statement JSON someone was handed, against the chain — independent of Doxxi's stored copy. */
export const POST = handle(async (req: Request) => {
  const { document } = await parseBody(
    req,
    z.object({ document: z.object({ account: solAddress, version: z.literal(1) }).passthrough() }),
  );
  const doc = document as unknown as StatementDocument;
  return json(await verifyStatement(doc.account, doc), 200);
});
