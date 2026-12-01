"use client";

import { useActionState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarPlus, StickyNote, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { CoachKey } from "@/lib/coaches";
import { addTraineeNote, createAppointment, deleteAppointment, deleteTraineeNote, setAppointmentStatus, type AppointmentState, type NoteState } from "./calendar-actions";

const DURATIONS = [30, 45, 60, 90, 120] as const;
const STATUSES = ["scheduled", "done", "cancelled", "no_show"] as const;
const ERRORS = ["invalid", "notLinked", "notTrainee", "time", "titleNeeded"] as const;

/** Book an appointment on a coach's calendar (optionally for one fixed trainee). */
export function AppointmentForm({
  coach,
  trainees,
  defaultDay,
  fixedTrainee,
}: {
  coach: CoachKey;
  trainees: { id: string; label: string }[];
  defaultDay: string;
  fixedTrainee?: { id: string; label: string };
}) {
  const t = useTranslations("admin.calendar");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<AppointmentState, FormData>(createAppointment, {});
  const errorText = state.error && (ERRORS as readonly string[]).includes(state.error) ? t(`errors.${state.error}`) : state.error ? tc("error") : "";

  return (
    // In the trainee page the form sits in a half-width card: three columns there, six in the calendar.
    <form action={action} className={`grid gap-3 ${fixedTrainee ? "sm:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-6"}`} data-testid="appointment-form">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="coach" value={coach} />
      {fixedTrainee ? (
        <input type="hidden" name="traineeId" value={fixedTrainee.id} />
      ) : (
        <label className="sm:col-span-2">
          <span className="mb-1 block text-xs text-muted">{t("trainee")}</span>
          <select name="traineeId" defaultValue="" className="field">
            <option value="">{t("noTrainee")}</option>
            {trainees.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {tr.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span className="mb-1 block text-xs text-muted">{t("date")}</span>
        <input type="date" name="day" required defaultValue={defaultDay} className="field text-start" dir="ltr" />
      </label>
      <label>
        <span className="mb-1 block text-xs text-muted">{t("time")}</span>
        <input type="time" name="time" required defaultValue="17:00" step={300} className="field text-start" dir="ltr" />
      </label>
      <label>
        <span className="mb-1 block text-xs text-muted">{t("duration")}</span>
        <select name="minutes" defaultValue="60" className="field">
          {DURATIONS.map((m) => (
            <option key={m} value={m}>
              {t("minutes", { n: m })}
            </option>
          ))}
        </select>
      </label>
      <label className={fixedTrainee ? "sm:col-span-3" : ""}>
        <span className="mb-1 block text-xs text-muted">{t("titleLabel")}</span>
        <input name="title" maxLength={80} className="field" autoComplete="off" />
      </label>
      <label className={fixedTrainee ? "sm:col-span-2" : "sm:col-span-2 lg:col-span-5"}>
        <span className="mb-1 block text-xs text-muted">{t("noteLabel")}</span>
        <input name="note" maxLength={500} className="field" autoComplete="off" />
      </label>
      <div className="flex items-end">
        <Button type="submit" disabled={pending} className="w-full">
          <CalendarPlus className="h-4 w-4" aria-hidden /> {pending ? tc("loading") : t("submit")}
        </Button>
      </div>
      <p aria-live="polite" className={`text-sm ${fixedTrainee ? "sm:col-span-3" : "sm:col-span-2 lg:col-span-6"} ${state.error ? "text-danger" : state.overlap ? "text-warning" : "text-success"}`}>
        {state.ok ? (state.overlap ? t("overlap", { time: state.overlap }) : t("saved")) : errorText}
      </p>
    </form>
  );
}

/** Status (changes on select) and delete, for one appointment. */
export function AppointmentControls({ id, status }: { id: string; status: (typeof STATUSES)[number] }) {
  const t = useTranslations("admin.calendar");
  const locale = useLocale();
  const statusForm = useRef<HTMLFormElement>(null);
  // Fits a narrow day column (7 across): the menu takes the free width, delete is an icon.
  return (
    <div className="mt-2 flex min-w-0 items-center gap-1.5">
      <form ref={statusForm} action={setAppointmentStatus} className="min-w-0 flex-1">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="locale" value={locale} />
        <select
          name="status"
          defaultValue={status}
          aria-label={t("changeStatus")}
          onChange={() => statusForm.current?.requestSubmit()}
          className="w-full min-w-0 rounded-lg border border-hairline bg-transparent px-1.5 py-1 text-xs text-muted"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`status.${s}`)}
            </option>
          ))}
        </select>
      </form>
      <form
        action={deleteAppointment}
        className="shrink-0"
        onSubmit={(e) => {
          if (!confirm(t("deleteConfirm"))) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="locale" value={locale} />
        <button type="submit" aria-label={t("delete")} title={t("delete")} className="rounded-md p-1 text-muted hover:bg-danger/10 hover:text-danger">
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </button>
      </form>
    </div>
  );
}

/** Add a private note about a trainee. */
export function NoteForm({ userId }: { userId: string }) {
  const t = useTranslations("admin.trainees.detail");
  const tc = useTranslations("common");
  const locale = useLocale();
  // React clears the form after each submission.
  const [state, action, pending] = useActionState<NoteState, FormData>(addTraineeNote, {});
  return (
    <form action={action} className="space-y-3" data-testid="note-form">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="userId" value={userId} />
      <textarea name="body" required maxLength={2000} rows={3} dir="auto" placeholder={t("notePlaceholder")} className="field w-full" />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          <StickyNote className="h-4 w-4" aria-hidden /> {pending ? tc("loading") : t("addNote")}
        </Button>
        <p aria-live="polite" className={`text-sm ${state.error ? "text-danger" : "text-success"}`}>
          {state.ok ? t("noteSaved") : state.error ? t(`noteErrors.${state.error}`) : ""}
        </p>
      </div>
    </form>
  );
}

export function DeleteNoteButton({ id }: { id: string }) {
  const t = useTranslations("admin.trainees.detail");
  const locale = useLocale();
  return (
    <form
      action={deleteTraineeNote}
      onSubmit={(e) => {
        if (!confirm(t("deleteNoteConfirm"))) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className="text-xs text-muted hover:text-danger">
        {t("deleteNote")}
      </button>
    </form>
  );
}
