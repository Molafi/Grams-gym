"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertRole, hasRole, type SessionUser } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { isCoachKey, type CoachKey } from "@/lib/coaches";
import { COACH_ACCOUNT_PREFIX, coachKeyFor, getCoachAccounts } from "@/lib/coach-accounts";
import { formatMemberNumber, parseMemberNumber } from "@/lib/member-number";

export type TraineeState = {
  ok?: boolean;
  error?: "invalid" | "notFound" | "protected" | "notTeam" | "notLinked" | "otherCoach";
  name?: string | null;
  memberNumber?: string;
  /** assignTrainee: the coach the member had before, if it was another one. */
  movedFrom?: CoachKey;
  /** assignTrainee by a coach: the member is with this other coach (only an admin can move them). */
  otherCoach?: CoachKey;
  /** linkCoachAccount: the link was removed. */
  unlinked?: boolean;
};

const localeOf = (fd: FormData) => (fd.get("locale") === "en" ? "en" : "ar");
const revalidate = (fd: FormData) => revalidatePath(`/${localeOf(fd)}/admin`, "layout");

/**
 * The coach list an action may change. Admins: any coach (from the form). Coaches (STAFF):
 * only their own, whatever the form says. null = nothing allowed.
 */
async function allowedCoach(actor: SessionUser, fd: FormData): Promise<CoachKey | null> {
  if (hasRole(actor, "ADMIN")) {
    const coach = fd.get("coach");
    return isCoachKey(coach) ? coach : null;
  }
  return coachKeyFor(actor.memberNumber, await getCoachAccounts());
}

/**
 * Put a member on a coach's trainee list. Same field as the member's own choice in
 * Account → PT coach, so the member sees it there and can still change it.
 */
export async function assignTrainee(_prev: TraineeState, fd: FormData): Promise<TraineeState> {
  const actor = await assertRole("STAFF");
  const isAdmin = hasRole(actor, "ADMIN");
  const coach = await allowedCoach(actor, fd);
  if (!coach) return { error: isAdmin ? "invalid" : "notLinked" };
  const number = parseMemberNumber(String(fd.get("memberNumber") ?? ""));
  if (!number) return { error: "invalid" };
  const user = await db.user.findUnique({
    where: { memberNumber: number },
    select: { id: true, name: true, ptCoach: true, isGuest: true, isTestAccount: true },
  });
  if (!user) return { error: "notFound" };
  if (user.isGuest || user.isTestAccount) return { error: "protected" };
  const memberNumber = formatMemberNumber(number);
  if (user.ptCoach === coach) return { ok: true, name: user.name, memberNumber };
  const from = isCoachKey(user.ptCoach) ? user.ptCoach : undefined;
  // A coach can't take another coach's trainee; an admin can move them.
  if (from && !isAdmin) return { error: "otherCoach", name: user.name, memberNumber, otherCoach: from };
  // Only while nobody else changed the coach meanwhile.
  const res = await db.user.updateMany({ where: { id: user.id, ptCoach: user.ptCoach }, data: { ptCoach: coach, ptCoachSetAt: new Date() } });
  if (!res.count) return { error: "invalid" };
  await audit(actor.id, "user.coach", "User", user.id, { coach, from: user.ptCoach, via: "trainees" });
  revalidate(fd);
  return { ok: true, name: user.name, memberNumber, movedFrom: from };
}

/** Take a member off a coach's trainee list (a coach: only off their own). */
export async function removeTrainee(fd: FormData): Promise<void> {
  const actor = await assertRole("STAFF");
  const id = String(fd.get("id") ?? "");
  const coach = await allowedCoach(actor, fd);
  if (!id || !coach) return;
  // Only while they're still this coach's trainee (the page may be out of date).
  const res = await db.user.updateMany({ where: { id, ptCoach: coach }, data: { ptCoach: null, ptCoachSetAt: null } });
  if (res.count) await audit(actor.id, "user.coach", "User", id, { coach: null, from: coach, via: "trainees" });
  revalidate(fd);
}

/** Admins: which website account is this coach. Empty number = unlink. One coach per account. */
export async function linkCoachAccount(_prev: TraineeState, fd: FormData): Promise<TraineeState> {
  const actor = await assertRole("ADMIN");
  const coach = fd.get("coach");
  if (!isCoachKey(coach)) return { error: "invalid" };
  const key = `${COACH_ACCOUNT_PREFIX}${coach}`;
  const raw = String(fd.get("memberNumber") ?? "").trim();
  if (!raw) {
    await db.siteSetting.deleteMany({ where: { key } });
    await audit(actor.id, "coach.account", "SiteSetting", key, { coach, memberNumber: null });
    revalidate(fd);
    return { ok: true, unlinked: true };
  }
  const number = parseMemberNumber(raw);
  if (!number) return { error: "invalid" };
  const user = await db.user.findUnique({ where: { memberNumber: number }, select: { name: true, role: true, isGuest: true, isTestAccount: true } });
  if (!user) return { error: "notFound" };
  if (user.isGuest || user.isTestAccount) return { error: "protected" };
  if (user.role === "MEMBER") return { error: "notTeam" };
  const accounts = await getCoachAccounts();
  const others = Object.entries(accounts)
    .filter(([k, n]) => k !== coach && n === number)
    .map(([k]) => `${COACH_ACCOUNT_PREFIX}${k}`);
  await db.$transaction([
    db.siteSetting.deleteMany({ where: { key: { in: others } } }),
    db.siteSetting.upsert({ where: { key }, create: { key, value: String(number) }, update: { value: String(number) } }),
  ]);
  await audit(actor.id, "coach.account", "SiteSetting", key, { coach, memberNumber: number });
  revalidate(fd);
  return { ok: true, name: user.name, memberNumber: formatMemberNumber(number) };
}
