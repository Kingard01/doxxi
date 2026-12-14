import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { env } from "./config";

/**
 * Tiny key-value store.
 *  - Production: Upstash Redis over REST (set UPSTASH_REDIS_REST_URL / _TOKEN). Works on Vercel.
 *  - Local dev: JSON files under .data/ (not durable on serverless hosts).
 */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  /** Set only if absent. Returns true if this call created the key. Used for replay protection. */
  setNX<T>(key: string, value: T, ttlSeconds?: number): Promise<boolean>;
  incr(key: string, ttlSeconds?: number): Promise<number>;
}

class UpstashKV implements KV {
  constructor(private url: string, private token: string) {}
  private async cmd<T>(args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { result: T; error?: string };
    if (json.error) throw new Error(`Upstash: ${json.error}`);
    return json.result;
  }
  async get<T>(key: string) {
    const r = await this.cmd<string | null>(["GET", key]);
    return r == null ? null : (JSON.parse(r) as T);
  }
  async set<T>(key: string, value: T, ttl?: number) {
    const args: (string | number)[] = ["SET", key, JSON.stringify(value)];
    if (ttl) args.push("EX", ttl);
    await this.cmd(args);
  }
  async setNX<T>(key: string, value: T, ttl?: number) {
    const args: (string | number)[] = ["SET", key, JSON.stringify(value), "NX"];
    if (ttl) args.push("EX", ttl);
    return (await this.cmd<string | null>(args)) === "OK";
  }
  async incr(key: string, ttl?: number) {
    const n = await this.cmd<number>(["INCR", key]);
    if (ttl && n === 1) await this.cmd(["EXPIRE", key, ttl]);
    return n;
  }
}

interface Entry {
  v: unknown;
  exp: number | null;
}

class FileKV implements KV {
  private dir = path.join(process.cwd(), ".data");
  private mem = new Map<string, Entry>();
  private file(key: string) {
    return path.join(this.dir, encodeURIComponent(key) + ".json");
  }
  private async read(key: string): Promise<Entry | null> {
    const m = this.mem.get(key);
    const e =
      m ??
      (await fs
        .readFile(this.file(key), "utf8")
        .then((s) => JSON.parse(s) as Entry)
        .catch(() => null));
    if (!e) return null;
    if (e.exp && e.exp < Date.now()) {
      this.mem.delete(key);
      await fs.rm(this.file(key), { force: true });
      return null;
    }
    this.mem.set(key, e);
    return e;
  }
  private async write(key: string, e: Entry) {
    this.mem.set(key, e);
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(key), JSON.stringify(e));
  }
  async get<T>(key: string) {
    return ((await this.read(key))?.v as T) ?? null;
  }
  async set<T>(key: string, value: T, ttl?: number) {
    await this.write(key, { v: value, exp: ttl ? Date.now() + ttl * 1000 : null });
  }
  async setNX<T>(key: string, value: T, ttl?: number) {
    if (await this.read(key)) return false;
    await this.set(key, value, ttl);
    return true;
  }
  async incr(key: string, ttl?: number) {
    const e = await this.read(key);
    const n = ((e?.v as number) ?? 0) + 1;
    await this.write(key, { v: n, exp: e?.exp ?? (ttl ? Date.now() + ttl * 1000 : null) });
    return n;
  }
}

let kv: KV | null = null;
export function store(): KV {
  if (!kv) kv = env.upstashUrl && env.upstashToken ? new UpstashKV(env.upstashUrl, env.upstashToken) : new FileKV();
  return kv;
}

/** Memoise an async producer in the KV store. */
export async function cached<T>(key: string, ttlSeconds: number, produce: () => Promise<T>): Promise<T> {
  const hit = await store().get<{ v: T }>(key);
  if (hit !== null) return hit.v;
  const v = await produce();
  await store().set(key, { v }, ttlSeconds);
  return v;
}
