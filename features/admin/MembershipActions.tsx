"use client";

import { useActionState, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { buttonClass } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toaster";
import { addMonths } from "@/lib/membership";
import { cancelManualMembership, extendMembership, type MembershipActionState } from "./actions";
import { ConfirmDialog } from "./ConfirmDialog";
import { MonthsField, validMonths } from "./MonthsField";

/** One front-desk membership row in Admin → Memberships. Dates are ISO strings. */
export type MembershipRow = {
  id: string;
  member: string;
  number: string;
  plan: string;
  active: boolean;
  /** Last day including bonus days, if any. */
  currentEnd: string | null;
  /** Where added months start (lib/membership.ts extensionBase). */
  extendsFrom: string;
};

type Errors = NonNullable<MembershipActionState["error"]>;

function Summary({ row }: { row: MembershipRow }) {
  const t = useTranslations("admin.membershipActions");
  const f = useFormatter();
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-hairline bg-white/[.02] p-3">
      <dt className="text-muted">{t("member")}</dt>
      <dd className="font-medium">
        {row.member} <span className="font-mono text-ember" dir="ltr">{row.number}</span>
      </dd>
      <dt className="text-muted">{t("plan")}</dt>
      <dd>{row.plan}</dd>
      <dt className="text-muted">{t("currentEnd")}</dt>
      <dd className="tabular">{row.currentEnd ? f.dateTime(new Date(row.currentEnd), { dateStyle: "medium" }) : "—"}</dd>
    </dl>
  );
}

function AddMonthsDialog({ row, onClose }: { row: MembershipRow; onClose: () => void }) {
  const t = useTranslations("admin.membershipActions");
  const f = useFormatter();
  const locale = useLocale();
  const [months, setMonths] = useState(1);
  const [state, action, pending] = useActionState<MembershipActionState, FormData>(async (prev, fd) => {
    const r = await extendMembership(prev, fd);
    if (r.ok) {
      toast(t("added", { months: Number(fd.get("months")), date: r.endsAt ? f.dateTime(new Date(r.endsAt), { dateStyle: "medium" }) : "" }));
      onClose();
    }
    return r;
  }, {});
  const newEnd = validMonths(months) ? addMonths(new Date(row.extendsFrom), months) : null;
  return (
    <ConfirmDialog
      title={t("addTitle")}
      action={action}
      hidden={{ id: row.id, locale }}
      confirmLabel={validMonths(months) ? t("confirmAdd", { months }) : t("addMonths")}
      pending={pending}
      error={state.error ? t(`errors.${state.error as Errors}`) : undefined}
      onClose={onClose}
    >
      <Summary row={row} />
      <MonthsField value={months} onChange={setMonths} />
      <p className="rounded-xl border border-ember/40 bg-ember/[.06] px-3 py-2" data-testid="new-end">
        {newEnd ? t("newEnd", { date: f.dateTime(newEnd, { dateStyle: "full" }) }) : t("monthsInvalid")}
      </p>
    </ConfirmDialog>
  );
}

function CancelDialog({ row, onClose }: { row: MembershipRow; onClose: () => void }) {
  const t = useTranslations("admin.membershipActions");
  const locale = useLocale();
  const [state, action, pending] = useActionState<MembershipActionState, FormData>(async (prev, fd) => {
    const r = await cancelManualMembership(prev, fd);
    if (r.ok) {
      toast(t("cancelled", { member: row.member }));
      onClose();
    }
    return r;
  }, {});
  return (
    <ConfirmDialog
      title={t("cancelTitle")}
      action={action}
      hidden={{ id: row.id, locale }}
      confirmLabel={t("confirmCancel")}
      pending={pending}
      error={state.error ? t(`errors.${state.error as Errors}`) : undefined}
      danger
      onClose={onClose}
    >
      <Summary row={row} />
      <p className="rounded-xl border border-danger/40 bg-danger/[.08] px-3 py-2 text-danger">{t("cancelWarning")}</p>
    </ConfirmDialog>
  );
}

/** "Add months" and "Cancel", each behind a confirmation with the admin's password. */
export function MembershipActions({ row }: { row: MembershipRow }) {
  const t = useTranslations("admin.membershipActions");
  const [open, setOpen] = useState<"add" | "cancel" | null>(null);
  return (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" onClick={() => setOpen("add")} className={buttonClass("primary", "xs")} data-testid="add-months">
        {t("addMonths")}
      </button>
      {row.active ? (
        <button
          type="button"
          onClick={() => setOpen("cancel")}
          className="rounded-full border border-danger/40 px-3 py-1 text-xs text-danger hover:bg-danger/10"
          data-testid="cancel-membership"
        >
          {t("cancel")}
        </button>
      ) : null}
      {open === "add" ? <AddMonthsDialog row={row} onClose={() => setOpen(null)} /> : null}
      {open === "cancel" ? <CancelDialog row={row} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
