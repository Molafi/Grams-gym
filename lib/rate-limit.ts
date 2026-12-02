import "server-only";
import { headers } from "next/headers";
import { db } from "@/lib/db";

/**
 * Fixed-window rate limiter. The counters live in the database (table "RateLimit",
 * prisma/changes/20261203_rate_limit.sql), so every Vercel instance shares them and a cold start
 * doesn't reset them. One atomic statement per hit: no race between instances.
 *
 * If the table isn't there yet (SQL not run) or the database fails, it falls back to counters in
 * this server's memory (per instance, the old behaviour) and tries the database again a minute
 * later. A limiter problem never blocks the site.
 */
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

const RETRY_DB_AFTER_MS = 60_000;
let memoryUntil = 0;
let lastWarning = 0;

function switchToMemory(e: unknown) {
  memoryUntil = Date.now() + RETRY_DB_AFTER_MS;
  if (Date.now() - lastWarning < 10 * 60_000) return;
  lastWarning = Date.now();
  const msg = e instanceof Error ? e.message.split("\n").filter(Boolean).pop() : String(e);
  console.warn(`[rate-limit] shared counters unavailable, using this server's memory (run prisma/changes/20261203_rate_limit.sql): ${msg}`);
}

const dbUsable = () => Date.now() >= memoryUntil;

/** Keys hold IPs and member numbers; capped so a crafted header can't make huge rows. */
const cap = (key: string) => key.slice(0, 200);

export function rateLimitKey(scope: string, id: string) {
  return `${scope}:${id}`;
}

function memoryHit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    return { ok: true, retryAfter: 0 };
  }
  b.count += 1;
  return { ok: b.count <= limit, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
}

let lastSweep = 0;

/** Now and then, delete windows that ended over a day ago (keeps the table small). */
function sweep() {
  if (Date.now() - lastSweep < 10 * 60_000) return;
  lastSweep = Date.now();
  const before = new Date(Date.now() - 24 * 60 * 60_000);
  db.$executeRaw`DELETE FROM "RateLimit" WHERE "resetAt" < ${before}`.catch(() => {});
}

/** Count one hit on `key`. ok = still within `limit` for the current window. */
export async function hit(key: string, limit: number, windowMs: number): Promise<{ ok: boolean; retryAfter: number }> {
  key = cap(key);
  if (dbUsable()) {
    try {
      const now = new Date();
      const resetAt = new Date(now.getTime() + windowMs);
      const rows = await db.$queryRaw<{ count: number; resetAt: Date }[]>`
        INSERT INTO "RateLimit" ("key", "count", "resetAt") VALUES (${key}, 1, ${resetAt})
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN 1 ELSE "RateLimit"."count" + 1 END,
          "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN EXCLUDED."resetAt" ELSE "RateLimit"."resetAt" END
        RETURNING "count", "resetAt"`;
      sweep();
      const row = rows[0];
      if (row) {
        const count = Number(row.count);
        return { ok: count <= limit, retryAfter: count <= limit ? 0 : Math.max(1, Math.ceil((new Date(row.resetAt).getTime() - now.getTime()) / 1000)) };
      }
    } catch (e) {
      switchToMemory(e);
    }
  }
  return memoryHit(key, limit, windowMs);
}

/** Forget the hits on `key` (e.g. failed attempts, after one succeeds). */
export async function clearLimit(key: string): Promise<void> {
  key = cap(key);
  buckets.delete(key);
  if (!dbUsable()) return;
  try {
    await db.$executeRaw`DELETE FROM "RateLimit" WHERE "key" = ${key}`;
  } catch (e) {
    switchToMemory(e);
  }
}

/** Forget every key that starts with `prefix` (e.g. one member's failed sign-ins from every IP). */
export async function clearLimitPrefix(prefix: string): Promise<void> {
  for (const k of buckets.keys()) if (k.startsWith(prefix)) buckets.delete(k);
  if (!dbUsable()) return;
  const pattern = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  try {
    await db.$executeRaw`DELETE FROM "RateLimit" WHERE "key" LIKE ${pattern}`;
  } catch (e) {
    switchToMemory(e);
  }
}

/** True if `key` already used up `limit` in its current window (does not count as a hit). */
export async function isLimited(key: string, limit: number): Promise<boolean> {
  key = cap(key);
  if (dbUsable()) {
    try {
      const rows = await db.$queryRaw<{ count: number }[]>`
        SELECT "count" FROM "RateLimit" WHERE "key" = ${key} AND "resetAt" > ${new Date()}`;
      return Number(rows[0]?.count ?? 0) >= limit;
    } catch (e) {
      switchToMemory(e);
    }
  }
  const b = buckets.get(key);
  return Boolean(b && b.resetAt > Date.now() && b.count >= limit);
}

/**
 * The caller's IP. On Vercel, x-forwarded-for is set by Vercel's edge (a client can't fake the
 * first entry); x-real-ip is the fallback for local runs.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export class RateLimitError extends Error {
  constructor(public retryAfter: number) {
    super("RATE_LIMITED");
  }
}

/** Throws RateLimitError when the caller exceeded `limit` calls per `windowMs`. */
export async function enforceRateLimit(scope: string, limit: number, windowMs: number, id?: string) {
  const key = rateLimitKey(scope, id ?? (await clientIp()));
  const r = await hit(key, limit, windowMs);
  if (!r.ok) throw new RateLimitError(r.retryAfter);
}
