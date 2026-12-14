/**
 * Example: an autonomous agent paying per call for Doxxi's verification API with USDC.
 *
 *   DOXXI_URL=https://your-doxxi.app AGENT_SECRET=<base58 or [..] secret key> RPC_URL=https://api.devnet.solana.com \
 *   npx tsx examples/agent-client.ts <wallet-to-check>
 *
 * The agent wallet needs a little SOL for fees and USDC (devnet USDC: faucet.circle.com).
 */
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";

const DOXXI_URL = process.env.DOXXI_URL ?? "http://localhost:3000";
const RPC_URL = process.env.RPC_URL ?? "https://api.devnet.solana.com";

function loadKey(): Keypair {
  const s = process.env.AGENT_SECRET ?? "";
  if (!s) throw new Error("Set AGENT_SECRET");
  return Keypair.fromSecretKey(s.trim().startsWith("[") ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s));
}

interface Requirement {
  asset: string;
  decimals: number;
  maxAmountRequired: string;
  payTo: string;
  extra: { reference: string; token: string; header: string };
}

/** Call a paid endpoint; if it answers 402, pay and retry once. */
async function paidPost(path: string, body: unknown, agent: Keypair, conn: Connection) {
  const url = DOXXI_URL + path;
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  let res = await fetch(url, init);
  if (res.status !== 402) return res.json();

  const { accepts } = (await res.json()) as { accepts: Requirement[] };
  const req = accepts[0];
  const mint = new PublicKey(req.asset);
  const treasury = new PublicKey(req.payTo);
  const ix = createTransferCheckedInstruction(
    getAssociatedTokenAddressSync(mint, agent.publicKey),
    mint,
    getAssociatedTokenAddressSync(mint, treasury),
    agent.publicKey,
    BigInt(req.maxAmountRequired),
    req.decimals,
  );
  // Solana Pay reference: an extra read-only, non-signer key that lets the server find this exact payment.
  ix.keys.push({ pubkey: new PublicKey(req.extra.reference), isSigner: false, isWritable: false });
  const signature = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [agent], { commitment: "confirmed" });
  console.log(`paid ${Number(req.maxAmountRequired) / 10 ** req.decimals} USDC — ${signature}`);

  const proof = Buffer.from(JSON.stringify({ token: req.extra.token, signature })).toString("base64");
  res = await fetch(url, { ...init, headers: { ...init.headers, [req.extra.header]: proof } });
  return res.json();
}

async function main() {
  const wallet = process.argv[2];
  if (!wallet) throw new Error("usage: agent-client.ts <wallet>");
  const agent = loadKey();
  const conn = new Connection(RPC_URL, "confirmed");

  // A lending agent asks: "has this wallet earned at least ₦500,000 every month for the last 3 months?"
  const answer = await paidPost(
    "/api/v1/verify/threshold",
    { wallet, currency: "NGN", monthlyMin: 500_000, months: 3, minTrust: "any" },
    agent,
    conn,
  );
  console.log(JSON.stringify(answer, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
