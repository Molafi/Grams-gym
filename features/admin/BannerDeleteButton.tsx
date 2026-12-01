"use client";

import { useLocale, useTranslations } from "next-intl";
import { deleteBanner } from "@/features/banners/actions";

export function BannerDeleteButton({ id }: { id: string }) {
  const t = useTranslations("admin.banners");
  const locale = useLocale();
  return (
    <form
      action={deleteBanner}
      onSubmit={(e) => {
        if (!confirm(t("deleteConfirm"))) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className="text-xs text-muted hover:text-danger">
        {t("delete")}
      </button>
    </form>
  );
}
