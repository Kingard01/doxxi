import { connection } from "next/server";
import { openApiSpec } from "@/lib/openapi";
import { env } from "@/lib/server/config";

export async function GET() {
  await connection();
  return Response.json(openApiSpec(env.publicBaseUrl), { headers: { "access-control-allow-origin": "*" } });
}
