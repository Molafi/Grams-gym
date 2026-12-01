"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/primitives";
import { deletePlan, savePlan, type AdminState } from "./actions";

export type PlanFormData = {
  /** Missing for a new plan. */
  id?: string;
  slug?: string;
  nameAr: string;
  nameEn: string;
  taglineAr: string;
  taglineEn: string;
  featuresAr: string;
  featuresEn: string;
  priceMonthly: string;
  priceQuarterly: string;
  priceYearly: string;
  sortOrder: string;
  recommended: boolean;
  active: boolean;
  isPlaceholder: boolean;
  /** Memberships on this plan (any status): a plan in use can be hidden, not deleted. */
  memberships: number;
  variants: { interval: string; set: boolean }[];
};

const ERRORS = ["invalid", "price", "inUse"] as const;

const EMPTY_PLAN: PlanFormData = {
  nameAr: "",
  nameEn: "",
  taglineAr: "",
  taglineEn: "",
  featuresAr: "",
  featuresEn: "",
  priceMonthly: "",
  priceQuarterly: "",
  priceYearly: "",
  sortOrder: "",
  recommended: false,
  active: true,
  isPlaceholder: false,
  memberships: 0,
  variants: [],
};

function DeletePlan({ id, name }: { id: string; name: string }) {
  const t = useTranslations("admin.planFields");
  const locale = useLocale();
  const [state, action, pending] = useActionState<AdminState, FormData>(deletePlan, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(t("deleteConfirm", { name }))) e.preventDefault();
      }}
      className="flex items-center gap-3"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" disabled={pending} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-danger" data-testid="plan-delete">
        <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("delete")}
      </button>
      {state.error ? <span className="text-xs text-danger">{t(`errors.${state.error === "inUse" ? "inUse" : "invalid"}`)}</span> : null}
    </form>
  );
}

/** One plan's editor; without `plan`, the form for adding a new one. */
export function PlanForm({ plan = EMPTY_PLAN }: { plan?: PlanFormData }) {
  const t = useTranslations("admin");
  const tf = useTranslations("admin.planFields");
  const tp = useTranslations("admin.productFields");
  const tc = useTranslations("common");
  const tpk = useTranslations("packages");
  const locale = useLocale();
  const isNew = !plan.id;
  const [state, action, pending] = useActionState<AdminState, FormData>(savePlan, {});
  const errorText = state.error ? ((ERRORS as readonly string[]).includes(state.error) ? tf(`errors.${state.error as (typeof ERRORS)[number]}`) : tc("error")) : "";

  return (
    <div className="card space-y-4 p-6" data-testid={isNew ? "plan-new" : `plan-${plan.slug}`}>
      <form action={action} className="space-y-4">
        {plan.id ? <input type="hidden" name="id" value={plan.id} /> : null}
        <input type="hidden" name="locale" value={locale} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          {isNew ? (
            <p className="display text-lg">{tf("newTitle")}</p>
          ) : (
            <p className="font-mono text-sm text-muted" dir="ltr">
              {plan.slug}
            </p>
          )}
          <div className="flex items-center gap-2">
            {!isNew ? <span className="text-xs text-muted">{tf("usedBy", { count: plan.memberships })}</span> : null}
            {!plan.active && !isNew ? <Badge>{tf("hidden")}</Badge> : null}
            {plan.isPlaceholder ? <Badge tone="warning">{tc("placeholder")}</Badge> : null}
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label>
            <span className="mb-1 block text-xs text-muted">{tp("nameAr")}</span>
            <input name="nameAr" defaultValue={plan.nameAr} required maxLength={60} className="field" dir="rtl" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">{tp("nameEn")}</span>
            <input name="nameEn" defaultValue={plan.nameEn} required maxLength={60} className="field" dir="ltr" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">{tf("taglineAr")}</span>
            <input name="taglineAr" defaultValue={plan.taglineAr} maxLength={160} className="field" dir="rtl" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">{tf("taglineEn")}</span>
            <input name="taglineEn" defaultValue={plan.taglineEn} maxLength={160} className="field" dir="ltr" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">{tf("features")} — AR</span>
            <textarea name="featuresAr" defaultValue={plan.featuresAr} rows={4} className="field" dir="rtl" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">{tf("features")} — EN</span>
            <textarea name="featuresEn" defaultValue={plan.featuresEn} rows={4} className="field" dir="ltr" />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
          {(["priceMonthly", "priceQuarterly", "priceYearly"] as const).map((k) => (
            <label key={k}>
              <span className="mb-1 block text-xs text-muted">{tf(k)}</span>
              <input name={k} defaultValue={plan[k]} required inputMode="decimal" placeholder="35.000" className="field tabular" dir="ltr" />
            </label>
          ))}
          <label>
            <span className="mb-1 block text-xs text-muted">{tf("sortOrder")}</span>
            <input name="sortOrder" type="number" min={0} max={1000} defaultValue={plan.sortOrder} placeholder={isNew ? tf("sortOrderAuto") : undefined} className="field tabular" dir="ltr" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="recommended" defaultChecked={plan.recommended} className="accent-[#ff7d09]" /> {tpk("recommended")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="active" defaultChecked={plan.active} className="accent-[#ff7d09]" /> {tf("showOnSite")}
          </label>
          {plan.variants.length ? (
            <span className="text-xs text-muted">
              {tf("variantStatus")}:{" "}
              {plan.variants.map((v) => (
                <Badge key={v.interval} tone={v.set ? "success" : "danger"} className="ms-1">
                  {v.interval} {v.set ? tf("variantSet") : tf("variantMissing")}
                </Badge>
              ))}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={pending} data-testid="plan-save">
            {isNew ? <Plus className="h-4 w-4" aria-hidden /> : null}
            {pending ? tc("loading") : isNew ? tf("create") : tc("save")}
          </Button>
          <p aria-live="polite" className={`text-sm ${state.error ? "text-danger" : "text-success"}`}>
            {state.ok ? (isNew ? tf("created") : t("saved")) : errorText}
          </p>
        </div>
      </form>
      {plan.id && plan.memberships === 0 ? (
        <div className="border-t border-hairline pt-4">
          <DeletePlan id={plan.id} name={locale === "en" ? plan.nameEn : plan.nameAr} />
        </div>
      ) : null}
    </div>
  );
}
