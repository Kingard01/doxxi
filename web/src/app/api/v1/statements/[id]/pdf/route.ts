import type { NextRequest } from "next/server";
import { handle, HttpError, solAddress } from "@/lib/server/http";
import { renderStatementPdf } from "@/lib/server/pdf";
import { verifyStatement } from "@/lib/server/statements";

export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/v1/statements/[id]/pdf">) => {
  const { id } = await ctx.params;
  if (!solAddress.safeParse(id).success) throw new HttpError(400, "Invalid statement id");
  const v = await verifyStatement(id);
  if (!v.document) throw new HttpError(404, "Statement not found");
  // A draft exists for anyone who previews a wallet; only the wallet owner can anchor it.
  // Never hand out a printable document for a statement its owner hasn't signed.
  if (v.status === "unanchored") throw new HttpError(409, "This statement hasn't been signed by the wallet owner yet, so there's no PDF.");
  const pdf = await renderStatementPdf(v);
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="doxxi-${id.slice(0, 8)}.pdf"`,
    },
  });
});
