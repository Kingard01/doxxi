import type { NextRequest } from "next/server";
import { handle, HttpError, solAddress } from "@/lib/server/http";
import { renderStatementPdf } from "@/lib/server/pdf";
import { verifyStatement } from "@/lib/server/statements";

export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/v1/statements/[id]/pdf">) => {
  const { id } = await ctx.params;
  if (!solAddress.safeParse(id).success) throw new HttpError(400, "Invalid statement id");
  const v = await verifyStatement(id);
  if (!v.document) throw new HttpError(404, "Statement not found");
  const pdf = await renderStatementPdf(v);
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="doxxi-${id.slice(0, 8)}.pdf"`,
    },
  });
});
