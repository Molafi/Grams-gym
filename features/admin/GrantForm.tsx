"use client";

import { useActionState, useRef, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { addMonths } from "@/lib/membership";
import { grantMembership, grantPreview, type AdminState, type GrantPreview } from "./actions";
import { IssuedCredentials } from "./IssuedCredentials";
import { ConfirmDialog } from "./ConfirmDialog";
import { MonthsField, validMonths } from "./MonthsField";

type GrantState = AdminState & { at?: number };
const KNOWN_ERRORS = ["notFound", "newMember", "emailExists", "password", "rate", "invalid", "plan"] as const;

/**
 * Admin → Memberships: give a member (or a new member) months on a plan. "Save" first shows
 * who it is for, the months and the new end date, and asks for the admin's password.
 */
export function GrantForm({ plans }: { plans: { slug: string; name: string }[] }) {
  const t = useTranslations("admin");
  const tm = useTranslations("admin.membershipActions");
  const tc = useTranslations("common");
  const f = useFormatter();
  const locale = useLocale();
  const form = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [months, setMonths] = useState(1);
  const [review, setReview] = useState<{ values: Record<string, string>; preview: GrantPreview | null; openedAt: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const today = new Date().toISOString().slice(0, 10);

  const [state, action, pending] = useActionState<GrantState, FormData>(async (prev, fd) => {
    const r = await grantMembership(prev, fd);
    if (r.ok) {
      setReview(null);
      form.current?.reset();
      setMonths(1);
    }
    return { ...r, at: Date.now() };
  }, {});

  const errorText = (e: string | undefined) =>
    !e
      ? ""
      : e === "phoneExists"
        ? t("grantErrors.phoneExists", { number: state.memberNumber ?? "" })
        : (KNOWN_ERRORS as readonly string[]).includes(e)
          ? t(`grantErrors.${e as (typeof KNOWN_ERRORS)[number]}`)
          : tc("error");

  async function openReview() {
    const el = form.current;
    if (!el || !el.reportValidity()) return;
    setLookupError("");
    const values: Record<string, string> = {};
    new FormData(el).forEach((v, k) => {
      if (typeof v === "string") values[k] = v;
    });
    let preview: GrantPreview | null = null;
    if (mode === "existing") {
      setChecking(true);
      try {
        preview = await grantPreview(values.memberNumber ?? "");
      } finally {
        setChecking(false);
      }
      if (!preview.found) {
        setLookupError(t("grantErrors.notFound"));
        return;
      }
    }
    setReview({ values, preview, openedAt: Date.now() });
  }

  const date = (d: Date) => f.dateTime(d, { dateStyle: "medium" });
  const r = review;
  const found = r?.preview && r.preview.found ? r.preview : null;
  const from = found?.extendsFrom ? new Date(found.extendsFrom) : r?.values.start ? new Date(`${r.values.start}T00:00:00Z`) : new Date();
  const newEnd = r && validMonths(months) ? addMonths(from, months) : null;
  const planName = plans.find((p) => p.slug === r?.values.plan)?.name ?? "";
  const dialogError = r && state.at && state.at > r.openedAt ? errorText(state.error) : "";

  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label={t("grantWho")} className="inline-flex rounded-full border border-hairline p-1 text-sm">
        {(["existing", "new"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-full px-4 py-1.5 ${mode === m ? "bg-white/10 text-ink" : "text-muted"}`}
          >
            {t(m === "existing" ? "grantExisting" : "grantNew")}
          </button>
        ))}
      </div>

      {/* No action here: "Save" opens the confirmation, whose own form sends these values. */}
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          void openReview();
        }}
        className="grid gap-3 md:grid-cols-3 xl:grid-cols-6"
        data-testid="grant-form"
      >
        {mode === "existing" ? (
          <label className="xl:col-span-2">
            <span className="mb-1 block text-xs text-muted">{t("memberNumber")}</span>
            <input name="memberNumber" required placeholder="00042" className="field" dir="ltr" />
          </label>
        ) : (
          <>
            <label>
              <span className="mb-1 block text-xs text-muted">{t("grantName")}</span>
              <input name="name" required minLength={2} className="field" />
            </label>
            <label>
              <span className="mb-1 block text-xs text-muted">{t("grantPhone")}</span>
              <input name="phone" type="tel" required className="field text-start" dir="ltr" />
            </label>
            <label>
              <span className="mb-1 block text-xs text-muted">{t("grantEmail")}</span>
              <input name="email" type="email" className="field" dir="ltr" />
            </label>
          </>
        )}
        <label>
          <span className="mb-1 block text-xs text-muted">{t("plan")}</span>
          <select name="plan" className="field" required>
            {plans.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-xs text-muted">{t("grantStart")}</span>
          <input name="start" type="date" defaultValue={today} className="field" dir="ltr" />
        </label>
        <div className="md:col-span-3 xl:col-span-6">
          <MonthsField value={months} onChange={setMonths} />
        </div>
        <div className="flex items-center gap-4 md:col-span-3 xl:col-span-6">
          <Button type="submit" disabled={checking || pending} data-testid="grant-review">
            {checking ? tc("loading") : t("grantSubmit")}
          </Button>
          <p aria-live="polite" className={`text-sm ${lookupError ? "text-danger" : "text-success"}`} data-testid="grant-result">
            {lookupError ||
              (state.ok && !r ? (state.endsAt ? tm("grantSaved", { name: state.name ?? "", number: state.memberNumber ?? "", date: date(new Date(state.endsAt)) }) : t("saved")) : "")}
          </p>
        </div>
      </form>

      {r ? (
        <ConfirmDialog
          title={tm("grantTitle")}
          action={action}
          hidden={{ ...r.values, months: String(months), locale }}
          confirmLabel={t("grantSubmit")}
          pending={pending}
          error={dialogError}
          onClose={() => setReview(null)}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-hairline bg-white/[.02] p-3">
            <dt className="text-muted">{tm("member")}</dt>
            <dd className="font-medium">
              {found ? (
                <>
                  {found.name ?? "—"} <span className="font-mono text-ember" dir="ltr">{found.memberNumber}</span>
                </>
              ) : (
                <>
                  {r.values.name} <span className="text-muted">· {tm("newMember")}</span>
                  <span className="block text-xs text-muted" dir="ltr">
                    {r.values.phone}
                  </span>
                </>
              )}
            </dd>
            <dt className="text-muted">{tm("plan")}</dt>
            <dd>{planName}</dd>
            <dt className="text-muted">{tm("months")}</dt>
            <dd className="tabular">{tm("monthsQuick", { months })}</dd>
            {found?.currentEndsAt ? (
              <>
                <dt className="text-muted">{tm("currentEnd")}</dt>
                <dd className="tabular">{date(new Date(found.currentEndsAt))}</dd>
              </>
            ) : null}
          </dl>
          <p className="text-xs text-muted">{found?.extendsFrom ? tm("grantExtends") : tm("grantStarts", { date: date(from) })}</p>
          <p className="rounded-xl border border-ember/40 bg-ember/[.06] px-3 py-2" data-testid="new-end">
            {newEnd ? tm("newEnd", { date: f.dateTime(newEnd, { dateStyle: "full" }) }) : tm("monthsInvalid")}
          </p>
        </ConfirmDialog>
      ) : null}

      {state.ok && !r && state.tempPassword && state.memberNumber ? (
        <IssuedCredentials name={state.name ?? ""} memberNumber={state.memberNumber} tempPassword={state.tempPassword} />
      ) : null}
    </div>
  );
}
