"use client";

import { useTranslations } from "next-intl";
import { MAX_ADD_MONTHS } from "@/lib/membership";

const QUICK = [1, 3, 6, 12] as const;

/** How many months: quick picks plus any number from 1 to MAX_ADD_MONTHS. */
export function MonthsField({ value, onChange, name = "months" }: { value: number; onChange: (months: number) => void; name?: string }) {
  const t = useTranslations("admin.membershipActions");
  return (
    <div>
      <span className="mb-2 block text-xs text-muted">{t("months")}</span>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          name={name}
          min={1}
          max={MAX_ADD_MONTHS}
          step={1}
          required
          value={value > 0 ? value : ""}
          onChange={(e) => onChange(Math.floor(Number(e.target.value)) || 0)}
          className="field !w-24 text-start tabular"
          dir="ltr"
          aria-label={t("months")}
          data-testid="months-input"
        />
        {QUICK.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onChange(m)}
            aria-pressed={value === m}
            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${value === m ? "border-ember text-ink" : "border-hairline text-muted hover:text-ink"}`}
          >
            {t("monthsQuick", { months: m })}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted">{t("monthsHint", { max: MAX_ADD_MONTHS })}</p>
    </div>
  );
}

export const validMonths = (m: number) => Number.isInteger(m) && m >= 1 && m <= MAX_ADD_MONTHS;
