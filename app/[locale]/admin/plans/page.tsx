import { getTranslations, setRequestLocale } from "next-intl/server";
import { Plus } from "lucide-react";
import type { PageProps } from "@/lib/metadata";
import { db } from "@/lib/db";
import { lsVariantId } from "@/lib/env";
import { requireRole } from "@/lib/auth/guards";
import { toMajorString } from "@/lib/money";
import { PlanForm } from "@/features/admin/PlanForm";
import { SYNC_PLAN_SLUG } from "@/features/admin/legacy-sync";

export const dynamic = "force-dynamic";

/** Admin → Plans: the memberships sold on the site (Starter, Pro, Elite…), their prices and order. */
export default async function AdminPlansPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireRole(locale, "ADMIN", `/${locale}/admin/plans`);
  const t = await getTranslations({ locale, namespace: "admin" });
  const tf = await getTranslations({ locale, namespace: "admin.planFields" });
  // The plan for memberships from the gym program (features/admin/legacy-sync.ts) isn't sold here.
  const plans = await db.plan.findMany({
    where: { kind: "membership", slug: { not: SYNC_PLAN_SLUG } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { _count: { select: { subscriptions: true } } },
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="display text-4xl">{t("nav.plans")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{tf("pageBody")}</p>
      </div>

      <details className="group" data-testid="plan-add">
        <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-full border border-ember/50 px-5 py-2.5 text-sm text-ember hover:bg-ember/10 [&::-webkit-details-marker]:hidden">
          <Plus className="h-4 w-4 transition-transform group-open:rotate-45" aria-hidden /> {tf("add")}
        </summary>
        <div className="mt-4">
          <PlanForm />
        </div>
      </details>

      <div className="space-y-6">
        {plans.map((p) => (
          <PlanForm
            key={p.id}
            plan={{
              id: p.id,
              slug: p.slug,
              nameAr: p.nameAr,
              nameEn: p.nameEn,
              taglineAr: p.taglineAr,
              taglineEn: p.taglineEn,
              featuresAr: p.featuresAr.join("\n"),
              featuresEn: p.featuresEn.join("\n"),
              priceMonthly: toMajorString(p.priceMonthly, p.currency),
              priceQuarterly: toMajorString(p.priceQuarterly, p.currency),
              priceYearly: toMajorString(p.priceYearly, p.currency),
              sortOrder: String(p.sortOrder),
              recommended: p.recommended,
              active: p.active,
              isPlaceholder: p.isPlaceholder,
              memberships: p._count.subscriptions,
              variants: (["monthly", "quarterly", "yearly"] as const).map((i) => ({ interval: i, set: Boolean(lsVariantId(p.slug, i)) })),
            }}
          />
        ))}
      </div>
    </div>
  );
}
