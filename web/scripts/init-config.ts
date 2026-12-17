/**
 * One-time setup after deploying the program.
 * The signer must be the program upgrade authority. That key becomes config.admin
 * and is the key the server partial-signs on issue_statement (DOXXI_ISSUER_SECRET).
 *
 *   npx tsx scripts/init-config.ts
 */
import { readFileSync } from "fs";
import { homedir } from "os";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { PROGRAM_ID, configPda, decodeConfig, initializeConfigIx } from "@doxxi/sdk";
import { loadEnvFiles, requireEnv } from "./env";

loadEnvFiles();

const DEVNET_USDC = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

function loadKeypair(v: string): Keypair {
  const s = v.includes("/") ? readFileSync(v.replace(/^~/, homedir()), "utf8") : v;
  return Keypair.fromSecretKey(s.trim().startsWith("[") ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s.trim()));
}

async function main() {
  const configured = requireEnv("NEXT_PUBLIC_DOXXI_PROGRAM_ID", "Add NEXT_PUBLIC_DOXXI_PROGRAM_ID to web/.env.local.");
  if (configured !== PROGRAM_ID.toBase58()) {
    throw new Error(`NEXT_PUBLIC_DOXXI_PROGRAM_ID is ${configured}. The SDK builds instructions for ${PROGRAM_ID.toBase58()}.`);
  }
  const admin = loadKeypair(requireEnv("DOXXI_ISSUER_SECRET", "Run `npx tsx scripts/keygen.ts` and paste its line into web/.env.local."));
  const upgradeAuthority = loadKeypair(process.env.ADMIN_KEYPAIR?.trim() || "~/.config/solana/id.json");
  if (!upgradeAuthority.publicKey.equals(admin.publicKey)) {
    throw new Error("DOXXI_ISSUER_SECRET must be the upgrade authority. That key becomes config.admin and co-signs issue_statement.");
  }
  const treasury = new PublicKey(requireEnv("DOXXI_TREASURY", "Set DOXXI_TREASURY to the wallet that receives USDC."));
  const paymentMint = new PublicKey(process.env.PAYMENT_USDC_MINT?.trim() || DEVNET_USDC.toBase58());
  const rpc =
    [process.env.RPC_URL, process.env.NEXT_PUBLIC_RPC_URL].map((v) => v?.trim()).find((v) => v && /^https?:\/\//.test(v)) ??
    "https://api.devnet.solana.com";
  const conn = new Connection(rpc, "confirmed");
  const config = configPda();

  console.log(
    `program  ${PROGRAM_ID.toBase58()}\nadmin    ${admin.publicKey.toBase58()}\ntreasury ${treasury.toBase58()}\nmint     ${paymentMint.toBase58()}\nrpc      ${rpc}`,
  );

  const existing = await conn.getAccountInfo(config);
  if (existing) {
    const onchain = decodeConfig(existing.data);
    if (onchain && onchain.admin.equals(admin.publicKey) && onchain.treasury.equals(treasury) && onchain.paymentMint.equals(paymentMint)) {
      console.log(`\nConfig ${config.toBase58()} already matches. Nothing to do.`);
      return;
    }
    console.error(`\nConfig ${config.toBase58()} exists and does not match these keys. Use update_config from the admin.`);
    process.exitCode = 1;
    return;
  }

  const ix = await initializeConfigIx({
    admin: admin.publicKey,
    issuer: admin.publicKey,
    treasury,
    paymentMint,
  });
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [admin]);
  console.log(`\nConfig ${config.toBase58()} initialised\nhttps://explorer.solana.com/tx/${sig}?cluster=devnet`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
