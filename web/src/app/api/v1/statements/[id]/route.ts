import type { NextRequest } from "next/server";
import { handle, solAddress, HttpError } from "@/lib/server/http";
import { json } from "@/lib/server/payments";
import { verifyStatement } from "@/lib/server/statements";

/**
 * Public verification of a statement by its account address. Free — this is what landlords and banks hit.
 * `?format=document` returns just the canonical statement document (what the onchain hash covers).
 */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/v1/statements/[id]">) => {
  const { id } = await ctx.params;
  if (!solAddress.safeParse(id).success) throw new HttpError(400, "Invalid statement id");
  const v = await verifyStatement(id);
  if (req.nextUrl.searchParams.get("format") === "document") {
    if (!v.document) throw new HttpError(404, "Statement not found");
    return json(v.document, 200, { "content-disposition": `attachment; filename="doxxi-${id.slice(0, 8)}.json"` });
  }
  return json(v, v.status === "not_found" ? 404 : 200);
});
