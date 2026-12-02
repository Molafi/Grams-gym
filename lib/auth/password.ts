// No "server-only" import: scripts/create-admin.ts (run with tsx) uses this too. Nothing secret here.
import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Password hashing with Node's built-in scrypt (no native dependency).
 * Format: scrypt$N$r$p$<salt b64>$<hash b64>
 */
// N = 2^17, r = 8, p = 1: OWASP's recommended minimum for scrypt (uses 128 MB per hash).
// Hashes made with the older N = 2^14 still verify and are re-hashed at the next sign-in
// (needsRehash, lib/auth/auth.ts).
const N = 131072;
const R = 8;
const P = 1;
const KEYLEN = 32;
/** Highest N accepted from a stored hash (guards memory use). */
const MAX_N = 1 << 20;

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  // Node's default memory cap (32 MB) is below what N = 2^17 needs (128 · N · r bytes).
  const maxmem = 128 * (opts.N ?? N) * (opts.r ?? R) + 32 * 1024 * 1024;
  return new Promise((resolve, reject) => scryptCb(password, salt, keylen, { ...opts, maxmem }, (err, key) => (err ? reject(err) : resolve(key))));
}

/** True for a hash made with weaker settings than today's. */
export function needsRehash(stored: string): boolean {
  const parts = stored.split("$");
  return parts[0] === "scrypt" && (Number(parts[1]) < N || Number(parts[2]) < R);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

// Used when the member number doesn't exist, so response time doesn't reveal which numbers are real.
const DUMMY = `scrypt$${N}$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const parts = (stored ?? DUMMY).split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  if (!(Number(n) > 1 && Number(n) <= MAX_N && Number(r) >= 1 && Number(r) <= 32 && Number(p) >= 1 && Number(p) <= 4)) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return stored != null && actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Readable temporary password for staff to hand over (no 0/O/1/l/I). */
export function temporaryPassword(length = 10): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join("");
}

export const PASSWORD_MIN = 8;

/** Passwords people pick most often (lower-case). Guessed first by anyone trying accounts. */
const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "qwerty", "qwerty123", "qwertyuiop", "asdfghjkl", "zxcvbnm",
  "iloveyou", "princess", "sunshine", "football", "baseball", "welcome", "welcome1", "admin123", "letmein", "monkey",
  "dragon", "master", "superman", "batman", "abc12345", "abcd1234", "a1b2c3d4", "aa123456", "1q2w3e4r", "1q2w3e4r5t",
  "q1w2e3r4", "zaq12wsx", "1qaz2wsx", "gymgym", "grams", "gramsgym", "gramsgym1", "gramsgym123", "gym12345", "fitness",
  "bodybuilding", "jordan", "amman", "amman123", "palestine", "mohammad", "mohammed", "muhammad", "ahmad123",
]);

/**
 * Easy to guess: a common password, the same character over and over, a run like 12345678 or
 * abcdefgh, or containing the member's own number or phone digits.
 */
export function isWeakPassword(password: string, about: { memberNumber?: number; phoneDigits?: string | null } = {}): boolean {
  const p = password.normalize("NFKC").toLowerCase();
  if (COMMON.has(p)) return true;
  if (/^(.)\1+$/.test(p)) return true;
  // Runs up or down: 12345678, 87654321, abcdefgh…
  const codes = [...p].map((c) => c.codePointAt(0)!);
  const steps = new Set(codes.slice(1).map((c, i) => c - codes[i]!));
  if (steps.size === 1 && (steps.has(1) || steps.has(-1))) return true;
  // Digits only and short patterns like 11223344 or 12121212.
  if (/^(\d{1,2})\1+$/.test(p) || /^(\d)\1(\d)\2(\d)\3(\d)\4$/.test(p)) return true;
  const digits = p.replace(/\D/g, "");
  const number = about.memberNumber ? String(about.memberNumber) : "";
  if (number.length >= 3 && digits.includes(number) && digits.length - number.length < 4) return true;
  const phone = (about.phoneDigits ?? "").slice(-8);
  if (phone.length >= 7 && digits.includes(phone)) return true;
  return false;
}
