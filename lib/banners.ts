/**
 * Banner rules — pure functions (no DB) so they are unit-testable.
 *
 * A banner is live while it's active and `now` is inside [startsAt, endsAt): the start is
 * inclusive, the end exclusive, and a missing date means no limit on that side.
 */
export const BANNER_PLACEMENTS = ["top_bar", "home_hero", "home_inline", "packages", "shop", "popup", "account"] as const;
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number];

/** Who sees a banner. "members" = signed in with an active membership; "non_members" = everyone else. */
export const BANNER_AUDIENCES = ["everyone", "members", "non_members"] as const;
export type BannerAudience = (typeof BANNER_AUDIENCES)[number];

export function audienceMatches(audience: BannerAudience, isMember: boolean): boolean {
  return audience === "everyone" || (audience === "members") === isMember;
}

/** Pages a pop-up can be limited to (an empty list = all of them). */
export const BANNER_PAGES = ["home", "packages", "shop", "facilities", "services", "about", "contact", "account"] as const;
export type BannerPage = (typeof BANNER_PAGES)[number];

/**
 * The page key for a path without the locale ("/", "/shop/whey", "/account/coach"). Null where
 * pop-ups never open: sign-in, cart, checkout, legal pages and the admin area.
 */
export function pageKeyFor(path: string): BannerPage | null {
  const first = (path.split(/[?#]/)[0] ?? "").split("/").filter(Boolean)[0] ?? "";
  if (first === "") return "home";
  return BANNER_PAGES.find((p) => p !== "home" && p === first) ?? null;
}

export function showsOnPage(pages: readonly string[], page: BannerPage | null): boolean {
  return page !== null && (pages.length === 0 || pages.includes(page));
}

/* ─── Look and pop-up behaviour (Banner.style) ─────────────────────────────── */

export const POPUP_POSITIONS = ["center", "bottom_end", "bottom_start", "top", "bottom"] as const;
export const BANNER_SIZES = ["sm", "md", "lg"] as const;
export const BANNER_THEMES = ["ember", "dark", "light", "custom"] as const;
export const BANNER_SHAPES = ["rounded", "square", "pill"] as const;
/** Where the image goes: above the text, beside it, or the image alone (a poster). */
export const BANNER_IMAGE_LAYOUTS = ["top", "side", "poster"] as const;
/** How often a pop-up opens again after it was closed: never, after a day, or on the next visit. */
export const POPUP_FREQUENCIES = ["once", "daily", "session"] as const;

export type BannerStyle = {
  position: (typeof POPUP_POSITIONS)[number];
  size: (typeof BANNER_SIZES)[number];
  theme: (typeof BANNER_THEMES)[number];
  /** Custom theme colours, "#RRGGBB". */
  bg: string;
  fg: string;
  shape: (typeof BANNER_SHAPES)[number];
  imageLayout: (typeof BANNER_IMAGE_LAYOUTS)[number];
  frequency: (typeof POPUP_FREQUENCIES)[number];
  /** Seconds after the page opens before a pop-up shows (0–60). */
  delaySeconds: number;
};

export const DEFAULT_BANNER_STYLE: BannerStyle = {
  position: "center",
  size: "md",
  theme: "dark",
  bg: "#14171D",
  fg: "#F4F1EA",
  shape: "rounded",
  imageLayout: "top",
  frequency: "daily",
  delaySeconds: 3,
};

export const isHexColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** A stored style → a complete one: missing or invalid fields fall back to the defaults. Never throws. */
export function bannerStyle(raw: unknown): BannerStyle {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_BANNER_STYLE;
  const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : fallback);
  const delay = Number(r.delaySeconds);
  return {
    position: pick(POPUP_POSITIONS, r.position, d.position),
    size: pick(BANNER_SIZES, r.size, d.size),
    theme: pick(BANNER_THEMES, r.theme, d.theme),
    bg: isHexColor(r.bg) ? r.bg : d.bg,
    fg: isHexColor(r.fg) ? r.fg : d.fg,
    shape: pick(BANNER_SHAPES, r.shape, d.shape),
    imageLayout: pick(BANNER_IMAGE_LAYOUTS, r.imageLayout, d.imageLayout),
    frequency: pick(POPUP_FREQUENCIES, r.frequency, d.frequency),
    delaySeconds: Number.isInteger(delay) && delay >= 0 && delay <= 60 ? delay : d.delaySeconds,
  };
}

/** Colours for a theme: background, text, and the button. */
export function bannerColors(s: Pick<BannerStyle, "theme" | "bg" | "fg">): { bg: string; fg: string; btnBg: string; btnFg: string } {
  switch (s.theme) {
    case "ember":
      return { bg: "#FF7D09", fg: "#130800", btnBg: "#130800", btnFg: "#FF7D09" };
    case "light":
      return { bg: "#FFFFFF", fg: "#111318", btnBg: "#FF7D09", btnFg: "#130800" };
    case "custom":
      return { bg: s.bg, fg: s.fg, btnBg: s.fg, btnFg: s.bg };
    default:
      return { bg: "#14171D", fg: "#F4F1EA", btnBg: "#FF7D09", btnFg: "#130800" };
  }
}

/** WCAG contrast ratio of two "#RRGGBB" colours, 1 (none) to 21. Below 4.5 small text is hard to read. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Whether a pop-up may open. `seenAt` = when the visitor last closed or clicked it (ms since
 * 1970), null if never; `seenThisVisit` = already closed in this browser session.
 */
export function popupDue(frequency: BannerStyle["frequency"], seenAt: number | null, seenThisVisit: boolean, now: number): boolean {
  if (frequency === "once") return seenAt === null;
  if (frequency === "daily") return seenAt === null || now - seenAt >= 86_400_000;
  return !seenThisVisit;
}

/** Uploaded banner images are MediaAsset rows with this key prefix, served from /media/<key>/…. */
export const BANNER_MEDIA_PREFIX = "banner-";
export const isBannerMediaKey = (key: string) => /^banner-[a-f0-9]{24}$/.test(key);
/** The MediaAsset key in an uploaded banner image's URL, if it is one. */
export function bannerMediaKeyOf(url: string | null): string | null {
  const key = url?.match(/^\/media\/([^/]+)\//)?.[1];
  return key && isBannerMediaKey(key) ? key : null;
}

/* ─── Closed banners (a cookie, so the server doesn't show them again) ──────── */

export const DISMISS_COOKIE = "gg_hide";
const idRe = /^[a-z0-9]{10,40}$/i;

export function parseDismissed(raw: string | undefined | null): string[] {
  return (raw ?? "").split(".").filter((id) => idRe.test(id)).slice(-30);
}

export function addDismissed(raw: string | undefined | null, id: string): string {
  return [...parseDismissed(raw).filter((x) => x !== id), id].slice(-30).join(".");
}

/* ─── What the site's components get (one language, no admin fields) ───────── */

export type BannerView = {
  id: string;
  placement: BannerPlacement;
  title: string;
  body: string | null;
  cta: string | null;
  /** Through /api/banners/[id] (counts the click), or null without a link. */
  href: string | null;
  imageDesktopUrl: string | null;
  imageMobileUrl: string | null;
  dismissible: boolean;
  pages: string[];
  style: BannerStyle;
};

type BannerContent = {
  id: string;
  placement: BannerPlacement;
  titleAr: string;
  titleEn: string;
  bodyAr: string | null;
  bodyEn: string | null;
  ctaLabelAr: string | null;
  ctaLabelEn: string | null;
  linkUrl: string | null;
  imageDesktopUrl: string | null;
  imageMobileUrl: string | null;
  dismissible: boolean;
  pages?: string[] | null;
  style?: unknown;
};

export function toBannerView(b: BannerContent, locale: string): BannerView {
  const en = locale === "en";
  return {
    id: b.id,
    placement: b.placement,
    title: en ? b.titleEn : b.titleAr,
    body: (en ? b.bodyEn : b.bodyAr) ?? null,
    cta: (en ? b.ctaLabelEn : b.ctaLabelAr) ?? null,
    href: b.linkUrl ? `/api/banners/${b.id}?l=${en ? "en" : "ar"}` : null,
    imageDesktopUrl: b.imageDesktopUrl,
    imageMobileUrl: b.imageMobileUrl,
    dismissible: b.dismissible,
    pages: b.pages ?? [],
    style: bannerStyle(b.style),
  };
}

/** Where a click on a banner goes: a site path gets the visitor's language; https links as they are. */
export function bannerTarget(linkUrl: string, locale: string): string {
  if (!isSitePath(linkUrl)) return linkUrl;
  if (/^\/(ar|en)(\/|$|\?|#)/.test(linkUrl)) return linkUrl;
  return linkUrl === "/" ? `/${locale}` : `/${locale}${linkUrl}`;
}

export type BannerLike = {
  id: string;
  placement: BannerPlacement;
  active: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  dismissible: boolean;
  sortOrder: number;
  createdAt: Date;
};

export function isBannerLive(b: Pick<BannerLike, "active" | "startsAt" | "endsAt">, now: Date): boolean {
  if (!b.active) return false;
  if (b.startsAt && now < b.startsAt) return false;
  if (b.endsAt && now >= b.endsAt) return false;
  return true;
}

/**
 * Live banners for one placement in display order: the admin's order (sortOrder), then newest
 * first. `dismissed` (ids the visitor closed) only hides banners that can be dismissed.
 */
export function bannersForPlacement<T extends BannerLike>(
  banners: readonly T[],
  placement: BannerPlacement,
  now: Date,
  opts: { dismissed?: Iterable<string>; limit?: number } = {},
): T[] {
  const dismissed = new Set(opts.dismissed ?? []);
  const live = banners
    .filter((b) => b.placement === placement && isBannerLive(b, now) && !(b.dismissible && dismissed.has(b.id)))
    .sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return opts.limit === undefined ? live : live.slice(0, Math.max(0, opts.limit));
}

/**
 * A path on this site ("/packages"). Rejects "//host" and "/\host" (both open another site) and
 * any whitespace or control character (browsers drop tabs/newlines, turning "/\t/host" into "//host").
 */
export function isSitePath(v: string): boolean {
  return v.startsWith("/") && !v.startsWith("//") && !/[\s\p{Cc}\\]/u.test(v);
}

/** Where a banner may link: a path on this site or an https:// address. */
export function isBannerLink(v: string): boolean {
  if (isSitePath(v)) return true;
  if (/[\s\p{Cc}]/u.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * Banner images must come from this site (the CSP only allows img-src 'self'): an upload served
 * under /media/… or a file in public/images/….
 */
export function isBannerImagePath(v: string): boolean {
  return isSitePath(v) && /^\/(media|images)\//.test(v);
}

/** The gym's time zone. Banner start/end times are entered and shown in Amman time. */
export const SITE_TIME_ZONE = "Asia/Amman";

/** How far `timeZone` is ahead of UTC at the instant `at`, in ms (Amman: 3 hours). */
function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return wall - (at.getTime() - at.getUTCMilliseconds());
}

/**
 * `<input type="datetime-local">` value ("2026-12-01T09:00") read as wall-clock time in
 * `timeZone` → the instant it means. Null when it isn't a real date and time.
 * (The server runs on UTC, so `new Date(value)` would be 3 hours off for Amman.)
 */
export function localInputToDate(value: string, timeZone: string = SITE_TIME_ZONE): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0)) as [number, number, number, number, number, number];
  if (h > 23 || mi > 59 || s > 59) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null; // e.g. 2026-02-30
  // The offset at the guessed instant, then again at the result (they differ only around a DST change).
  const first = wall - zoneOffsetMs(new Date(wall), timeZone);
  return new Date(wall - zoneOffsetMs(new Date(first), timeZone));
}

/** The reverse, for filling the admin form: an instant → "YYYY-MM-DDTHH:mm" in `timeZone`. */
export function dateToLocalInput(at: Date, timeZone: string = SITE_TIME_ZONE): string {
  return new Date(at.getTime() + zoneOffsetMs(at, timeZone)).toISOString().slice(0, 16);
}
