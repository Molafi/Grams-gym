import { getTranslations } from "next-intl/server";
import { bannersFor } from "@/features/banners/queries";
import type { BannerPlacement } from "@/lib/banners";
import { Container } from "@/components/ui/primitives";
import { InlineBanner } from "./SiteBanners";

/** The live announcements for one spot on a page (nothing at all when there are none). */
export async function PlacementBanners({
  placement,
  locale,
  className = "",
  contained = true,
}: {
  placement: BannerPlacement;
  locale: string;
  className?: string;
  /** Wrap in the page container (off where the parent already is one). */
  contained?: boolean;
}) {
  const views = await bannersFor(placement, locale, { limit: 3 });
  if (views.length === 0) return null;
  const ta = await getTranslations({ locale, namespace: "a11y" });
  const list = (
    <div className={`space-y-4 ${className}`} data-testid={`banners-${placement}`}>
      {views.map((v) => (
        <InlineBanner key={v.id} view={v} closeLabel={ta("close")} />
      ))}
    </div>
  );
  return contained ? <Container>{list}</Container> : list;
}
