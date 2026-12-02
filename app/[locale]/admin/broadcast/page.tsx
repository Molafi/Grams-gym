import { getTranslations, setRequestLocale } from "next-intl/server";
import type { PageProps } from "@/lib/metadata";
import { requireRole } from "@/lib/auth/guards";
import { BroadcastTool } from "@/features/admin/BroadcastTool";
import { whatsappConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function BroadcastPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each admin page checks the role itself; the layout check alone is not an auth boundary.
  await requireRole(locale, "ADMIN", `/${locale}/admin/broadcast`);
  const t = await getTranslations({ locale, namespace: "admin.broadcast" });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="display text-4xl">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{t("body")}</p>
      </div>
      <BroadcastTool auto={whatsappConfigured} />
    </div>
  );
}
