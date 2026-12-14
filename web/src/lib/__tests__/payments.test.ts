import { beforeAll, describe, expect, it } from "vitest";

let mod: typeof import("../server/payments");

beforeAll(async () => {
  process.env.PAYMENT_SECRET = "test-secret";
  process.env.DOXXI_TREASURY = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  process.env.DOXXI_API_KEYS = "doxxi_test_key";
  mod = await import("../server/payments");
});

describe("402 payment tokens", () => {
  it("round-trips and binds route, amount and reference", () => {
    const t = mod.issueToken(mod.PAID_ROUTES.income, "REF", 1000);
    const b = mod.readToken(t, 1001)!;
    expect(b).toMatchObject({ r: "verify.income", a: "250000", ref: "REF" });
  });
  it("rejects tampered and expired tokens", () => {
    const t = mod.issueToken(mod.PAID_ROUTES.threshold, "REF", 1000);
    const [enc, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(enc, "base64url").toString()), a: "1" })).toString("base64url");
    expect(mod.readToken(`${forged}.${sig}`, 1001)).toBeNull();
    expect(mod.readToken(t, 1000 + 601)).toBeNull();
  });
  it("returns 402 with requirements, accepts API keys", async () => {
    const r = await mod.requirePayment(new Request("http://x/api/v1/verify/income", { method: "POST" }), mod.PAID_ROUTES.income);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(402);
      const body = await r.response.json();
      expect(body.accepts[0]).toMatchObject({ scheme: "solana-pay-reference", maxAmountRequired: "250000" });
      expect(mod.readToken(body.accepts[0].extra.token)).not.toBeNull();
    }
    const ok = await mod.requirePayment(new Request("http://x", { headers: { authorization: "Bearer doxxi_test_key" } }), mod.PAID_ROUTES.income);
    expect(ok).toMatchObject({ ok: true, via: "api_key" });
  });
});
