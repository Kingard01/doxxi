import { connection } from "next/server";
import { env, historyProvider, issuerKeypair, liveDataAvailable, livePricesAvailable } from "@/lib/server/config";
import { json, paymentsConfigured } from "@/lib/server/payments";

/** Which capabilities this deployment has configured (no secrets). */
export async function GET() {
  await connection();
  return json(
    {
      ok: true,
      cluster: env.cluster,
      programId: env.programId,
      issuer: issuerKeypair()?.publicKey.toBase58() ?? null,
      liveData: liveDataAvailable(),
      historyProvider: historyProvider(),
      livePrices: livePricesAvailable(),
      payPerCall: paymentsConfigured(),
      treasury: env.treasury || null,
      usdcMint: env.usdcMint,
    },
    200,
  );
}
