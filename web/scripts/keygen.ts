/** Prints a fresh issuer keypair as a ready-to-paste line for web/.env.local. Keep the secret private. */
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const k = Keypair.generate();
console.log(`Issuer public key: ${k.publicKey.toBase58()}\n`);
console.log("Add this line to web/.env.local:\n");
console.log(`DOXXI_ISSUER_SECRET=${bs58.encode(k.secretKey)}`);