"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AppointmentStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { assertRole } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { canManageTrainee, coachScope } from "@/lib/coach-accounts";
import { ammanTime, dayTimeToDate } from "@/lib/calendar";

/**
 * Coach calendar and trainee notes (app/[locale]/admin/calendar, app/[locale]/admin/trainees/[id]).
 * Coaches (STAFF) only touch their own calendar and their own trainees; admins any coach's.
 */

const localeOf = (fd: FormData) => (fd.get("locale") === "en" ? "en" : "ar");
const revalidate = (fd: FormData) => revalidatePath(`/${localeOf(fd)}/admin`, "layout");

const STATUSES = ["scheduled", "done", "cancelled", "no_show"] as const satisfies readonly AppointmentStatus[];
const id = z.string().regex(/^[a-z0-9]{10,40}$/i);
const DAY = 86_400_000;

export type AppointmentState = {
  ok?: boolean;
  error?: "invalid" | "notLinked" | "notTrainee" | "time" | "titleNeeded";
  /** Saved, but overlaps another scheduled appointment of the same coach at this time. */
  overlap?: string;
};

const appointmentSchema = z.object({
  day: z.string().trim().min(10).max(10),
  time: z.string().trim().min(5).max(5),
  minutes: z.coerce.number().int().min(15).max(480),
  traineeId: id.optional(),
  title: z.string().trim().max(80).optional(),
  note: z.string().trim().max(500).optional(),
});

export async function createAppointment(_prev: AppointmentState, fd: FormData): Promise<AppointmentState> {
  const actor = await assertRole("STAFF");
  const scope = await coachScope(actor, fd.get("coach"), { strict: true });
  if (!scope.coach) return { error: scope.isAdmin ? "invalid" : "notLinked" };
  const parsed = appointmentSchema.safeParse({
    day: fd.get("day"),
    time: fd.get("time"),
    minutes: fd.get("minutes"),
    traineeId: fd.get("traineeId") || undefined,
    title: fd.get("title") || undefined,
    note: fd.get("note") || undefined,
  });
  if (!parsed.success) return { error: "invalid" };
  const { day, time, minutes, traineeId, title, note } = parsed.data;
  const startsAt = dayTimeToDate(day, time);
  // A real date, and not years away (a typo in the year).
  if (!startsAt || Math.abs(startsAt.getTime() - Date.now()) > 400 * DAY) return { error: "time" };
  const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
  if (!traineeId && !title) return { error: "titleNeeded" };
  if (traineeId) {
    const trainee = await db.user.findUnique({ where: { id: traineeId }, select: { ptCoach: true } });
    // Only this coach's own trainees can be booked on this coach's calendar.
    if (!trainee || trainee.ptCoach !== scope.coach) return { error: "notTrainee" };
  }
  const clash = await db.appointment.findFirst({
    where: { coach: scope.coach, status: "scheduled", startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    select: { startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
  const created = await db.appointment.create({
    data: { coach: scope.coach, userId: traineeId ?? null, startsAt, endsAt, title: title ?? null, note: note ?? null, createdById: actor.id },
    select: { id: true },
  });
  await audit(actor.id, "appointment.create", "Appointment", created.id, { coach: scope.coach, trainee: traineeId ?? null, startsAt: startsAt.toISOString(), minutes });
  revalidate(fd);
  return { ok: true, overlap: clash ? `${ammanTime(clash.startsAt)}–${ammanTime(clash.endsAt)}` : undefined };
}

/** The appointment, if this actor may change it. */
async function ownAppointment(actor: Awaited<ReturnType<typeof assertRole>>, appointmentId: unknown) {
  const parsed = id.safeParse(appointmentId);
  if (!parsed.success) return null;
  const appt = await db.appointment.findUnique({ where: { id: parsed.data }, select: { id: true, coach: true } });
  if (!appt) return null;
  const scope = await coachScope(actor, appt.coach, { strict: true });
  return scope.isAdmin || scope.mine === appt.coach ? appt : null;
}

export async function setAppointmentStatus(fd: FormData): Promise<void> {
  const actor = await assertRole("STAFF");
  const status = z.enum(STATUSES).safeParse(fd.get("status"));
  const appt = await ownAppointment(actor, fd.get("id"));
  if (!appt || !status.success) return;
  await db.appointment.update({ where: { id: appt.id }, data: { status: status.data } });
  await audit(actor.id, "appointment.status", "Appointment", appt.id, { status: status.data });
  revalidate(fd);
}

export async function deleteAppointment(fd: FormData): Promise<void> {
  const actor = await assertRole("STAFF");
  const appt = await ownAppointment(actor, fd.get("id"));
  if (!appt) return;
  await db.appointment.delete({ where: { id: appt.id } });
  await audit(actor.id, "appointment.delete", "Appointment", appt.id, { coach: appt.coach });
  revalidate(fd);
}

/* ─── Trainee notes ──────────────────────────────────────────────────────── */

export type NoteState = { ok?: boolean; error?: "invalid" | "notTrainee" };

export async function addTraineeNote(_prev: NoteState, fd: FormData): Promise<NoteState> {
  const actor = await assertRole("STAFF");
  const userId = id.safeParse(fd.get("userId"));
  const body = z.string().trim().min(1).max(2000).safeParse(fd.get("body"));
  if (!userId.success || !body.success) return { error: "invalid" };
  const trainee = await db.user.findUnique({ where: { id: userId.data }, select: { ptCoach: true } });
  if (!trainee || !canManageTrainee(await coachScope(actor, null), trainee.ptCoach)) return { error: "notTrainee" };
  const note = await db.traineeNote.create({ data: { userId: userId.data, body: body.data, authorId: actor.id }, select: { id: true } });
  // The audit log records that a note was written, not what it says.
  await audit(actor.id, "trainee.note", "TraineeNote", note.id, { trainee: userId.data, length: body.data.length });
  revalidate(fd);
  return { ok: true };
}

/** The author (while it's still their trainee) or an admin. */
export async function deleteTraineeNote(fd: FormData): Promise<void> {
  const actor = await assertRole("STAFF");
  const noteId = id.safeParse(fd.get("id"));
  if (!noteId.success) return;
  const note = await db.traineeNote.findUnique({ where: { id: noteId.data }, select: { id: true, authorId: true, user: { select: { ptCoach: true } } } });
  if (!note) return;
  const scope = await coachScope(actor, null);
  if (!scope.isAdmin && !(note.authorId === actor.id && canManageTrainee(scope, note.user.ptCoach))) return;
  await db.traineeNote.delete({ where: { id: note.id } });
  await audit(actor.id, "trainee.note_delete", "TraineeNote", note.id);
  revalidate(fd);
}
