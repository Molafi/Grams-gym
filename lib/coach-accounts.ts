import "server-only";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { COACH_KEYS, FIRST_COACH, isCoachKey, type CoachKey } from "@/lib/coaches";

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

export type CoachScope = { coach: CoachKey | null; mine: CoachKey | null; isAdmin: boolean };

/**
 * Which coach a page or action works on. Coaches (STAFF): only their own, whatever was asked
 * (null if their account isn't linked). Admins: the requested coach; on pages (not `strict`)
 * a missing one falls back to their own, then the first coach.
 */
export async function coachScope(actor: { role: Role; memberNumber: number }, requested: unknown, opts: { strict?: boolean } = {}): Promise<CoachScope> {
  const mine = coachKeyFor(actor.memberNumber, await getCoachAccounts());
  if (actor.role !== "ADMIN") return { coach: mine, mine, isAdmin: false };
  const coach = isCoachKey(requested) ? requested : opts.strict ? null : (mine ?? FIRST_COACH);
  return { coach, mine, isAdmin: true };
}

/** Whether this actor may see and change things about a trainee whose coach is `ptCoach`. */
export function canManageTrainee(scope: CoachScope, ptCoach: string | null): boolean {
  return scope.isAdmin || (scope.mine !== null && ptCoach === scope.mine);
}
