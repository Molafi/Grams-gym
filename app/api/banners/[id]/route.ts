import { db } from "@/lib/db";
import { bannerTarget, isBannerLink } from "@/lib/banners";

export const dynamic = "force-dynamic";

/**
 * A click on a banner's button: count it, then go to the banner's link (checked again here,
 * so only a site path or an https:// address is ever followed). Unknown banner → home.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const locale = url.searchParams.get("l") === "en" ? "en" : "ar";
  let to = `/${locale}`;
  if (/^[a-z0-9]{10,40}$/i.test(id)) {
    const b = await db.banner.update({ where: { id }, data: { clicks: { increment: 1 } }, select: { linkUrl: true } }).catch(() => null);
    if (b?.linkUrl && isBannerLink(b.linkUrl)) to = bannerTarget(b.linkUrl, locale);
  }
  return new Response(null, { status: 302, headers: { Location: new URL(to, url).toString(), "Cache-Control": "no-store" } });
}
