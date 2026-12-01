import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Megaphone, Plus } from "lucide-react";
import { firstParam, type PageProps } from "@/lib/metadata";
import { requireRole } from "@/lib/auth/guards";
import { fallbackIfTableMissing } from "@/lib/db-status";
import { listBannersForAdmin } from "@/features/banners/queries";
import { setBannerActive } from "@/features/banners/actions";
import { BannerDeleteButton } from "@/features/admin/BannerDeleteButton";
import { Badge, Card } from "@/components/ui/primitives";
import { buttonClass } from "@/components/ui/Button";
import { Link } from "@/lib/i18n/navigation";

export const dynamic = "force-dynamic";

const tone = { live: "success", scheduled: "warning", ended: "neutral", off: "neutral" } as const;

/** Admin → Announcements: every banner, pop-up and member announcement, with on/off and edit. */
export default async function BannersPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each admin page checks the role itself; the layout check alone is not an auth boundary.
  await requireRole(locale, "ADMIN", `/${locale}/admin/banners`);
  const t = await getTranslations({ locale, namespace: "admin.banners" });
  const f = await getFormatter({ locale });
  const saved = firstParam((await searchParams).saved) === "1";
  const db0 = { needsUpdate: false };
  const banners = await listBannersForAdmin().catch((e: unknown) => {
    db0.needsUpdate = true;
    return fallbackIfTableMissing("banners", [] as never[])(e);
  });
  const now = new Date();
  const status = (b: (typeof banners)[number]) => (!b.active ? "off" : b.endsAt && b.endsAt <= now ? "ended" : b.startsAt && b.startsAt > now ? "scheduled" : "live");
  const when = (d: Date) => f.dateTime(d, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-4xl">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">{t("body")}</p>
        </div>
        <Link href="/admin/banners/new" className={buttonClass("primary", "md")} data-testid="banner-new">
          <Plus className="h-4 w-4" aria-hidden /> {t("new")}
        </Link>
      </div>

      {saved ? (
        <p role="status" className="rounded-xl border border-success/40 bg-success/[.08] px-4 py-3 text-sm">
          {t("saved")}
        </p>
      ) : null}
      {db0.needsUpdate ? (
        <p role="alert" className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
          {t("needsUpdate")}
        </p>
      ) : null}

      {banners.length === 0 ? (
        <Card className="flex items-center gap-3 p-8 text-sm text-muted">
          <Megaphone className="h-5 w-5 text-ember" aria-hidden /> {t("empty")}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-hairline" data-testid="banner-list">
            {banners.map((b) => {
              const st = status(b);
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5" data-testid="banner-row">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium" dir="auto">
                      {locale === "en" ? b.titleEn : b.titleAr}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {t(`placements.${b.placement}`)} · {t(`audiences.${b.audience}`)}
                      {b.startsAt ? ` · ${t("from", { date: when(b.startsAt) })}` : ""}
                      {b.endsAt ? ` · ${t("until", { date: when(b.endsAt) })}` : ""}
                    </p>
                  </div>
                  <Badge tone={tone[st]}>{t(`status.${st}`)}</Badge>
                  <span className="tabular text-xs text-muted">{t("clicks", { count: b.clicks })}</span>
                  <div className="flex items-center gap-4">
                    <form action={setBannerActive}>
                      <input type="hidden" name="id" value={b.id} />
                      <input type="hidden" name="active" value={b.active ? "0" : "1"} />
                      <button type="submit" className="text-xs text-muted hover:text-ember" data-testid="banner-toggle">
                        {b.active ? t("turnOff") : t("turnOn")}
                      </button>
                    </form>
                    <Link href={`/admin/banners/${b.id}`} className="text-xs text-ember underline underline-offset-4">
                      {t("edit")}
                    </Link>
                    <BannerDeleteButton id={b.id} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
