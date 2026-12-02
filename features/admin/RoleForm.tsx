"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Role } from "@prisma/client";
import { toast } from "@/components/ui/Toaster";
import { changeRole, type RoleState } from "./actions";
import { ConfirmDialog } from "./ConfirmDialog";

type Errors = NonNullable<RoleState["error"]>;

/** Role picker in Admin → Members. Saving asks for the admin's password (lib/auth/confirm.ts). */
export function RoleForm({ userId, name, role }: { userId: string; name: string; role: Role }) {
  const t = useTranslations("admin");
  const tr = useTranslations("admin.roleChange");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [picked, setPicked] = useState<Role>(role);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<RoleState, FormData>(async (prev, fd) => {
    const r = await changeRole(prev, fd);
    if (r.ok) {
      toast(tr("done", { name, role: picked }));
      setOpen(false);
    }
    return r;
  }, {});
  return (
    <div className="flex items-center gap-2">
      <select
        name="role"
        value={picked}
        onChange={(e) => setPicked(e.target.value as Role)}
        className="field !w-auto !py-1.5 text-xs"
        aria-label={t("changeRole")}
      >
        <option value="MEMBER">MEMBER</option>
        <option value="STAFF">STAFF</option>
        <option value="ADMIN">ADMIN</option>
      </select>
      <button type="button" disabled={picked === role} onClick={() => setOpen(true)} className="text-xs text-muted hover:text-ember disabled:opacity-40" data-testid="role-save">
        {tc("save")}
      </button>
      {open ? (
        <ConfirmDialog
          title={tr("title")}
          action={action}
          hidden={{ id: userId, role: picked, locale }}
          confirmLabel={tr("confirm")}
          pending={pending}
          error={state.error ? tr(`errors.${state.error as Errors}`) : undefined}
          danger={picked === "ADMIN"}
          onClose={() => setOpen(false)}
        >
          <p>{tr("body", { name, from: role, to: picked })}</p>
          {picked === "ADMIN" ? <p className="rounded-xl border border-danger/40 bg-danger/[.08] px-3 py-2 text-danger">{tr("adminWarning")}</p> : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
