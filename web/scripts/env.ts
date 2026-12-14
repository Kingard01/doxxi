/** Loads web/.env.local (then .env) into process.env without overriding variables already set in the shell. */
import { existsSync, readFileSync } from "fs";
import { join } from "path";

export function loadEnvFiles(): void {
  const root = join(__dirname, "..");
  for (const name of [".env.local", ".env"]) {
    const file = join(root, name);
    if (!existsSync(file)) continue;
    for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 1) continue;
      const key = line.slice(0, eq).replace(/^export\s+/, "").trim();
      let val = line.slice(eq + 1).trim();
      const q = val[0];
      if ((q === '"' || q === "'") && val.indexOf(q, 1) > 0) val = val.slice(1, val.indexOf(q, 1));
      else val = val.replace(/\s+#.*$/, "").trim(); // strip inline comments, like dotenv/Next.js
      if (process.env[key] === undefined) process.env[key] = val;
    }
  }
}

export function requireEnv(key: string, hint: string): string {
  const v = process.env[key]?.trim();
  if (!v) {
    console.error(`Missing ${key}. ${hint}`);
    process.exit(1);
  }
  return v;
}