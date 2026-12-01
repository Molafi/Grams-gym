"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { assertRole } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { clearMediaCache } from "@/lib/media";
import { bannerMediaKeyOf } from "@/lib/banners";
import { bannerId, bannerSchema } from "./schemas";
import { clearBannersCache } from "./queries";

/** Admin → Announcements (app/[locale]/admin/banners). Every change shows on the site at once. */

export type BannerFormState = { error?: "invalid" | "notFound"; fields?: string[] };

const localeOf = (fd: FormData) => (fd.get("locale") === "en" ? "en" : "ar");

function refresh() {
  clearBannersCache();
  revalidatePath("/", "layout");
}

export async function saveBanner(_prev: BannerFormState, fd: FormData): Promise<BannerFormState> {
  const actor = await assertRole("ADMIN");
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const parsed = bannerSchema.safeParse({
    id: str("id") || undefined,
    placement: str("placement"),
    audience: str("audience"),
    pages: fd.getAll("pages").filter((v): v is string => typeof v === "string"),
    style: {
      position: str("position"),
      size: str("size"),
      theme: str("theme"),
      bg: str("bg"),
      fg: str("fg"),
      shape: str("shape"),
      imageLayout: str("imageLayout"),
      frequency: str("frequency"),
      delaySeconds: str("delaySeconds"),
    },
    titleAr: str("titleAr"),
    titleEn: str("titleEn"),
    bodyAr: str("bodyAr"),
    bodyEn: str("bodyEn"),
    ctaLabelAr: str("ctaLabelAr"),
    ctaLabelEn: str("ctaLabelEn"),
    linkUrl: str("linkUrl"),
    imageDesktopUrl: str("imageDesktopUrl"),
    imageMobileUrl: str("imageMobileUrl"),
    startsAt: str("startsAt"),
    endsAt: str("endsAt"),
    active: fd.get("active") === "on",
    dismissible: fd.get("dismissible") === "on",
    sortOrder: str("sortOrder") || 0,
  });
  if (!parsed.success) {
    // Which fields to point at in the form (style fields by their own name).
    const fields = parsed.error.issues.map((i) => String(i.path[0] === "style" ? i.path[1] : i.path[0]));
    return { error: "invalid", fields: [...new Set(fields)] };
  }
  const { id, style, ...data } = parsed.data;
  const values = { ...data, style: style as Prisma.InputJsonValue };
  let savedId = id;
  if (id) {
    const res = await db.banner.updateMany({ where: { id }, data: values });
    if (!res.count) return { error: "notFound" };
  } else {
    savedId = (await db.banner.create({ data: values, select: { id: true } })).id;
  }
  refresh();
  await audit(actor.id, id ? "banner.update" : "banner.create", "Banner", savedId, { placement: data.placement, audience: data.audience, active: data.active });
  redirect(`/${localeOf(fd)}/admin/banners?saved=1`);
}

export async function setBannerActive(fd: FormData): Promise<void> {
  const actor = await assertRole("ADMIN");
  const id = bannerId.safeParse(fd.get("id"));
  if (!id.success) return;
  const active = fd.get("active") === "1";
  await db.banner.updateMany({ where: { id: id.data }, data: { active } });
  refresh();
  await audit(actor.id, "banner.active", "Banner", id.data, { active });
}

/** Deletes the banner and the images uploaded for it. */
export async function deleteBanner(fd: FormData): Promise<void> {
  const actor = await assertRole("ADMIN");
  const id = bannerId.safeParse(fd.get("id"));
  if (!id.success) return;
  const b = await db.banner.findUnique({ where: { id: id.data }, select: { imageDesktopUrl: true, imageMobileUrl: true } });
  if (!b) return;
  const keys = [b.imageDesktopUrl, b.imageMobileUrl].map(bannerMediaKeyOf).filter((k): k is string => k !== null);
  // Only images no other banner uses.
  const stillUsed = keys.length
    ? await db.banner.findMany({
        where: { id: { not: id.data }, OR: keys.flatMap((k) => [{ imageDesktopUrl: { contains: `/media/${k}/` } }, { imageMobileUrl: { contains: `/media/${k}/` } }]) },
        select: { imageDesktopUrl: true, imageMobileUrl: true },
      })
    : [];
  const used = new Set(stillUsed.flatMap((u) => [bannerMediaKeyOf(u.imageDesktopUrl), bannerMediaKeyOf(u.imageMobileUrl)]));
  await db.$transaction([db.banner.delete({ where: { id: id.data } }), db.mediaAsset.deleteMany({ where: { key: { in: keys.filter((k) => !used.has(k)) } } })]);
  refresh();
  clearMediaCache();
  await audit(actor.id, "banner.delete", "Banner", id.data);
}
