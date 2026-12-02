"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { CoachKey } from "@/lib/coaches";
import { isolate } from "@/lib/bidi";
import { assignTrainee, linkCoachAccount, removeTrainee, type TraineeState } from "./coach-actions";

const ERRORS = ["invalid", "notFound", "protected", "notTeam", "notLinked"] as const;

function useErrorText(state: TraineeState) {
  const t = useTranslations("admin.trainees");
  const tc = useTranslations("common");
  const tco = useTranslations("coaches");
  if (!state.error) return "";
  if (state.error === "otherCoach" && state.otherCoach) {
    return t("otherCoach", { name: isolate(state.name ?? ""), number: state.memberNumber ?? "", coach: tco(state.otherCoach) });
  }
  return (ERRORS as readonly string[]).includes(state.error) ? t(`errors.${state.error as (typeof ERRORS)[number]}`) : tc("error");
}

/** Add a member to this coach's trainees by membership number. */
export function AddTraineeForm({ coach }: { coach: CoachKey }) {
  const t = useTranslations("admin.trainees");
  const tco = useTranslations("coaches");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<TraineeState, FormData>(assignTrainee, {});
  const errorText = useErrorText(state);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" data-testid="add-trainee">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="coach" value={coach} />
      <label className="min-w-[12rem] flex-1 sm:flex-none">
        <span className="mb-1 block text-xs text-muted">{t("addLabel")}</span>
        <input name="memberNumber" required inputMode="numeric" maxLength={20} className="field text-start" dir="ltr" placeholder={t("addPlaceholder")} autoComplete="off" />
      </label>
      <Button type="submit" disabled={pending}>
        <UserPlus className="h-4 w-4" aria-hidden /> {pending ? tc("loading") : t("addSubmit")}
      </Button>
      <p aria-live="polite" className={`w-full text-sm ${state.error ? "text-danger" : "text-success"}`}>
        {state.ok
          ? state.movedFrom
            ? t("movedFrom", { name: isolate(state.name ?? ""), number: state.memberNumber ?? "", coach: tco(state.movedFrom) })
            : t("added", { name: isolate(state.name ?? ""), number: state.memberNumber ?? "" })
          : errorText}
      </p>
    </form>
  );
}

/** Admins: which website account is this coach. */
export function CoachAccountForm({ coach, current }: { coach: CoachKey; current: string }) {
  const t = useTranslations("admin.trainees");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<TraineeState, FormData>(linkCoachAccount, {});
  const errorText = useErrorText(state);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" data-testid="coach-account">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="coach" value={coach} />
      <label className="min-w-[12rem] flex-1 sm:flex-none">
        <span className="mb-1 block text-xs text-muted">{t("accountLabel")}</span>
        <input name="memberNumber" defaultValue={current} inputMode="numeric" maxLength={20} className="field text-start" dir="ltr" autoComplete="off" />
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? tc("loading") : tc("save")}
      </Button>
      <p aria-live="polite" className={`w-full text-sm ${state.error ? "text-danger" : "text-success"}`}>
        {state.ok ? (state.unlinked ? t("accountUnlinked") : t("accountSaved", { name: isolate(state.name ?? ""), number: state.memberNumber ?? "" })) : errorText}
      </p>
    </form>
  );
}

export function RemoveTraineeButton({ userId, coach }: { userId: string; coach: CoachKey }) {
  const t = useTranslations("admin.trainees");
  const locale = useLocale();
  return (
    <form
      action={removeTrainee}
      onSubmit={(e) => {
        if (!confirm(t("removeConfirm"))) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={userId} />
      <input type="hidden" name="coach" value={coach} />
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className="text-xs text-muted hover:text-danger">
        {t("remove")}
      </button>
    </form>
  );
}
