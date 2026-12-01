import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import type { PageProps } from "@/lib/metadata";
import { requireRole } from "@/lib/auth/guards";
import { getBannerForAdmin } from "@/features/banners/queries";
import { BannerForm, type BannerFormData } from "@/features/admin/BannerForm";
import { bannerStyle, dateToLocalInput, DEFAULT_BANNER_STYLE } from "@/lib/banners";
import { Link } from "@/lib/i18n/navigation";

export const dynamic = "force-dynamic";

const EMPTY: BannerFormData = {
  placement: "home_inline",
  audience: "everyone",
  pages: [],
  style: DEFAULT_BANNER_STYLE,
  titleAr: "",
  titleEn: "",
  bodyAr: "",
  bodyEn: "",
  ctaLabelAr: "",
  ctaLabelEn: "",
  linkUrl: "",
  imageDesktopUrl: "",
  imageMobileUrl: "",
  startsAt: "",
  endsAt: "",
  active: true,
  dismissible: true,
  sortOrder: 0,
};

/** Create (/admin/banners/new) or edit an announcement, pop-up or member announcement. */
export default async function BannerEditPage({ params }: PageProps<{ id: string }>) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  // Each admin page checks the role itself; the layout check alone is not an auth boundary.
  await requireRole(locale, "ADMIN", `/${locale}/admin/banners/${id}`);
  const t = await getTranslations({ locale, namespace: "admin.banners" });

  let initial = EMPTY;
  if (id !== "new") {
    if (!/^[a-z0-9]{10,40}$/i.test(id)) notFound();
    const b = await getBannerForAdmin(id).catch(() => null);
    if (!b) notFound();
    initial = {
      id: b.id,
      placement: b.placement,
      audience: b.audience,
      pages: b.pages ?? [],
      style: bannerStyle(b.style),
      titleAr: b.titleAr,
      titleEn: b.titleEn,
      bodyAr: b.bodyAr ?? "",
      bodyEn: b.bodyEn ?? "",
      ctaLabelAr: b.ctaLabelAr ?? "",
      ctaLabelEn: b.ctaLabelEn ?? "",
      linkUrl: b.linkUrl ?? "",
      imageDesktopUrl: b.imageDesktopUrl ?? "",
      imageMobileUrl: b.imageMobileUrl ?? "",
      startsAt: b.startsAt ? dateToLocalInput(b.startsAt) : "",
      endsAt: b.endsAt ? dateToLocalInput(b.endsAt) : "",
      active: b.active,
      dismissible: b.dismissible,
      sortOrder: b.sortOrder,
    };
  }

  return (
    <div className="space-y-8">
      <Link href="/admin/banners" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="flip-rtl h-4 w-4" aria-hidden /> {t("back")}
      </Link>
      <h1 className="display text-4xl">{id === "new" ? t("newTitle") : t("editTitle")}</h1>
      <BannerForm key={initial.id ?? "new"} initial={initial} />
    </div>
  );
}
