/**
 * One-time setup after deploying the program: registers the issuer key that co-signs statements.
 * Must be run with the program's upgrade authority (defaults to ~/.config/solana/id.json).
 * Reads NEXT_PUBLIC_DOXXI_PROGRAM_ID and DOXXI_ISSUER_SECRET from web/.env.local.
 *
 *   npx tsx scripts/init-config.ts
 *
 * Optional overrides: ADMIN_KEYPAIR=<path|base58|json>, RPC_URL=<url>
 */
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { homedir } from "os";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { loadEnvFiles, requireEnv } from "./env";

loadEnvFiles();

const BPF_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

/** Accepts a keypair file path (~/... or /...), a JSON byte array, or a base58 secret. */
function loadKeypair(v: string): Keypair {
  const s = v.includes("/") ? readFileSync(v.replace(/^~/, homedir()), "utf8") : v;
  return Keypair.fromSecretKey(s.trim().startsWith("[") ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s.trim()));
}

async function main() {
  const programId = new PublicKey(requireEnv("NEXT_PUBLIC_DOXXI_PROGRAM_ID", "Add NEXT_PUBLIC_DOXXI_PROGRAM_ID=<program id> to web/.env.local."));
  const issuer = loadKeypair(requireEnv("DOXXI_ISSUER_SECRET", "Run `npx tsx scripts/keygen.ts` and paste its line into web/.env.local.")).publicKey;
  const admin = loadKeypair(process.env.ADMIN_KEYPAIR?.trim() || "~/.config/solana/id.json");
  const rpc = [process.env.RPC_URL, process.env.NEXT_PUBLIC_RPC_URL].map((v) => v?.trim()).find((v) => v && /^https?:\/\//.test(v)) ?? "https://api.devnet.solana.com";
  const conn = new Connection(rpc, "confirmed");

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], programId);
  const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], BPF_UPGRADEABLE);

  console.log(`program ${programId.toBase58()}\nadmin   ${admin.publicKey.toBase58()}\nissuer  ${issuer.toBase58()}\nrpc     ${rpc}`);

  const existing = await conn.getAccountInfo(config);
  if (existing) {
    // Layout: 8-byte discriminator | admin (32) | issuer (32) | bump (1)
    const onchainIssuer = new PublicKey(existing.data.subarray(40, 72));
    if (onchainIssuer.equals(issuer)) {
      console.log(`\nConfig ${config.toBase58()} already exists and its issuer matches DOXXI_ISSUER_SECRET. Nothing to do.`);
    } else {
      console.error(
        `\nConfig ${config.toBase58()} exists but its issuer is ${onchainIssuer.toBase58()}, not ${issuer.toBase58()}.` +
          `\nStatements signed with the current DOXXI_ISSUER_SECRET will be rejected. Rotate it with set_issuer.`,
      );
      process.exitCode = 1;
    }
    return;
  }

  const disc = createHash("sha256").update("global:initialize_config").digest().subarray(0, 8);
  const ix = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: programId, isSigner: false, isWritable: false },
      { pubkey: programData, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([disc, issuer.toBuffer()]),
  });
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [admin]);
  console.log(`\nConfig ${config.toBase58()} initialised with issuer ${issuer.toBase58()}\nhttps://explorer.solana.com/tx/${sig}?cluster=devnet`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});