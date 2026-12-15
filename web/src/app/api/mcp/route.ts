import { z } from "zod";
import { env } from "@/lib/server/config";
import { CHAIN_IDS } from "@/lib/chains";
import { anyWallet, chainSchema, checkWallet, currencySchema, requireLiveData, solAddress } from "@/lib/server/http";
import { verifyStatement } from "@/lib/server/statements";
import { incomeReport, thresholdCheck } from "@/lib/server/verify";

/**
 * Minimal MCP server (Streamable HTTP, stateless JSON responses) so AI agents can use Doxxi as a tool.
 * Free tool: verify_statement. Paid tools need `Authorization: Bearer <api key>` on the MCP connection,
 * or `demo: true` for synthetic data. Pay-per-call agents can use the REST endpoints' HTTP 402 flow instead.
 */

const chainProp = {
  type: "string",
  enum: CHAIN_IDS,
  default: "solana",
  description: "Chain the wallet is on. EVM chains take a 0x address.",
};

const TOOLS = [
  {
    name: "verify_statement",
    description: "Check a Doxxi income statement (by its Solana account address) against its onchain record. Free.",
    inputSchema: { type: "object", properties: { account: { type: "string" } }, required: ["account"] },
  },
  {
    name: "check_income_threshold",
    description:
      "Does a wallet (Solana, Ethereum, Base, Arbitrum, Optimism or Polygon) earn at least `monthlyMin` (in `currency`) in each of the last `months` full months? Returns pass/fail per month, never amounts.",
    inputSchema: {
      type: "object",
      properties: {
        wallet: { type: "string" },
        chain: chainProp,
        currency: { type: "string", default: "USD" },
        monthlyMin: { type: "number" },
        months: { type: "integer", minimum: 1, maximum: 12, default: 3 },
        minTrust: { type: "string", enum: ["any", "known_payer", "payer_confirmed"], default: "any" },
        demo: { type: "boolean", default: false },
      },
      required: ["wallet", "monthlyMin"],
    },
  },
  {
    name: "income_report",
    description:
      "Verified income summary for a wallet (Solana, Ethereum, Base, Arbitrum, Optimism or Polygon) over a period: totals in local currency, monthly breakdown, trust mix and a confidence score.",
    inputSchema: {
      type: "object",
      properties: {
        wallet: { type: "string" },
        chain: chainProp,
        days: { type: "integer", minimum: 7, maximum: 365, default: 180 },
        currency: { type: "string", default: "USD" },
        demo: { type: "boolean", default: false },
      },
      required: ["wallet"],
    },
  },
];

type RpcReq = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

const ok = (id: RpcReq["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const err = (id: RpcReq["id"], code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
const text = (obj: unknown, isError = false) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }], isError });

function authorized(req: Request) {
  const a = req.headers.get("authorization");
  return !!a?.startsWith("Bearer ") && env.apiKeys.includes(a.slice(7).trim());
}

const PAYWALL =
  "This tool needs an API key on the MCP connection (Authorization: Bearer <key>). Without one, pass demo: true, " +
  "or call the REST endpoint (POST /api/v1/verify/threshold or /api/v1/verify/income) and pay per call in USDC via HTTP 402.";

async function callTool(req: Request, name: string, args: Record<string, unknown>) {
  if (name === "verify_statement") {
    const { account } = z.object({ account: solAddress }).parse(args);
    const v = await verifyStatement(account);
    return text({ status: v.status, checks: v.checks, totals: v.document?.totals, currency: v.document?.currency, earner: v.document?.earner, period: v.document?.period });
  }
  if (name === "check_income_threshold") {
    const a = z
      .object({
        chain: chainSchema,
        wallet: anyWallet,
        currency: currencySchema.default("USD"),
        monthlyMin: z.number().positive(),
        months: z.number().int().min(1).max(12).default(3),
        minTrust: z.enum(["any", "known_payer", "payer_confirmed"]).default("any"),
        demo: z.boolean().default(false),
      })
      .parse(args);
    if (!a.demo && !authorized(req)) return text(PAYWALL, true);
    requireLiveData(a.demo);
    return text(await thresholdCheck({ ...a, wallet: checkWallet(a.chain, a.wallet), ownWallets: [] }));
  }
  if (name === "income_report") {
    const a = z
      .object({ chain: chainSchema, wallet: anyWallet, days: z.number().int().min(7).max(365).default(180), currency: currencySchema.default("USD"), demo: z.boolean().default(false) })
      .parse(args);
    if (!a.demo && !authorized(req)) return text(PAYWALL, true);
    requireLiveData(a.demo);
    const to = Math.floor(Date.now() / 1000);
    return text(await incomeReport({ chain: a.chain, address: checkWallet(a.chain, a.wallet), from: to - a.days * 86400, to, currency: a.currency, ownWallets: [], demo: a.demo }, false));
  }
  return null;
}

async function dispatch(req: Request, m: RpcReq) {
  switch (m.method) {
    case "initialize":
      return ok(m.id, {
        protocolVersion: (m.params?.protocolVersion as string) ?? "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "doxxi", title: "Doxxi income verification", version: "1.0.0" },
        instructions: "Verify income earned onchain by Solana and EVM (Ethereum, Base, Arbitrum, Optimism, Polygon) wallets, valued in local currency. Use verify_statement for statements people share; check_income_threshold for yes/no affordability checks.",
      });
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, { tools: TOOLS });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      try {
        const r = await callTool(req, name, (m.params?.arguments as Record<string, unknown>) ?? {});
        return r ? ok(m.id, r) : err(m.id, -32602, `Unknown tool: ${name}`);
      } catch (e) {
        const msg = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
        return ok(m.id, text(`Error: ${msg}`, true));
      }
    }
    default:
      return m.id === undefined ? null : err(m.id, -32601, `Method not found: ${m.method}`);
  }
}

export async function POST(req: Request) {
  let body: RpcReq | RpcReq[];
  try {
    body = await req.json();
  } catch {
    return Response.json(err(null, -32700, "Parse error"), { status: 400 });
  }
  const batch = Array.isArray(body) ? body : [body];
  const results = (await Promise.all(batch.map((m) => dispatch(req, m)))).filter(Boolean);
  if (results.length === 0) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? results : results[0], { headers: { "access-control-allow-origin": "*" } });
}

export function GET() {
  return new Response("Doxxi MCP endpoint: POST JSON-RPC here (Streamable HTTP, stateless).", { status: 405, headers: { allow: "POST" } });
}

/** Scans on a public RPC can take a while for busy wallets. */
export const maxDuration = 300;
