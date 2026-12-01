import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { assertRole, AuthError } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { mediaUrl } from "@/lib/media";
import { BANNER_MEDIA_PREFIX } from "@/lib/banners";
import { sniffImage } from "@/lib/image-type";

export const dynamic = "force-dynamic";

/** Vercel rejects request bodies over 4.5 MB, so stay under that. */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Admin: upload an image for an announcement or pop-up (multipart, field "file"). Stored like the
 * site's other uploads (MediaAsset) under its own key and served from /media/…; answers its URL.
 */
export async function POST(req: Request) {
  // Same-origin only (server actions get this check built in; route handlers don't).
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      /* malformed → rejected below */
    }
    if (originHost !== host) return Response.json({ error: "origin" }, { status: 403 });
  }
  let actor;
  try {
    actor = await assertRole("ADMIN");
  } catch (e) {
    if (e instanceof AuthError) return Response.json({ error: e.code === "READ_ONLY" ? "readOnly" : "forbidden" }, { status: 403 });
    throw e;
  }
  const file = (await req.formData()).get("file");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "file" }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "size" }, { status: 413 });
  const data = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(data);
  if (!mime) return Response.json({ error: "type" }, { status: 415 });
  const key = `${BANNER_MEDIA_PREFIX}${randomBytes(12).toString("hex")}`;
  const row = await db.mediaAsset.create({ data: { key, mime, data, updatedBy: actor.id }, select: { key: true, updatedAt: true } });
  await audit(actor.id, "banner.image", "MediaAsset", key, { bytes: data.byteLength, mime });
  return Response.json({ url: mediaUrl(row.key, row.updatedAt) });
}
