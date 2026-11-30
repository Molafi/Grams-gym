"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertRole } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { isCoachKey, type CoachKey } from "@/lib/coaches";
import { COACH_ACCOUNT_PREFIX, getCoachAccounts } from "@/lib/coach-accounts";
import { formatMemberNumber, parseMemberNumber } from "@/lib/member-number";

export type TraineeState = {
  ok?: boolean;
  error?: "invalid" | "notFound" | "protected" | "notTeam";
  name?: string | null;
  memberNumber?: string;
  /** assignTrainee: the coach the member had before, if it was another one. */
  movedFrom?: CoachKey;
  /** linkCoachAccount: the link was removed. */
  unlinked?: boolean;
};

const localeOf = (fd: FormData) => (fd.get("locale") === "en" ? "en" : "ar");
const revalidate = (fd: FormData) => revalidatePath(`/${localeOf(fd)}/admin`, "layout");

/**
 * Staff and coaches: put a member on a coach's trainee list. Same field as the member's own
 * choice in Account → PT coach, so the member sees it there and can still change it.
 */
export async function assignTrainee(_prev: TraineeState, fd: FormData): Promise<TraineeState> {
  const actor = await assertRole("STAFF");
  const coach = fd.get("coach");
  const number = parseMemberNumber(String(fd.get("memberNumber") ?? ""));
  if (!isCoachKey(coach) || !number) return { error: "invalid" };
  const user = await db.user.findUnique({
    where: { memberNumber: number },
    select: { id: true, name: true, ptCoach: true, isGuest: true, isTestAccount: true },
  });
  if (!user) return { error: "notFound" };
  if (user.isGuest || user.isTestAccount) return { error: "protected" };
  const memberNumber = formatMemberNumber(number);
  if (user.ptCoach === coach) return { ok: true, name: user.name, memberNumber };
  await db.user.update({ where: { id: user.id }, data: { ptCoach: coach, ptCoachSetAt: new Date() } });
  await audit(actor.id, "user.coach", "User", user.id, { coach, from: user.ptCoach, via: "trainees" });
  revalidate(fd);
  return { ok: true, name: user.name, memberNumber, movedFrom: isCoachKey(user.ptCoach) ? user.ptCoach : undefined };
}

/** Staff and coaches: take a member off a coach's trainee list. */
export async function removeTrainee(fd: FormData): Promise<void> {
  const actor = await assertRole("STAFF");
  const id = String(fd.get("id") ?? "");
  const coach = fd.get("coach");
  if (!id || !isCoachKey(coach)) return;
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
