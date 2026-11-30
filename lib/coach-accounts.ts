import "server-only";
import { db } from "@/lib/db";
import { COACH_KEYS, isCoachKey, type CoachKey } from "@/lib/coaches";

/**
 * Which website account belongs to which coach (config/site.ts → coaches). Stored as site
 * settings `coachAccount.<key>` = membership number, set by an admin on /admin/trainees, so no
 * database change is needed and the numbers aren't in the code.
 */
export const COACH_ACCOUNT_PREFIX = "coachAccount.";

export async function getCoachAccounts(): Promise<Record<CoachKey, number | null>> {
  const rows = await db.siteSetting.findMany({ where: { key: { startsWith: COACH_ACCOUNT_PREFIX } } });
  const out = Object.fromEntries(COACH_KEYS.map((k) => [k, null])) as Record<CoachKey, number | null>;
  for (const r of rows) {
    const key = r.key.slice(COACH_ACCOUNT_PREFIX.length);
    const n = Number(r.value);
    if (isCoachKey(key) && Number.isSafeInteger(n) && n > 0) out[key] = n;
  }
  return out;
}

/** The coach this account is, if any. */
export function coachKeyFor(memberNumber: number, accounts: Record<CoachKey, number | null>): CoachKey | null {
  return COACH_KEYS.find((k) => accounts[k] === memberNumber) ?? null;
}
