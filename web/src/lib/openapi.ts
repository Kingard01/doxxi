// OpenAPI 3.1 description of Doxxi's public and paid API. Served at /api/v1/openapi.json.

import { CHAIN_IDS } from "./chains";
import { PRICES_USDC, usd } from "./prices";

const scanProps = {
  chain: {
    type: "string",
    enum: CHAIN_IDS,
    default: "solana",
    description: "Chain the wallet is on: solana, ethereum, base, arbitrum, optimism or polygon. EVM chains take a 0x address.",
  },
  wallet: { type: "string", description: "Address of the earner's wallet (Solana base58 or EVM 0x, matching `chain`)" },
  from: { type: "integer", description: "Period start, unix seconds" },
  to: { type: "integer", description: "Period end, unix seconds (max 12 months after from)" },
  currency: { type: "string", example: "NGN", description: "ISO 4217 code: NGN, USD, EUR, GBP, INR, THB, PHP, VND, IDR, MYR, PKR, BRL, ZAR, TRY, AED, SGD" },
  ownWallets: { type: "array", items: { type: "string" }, description: "Other wallets the earner controls; transfers from them are excluded" },
  demo: { type: "boolean", description: "Use synthetic demo data. Free, no payment needed — for integration testing." },
};

const paymentRequired = {
  description:
    "Payment required. Body follows the x402 shape with scheme `solana-pay-reference`. `accepts` lists USDC and, when a SOL price is available, SOL: pay one option's `maxAmountRequired` (base units) to `payTo` with `extra.reference` attached as a read-only key, then retry with `X-PAYMENT: base64(JSON{token, signature})`.",
  content: { "application/json": { schema: { $ref: "#/components/schemas/PaymentRequired" } } },
};

export function openApiSpec(baseUrl: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Doxxi API",
      version: "1.0.0",
      description:
        "Verifiable income for the onchain workforce. Check what a Solana or EVM (Ethereum, Base, Arbitrum, Optimism, Polygon) wallet earned, valued in local currency at the moment of receipt, with a trust breakdown. Paid endpoints accept an API key or per-call USDC or SOL payment over HTTP 402, so autonomous agents can pay as they go.",
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        apiKey: { type: "http", scheme: "bearer", description: "Subscription API key" },
        x402: { type: "apiKey", in: "header", name: "X-PAYMENT", description: "Per-call USDC or SOL payment proof" },
      },
      schemas: {
        PaymentRequired: {
          type: "object",
          properties: {
            x402Version: { type: "integer", example: 1 },
            error: { type: "string" },
            accepts: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  scheme: { type: "string", example: "solana-pay-reference" },
                  network: { type: "string", example: "solana-devnet" },
                  asset: { type: "string", description: "USDC mint, or SOL" },
                  assetSymbol: { type: "string", enum: ["USDC", "SOL"] },
                  decimals: { type: "integer" },
                  maxAmountRequired: { type: "string", example: "250000" },
                  payTo: { type: "string" },
                  resource: { type: "string" },
                  maxTimeoutSeconds: { type: "integer" },
                  extra: {
                    type: "object",
                    properties: { reference: { type: "string" }, token: { type: "string" }, header: { type: "string" } },
                  },
                },
              },
            },
          },
        },
        Verdict: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["valid", "tampered", "revoked", "unanchored", "demo", "report", "not_found"] },
            account: { type: "string" },
            checks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, label: { type: "string" }, ok: { type: ["boolean", "null"] } } } },
            document: { type: "object" },
            onchain: { type: "object" },
          },
        },
      },
    },
    paths: {
      "/api/v1/verify/income": {
        post: {
          summary: "Verified income summary for a wallet",
          description: `${usd(PRICES_USDC.income)} per call in USDC or SOL. Totals, monthly breakdown, trust mix, price-quality mix and a 0–100 confidence score.`,
          security: [{ apiKey: [] }, { x402: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["address", "from", "to"],
                  properties: {
                    chain: scanProps.chain,
                    address: scanProps.wallet,
                    from: scanProps.from,
                    to: scanProps.to,
                    currency: scanProps.currency,
                    ownWallets: scanProps.ownWallets,
                    detail: { type: "boolean", description: "Include line items" },
                    demo: scanProps.demo,
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Income report" }, "402": paymentRequired },
        },
      },
      "/api/v1/verify/threshold": {
        post: {
          summary: "Private income threshold check",
          description:
            `${usd(PRICES_USDC.threshold)} per call in USDC or SOL. Does the wallet earn at least \`monthlyMin\` in each of the last \`months\` full months? Returns pass/fail per month — never amounts.`,
          security: [{ apiKey: [] }, { x402: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["wallet", "monthlyMin"],
                  properties: {
                    chain: scanProps.chain,
                    wallet: scanProps.wallet,
                    currency: scanProps.currency,
                    monthlyMin: { type: "number", example: 500000 },
                    months: { type: "integer", minimum: 1, maximum: 12, default: 3 },
                    minTrust: { type: "string", enum: ["any", "known_payer", "payer_confirmed"], default: "any" },
                    ownWallets: scanProps.ownWallets,
                    demo: scanProps.demo,
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Threshold result" }, "402": paymentRequired },
        },
      },
      "/api/v1/reports": {
        post: {
          summary: "Third-party wallet report with a printable PDF",
          description: `${usd(PRICES_USDC.report)} per report in USDC or SOL. Any wallet; the wallet's owner does not sign it, so it is labelled a third-party report and does not prove ownership. Signed by the Doxxi issuer key (Ed25519 over the document's SHA-256). Retrying with the same X-PAYMENT returns the same report. Verify or download it at /api/v1/statements/{id} and /api/v1/statements/{id}/pdf.`,
          security: [{ apiKey: [] }, { x402: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["address", "from", "to"],
                  properties: {
                    chain: scanProps.chain,
                    address: scanProps.wallet,
                    from: scanProps.from,
                    to: scanProps.to,
                    currency: scanProps.currency,
                    ownWallets: scanProps.ownWallets,
                    demo: scanProps.demo,
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Report id, verification URL and PDF URL" }, "402": paymentRequired },
        },
      },
      "/api/v1/statements/{account}": {
        get: {
          summary: "Verify an income statement",
          description: "Free. Checks the stored statement against its onchain record: hash, earner, issuer co-signature, totals, revocation.",
          parameters: [{ name: "account", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Verdict", content: { "application/json": { schema: { $ref: "#/components/schemas/Verdict" } } } } },
        },
      },
      "/api/v1/statements/verify-document": {
        post: {
          summary: "Verify a statement JSON you were given",
          description: "Free. Hashes the supplied document and compares it to the chain, without relying on Doxxi's stored copy.",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { document: { type: "object" } } } } } },
          responses: { "200": { description: "Verdict" } },
        },
      },
      "/api/v1/statements/{account}/pdf": {
        get: {
          summary: "Statement PDF",
          parameters: [{ name: "account", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "PDF", content: { "application/pdf": {} } } },
        },
      },
    },
  };
}
