import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { fallbackIfTableMissing, optionalRead } from "@/lib/db-status";
import { memo } from "@/lib/memo";
import { getSessionUser } from "@/lib/auth/guards";
import { getCurrentSubscription, isMembershipActive } from "@/features/billing/membership";
import { audienceMatches, bannersForPlacement, DISMISS_COOKIE, parseDismissed, toBannerView, type BannerPlacement, type BannerView } from "@/lib/banners";

/** What the public site needs (no click counts). */
const publicSelect = {
  id: true,
  placement: true,
  titleAr: true,
  titleEn: true,
  bodyAr: true,
  bodyEn: true,
  ctaLabelAr: true,
  ctaLabelEn: true,
  linkUrl: true,
  imageDesktopUrl: true,
  imageMobileUrl: true,
  startsAt: true,
  endsAt: true,
  active: true,
  dismissible: true,
  sortOrder: true,
  createdAt: true,
  audience: true,
  pages: true,
  style: true,
} satisfies Prisma.BannerSelect;
export type PublicBanner = Prisma.BannerGetPayload<{ select: typeof publicSelect }>;

/**
 * Active banners that haven't ended, cached for 15 seconds. Start and end times are checked again
 * on every request (bannersForPlacement), so a schedule takes effect on time even while cached.
 * Until the schema change in prisma/changes/ is applied (new columns), this reads as "none".
 *
 * Kept on globalThis: Next.js loads this file more than once per server (pages, and actions
 * called from client forms, are separate copies), and an admin save must clear the copy pages
 * read. Other server instances pick a change up within 15 seconds.
 */
const makeActive = () =>
  memo(15_000, () =>
    db.banner
      .findMany({ where: { active: true, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, select: publicSelect, take: 200 })
      .catch(fallbackIfTableMissing("banners", [] as PublicBanner[])),
  );
const shared = globalThis as typeof globalThis & { __ggActiveBanners?: ReturnType<typeof makeActive> };
const active = (shared.__ggActiveBanners ??= makeActive());

/** Call after any admin change to banners so the site shows it at once. */
export const clearBannersCache = () => active.clear();

const activeBanners = cache(async (): Promise<PublicBanner[]> => (await optionalRead("banners", () => active.get("all"))) ?? []);

/** Live banners for one placement, in display order. Empty if the database is unavailable. */
export async function getBanners(placement: BannerPlacement, opts: { limit?: number; dismissed?: string[] } = {}): Promise<PublicBanner[]> {
  return bannersForPlacement(await activeBanners(), placement, new Date(), opts);
}

/** Signed in with an active membership (once per request; only asked when a banner needs it). */
const viewerIsMember = cache(async (): Promise<boolean> => {
  const user = await getSessionUser().catch(() => null);
  if (!user) return false;
  const sub = await optionalRead("banner audience", () => getCurrentSubscription(user.id));
  return sub ? isMembershipActive(sub) : false;
});

/**
 * What this visitor sees for a placement, in their language: live, for their audience, and not
 * closed by them (pop-ups come back on their own schedule instead, see PopupHost).
 */
export async function bannersFor(placement: BannerPlacement, locale: string, opts: { limit?: number } = {}): Promise<BannerView[]> {
  const dismissed = placement === "popup" ? [] : parseDismissed((await cookies()).get(DISMISS_COOKIE)?.value);
  const live = await getBanners(placement, { dismissed });
  const member = live.some((b) => b.audience !== "everyone") ? await viewerIsMember() : false;
  const out = live.filter((b) => audienceMatches(b.audience, member)).map((b) => toBannerView(b, locale));
  return opts.limit === undefined ? out : out.slice(0, opts.limit);
}

/** Admin list: grouped by placement, in display order. */
export function listBannersForAdmin() {
  return db.banner.findMany({ orderBy: [{ placement: "asc" }, { sortOrder: "asc" }, { createdAt: "desc" }], take: 500 });
}

export function getBannerForAdmin(id: string) {
  return db.banner.findUnique({ where: { id } });
}
