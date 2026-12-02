"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { resetMemberPassword, type AdminState } from "./actions";
import { ConfirmDialog } from "./ConfirmDialog";
import { IssuedCredentials } from "./IssuedCredentials";

const DIALOG_ERRORS = ["password", "rate", "notFound"] as const;
type DialogError = (typeof DIALOG_ERRORS)[number];

/** "Reset password" in Admin → Members. Asks for the admin's own password first. */
export function ResetPasswordButton({ userId }: { userId: string }) {
  const t = useTranslations("admin");
  const tr = useTranslations("admin.resetDialog");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<AdminState, FormData>(async (prev, fd) => {
    const r = await resetMemberPassword(prev, fd);
    if (r.ok) setOpen(false);
    return r;
  }, {});
  const dialogError = state.error && (DIALOG_ERRORS as readonly string[]).includes(state.error) ? tr(`errors.${state.error as DialogError}`) : state.error ? tc("error") : undefined;
  return (
    <div>
      <button type="button" disabled={pending} onClick={() => setOpen(true)} className="text-xs text-muted hover:text-ember" data-testid="reset-password">
        {t("resetPassword")}
      </button>
      {open ? (
        <ConfirmDialog
          title={tr("title")}
          action={action}
          hidden={{ id: userId, locale }}
          confirmLabel={tr("confirm")}
          pending={pending}
          error={dialogError}
          danger
          onClose={() => setOpen(false)}
        >
          <p>{t("resetPasswordConfirm")}</p>
        </ConfirmDialog>
      ) : null}
      {state.ok && state.tempPassword && state.memberNumber ? (
        <div className="mt-3 min-w-[280px]">
          <IssuedCredentials name={state.name ?? ""} memberNumber={state.memberNumber} tempPassword={state.tempPassword} />
        </div>
      ) : null}
    </div>
  );
}
