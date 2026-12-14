import type { NextRequest } from "next/server";
import { z } from "zod";
import { guardAppRequest, handle, HttpError, parseBody, solAddress } from "@/lib/server/http";
import { json } from "@/lib/server/payments";
import { finalizeStatement } from "@/lib/server/statements";

/** Called after the earner's wallet sends the issue transaction; confirms the onchain account matches. */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/v1/statements/[id]/finalize">) => {
  await guardAppRequest(req);
  const { id } = await ctx.params;
  if (!solAddress.safeParse(id).success) throw new HttpError(400, "Invalid statement id");
  const { txSignature } = await parseBody(req, z.object({ txSignature: z.string().min(64).max(100) }));
  const s = await finalizeStatement(id, txSignature);
  return json({ account: id, status: s.status, txSignature: s.txSignature }, 200);
});
