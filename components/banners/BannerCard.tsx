import Image from "next/image";
import { X } from "lucide-react";
import { bannerColors, type BannerView } from "@/lib/banners";

/**
 * One announcement or ad, in its theme, shape and image layout. Shared by the site (inline
 * banners, pop-ups) and the admin preview, so what the admin sees is what visitors get.
 * No hooks: works in server and client components.
 */

const radius = { rounded: "rounded-2xl", square: "rounded-none", pill: "rounded-[2rem]" } as const;

function BannerImage({ view, className }: { view: BannerView; className: string }) {
  if (!view.imageDesktopUrl) return null;
  const sizes = "(min-width: 1024px) 50vw, 100vw";
  return view.imageMobileUrl ? (
    <>
      <Image src={view.imageMobileUrl} alt="" width={900} height={900} sizes={sizes} className={`${className} sm:hidden`} />
      <Image src={view.imageDesktopUrl} alt="" width={1600} height={900} sizes={sizes} className={`${className} hidden sm:block`} />
    </>
  ) : (
    <Image src={view.imageDesktopUrl} alt="" width={1600} height={900} sizes={sizes} className={className} />
  );
}

export function BannerCard({
  view,
  closeLabel,
  onClose,
  onCta,
  preview = false,
  className = "",
  titleId,
}: {
  view: BannerView;
  closeLabel: string;
  onClose?: () => void;
  onCta?: () => void;
  /** Admin preview: links don't navigate (and don't count as clicks). */
  preview?: boolean;
  className?: string;
  titleId?: string;
}) {
  const s = view.style;
  const c = bannerColors(s);
  const href = preview ? undefined : (view.href ?? undefined);
  const poster = s.imageLayout === "poster" && view.imageDesktopUrl;
  const side = s.imageLayout === "side" && view.imageDesktopUrl;

  return (
    <div className={`relative overflow-hidden ${radius[s.shape]} ${className}`} style={{ background: c.bg, color: c.fg }} data-banner={view.id}>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="absolute end-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur transition-colors hover:bg-black/40"
          data-testid="banner-close"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
      {poster ? (
        // Image only: the whole picture is the link; the title is its text for screen readers.
        href ? (
          <a href={href} onClick={onCta} rel="nofollow" className="block">
            <span id={titleId} className="sr-only">
              {view.title}
            </span>
            <BannerImage view={view} className="h-auto w-full" />
          </a>
        ) : (
          <div>
            <span id={titleId} className="sr-only">
              {view.title}
            </span>
            <BannerImage view={view} className="h-auto w-full" />
          </div>
        )
      ) : (
        <div className={side ? "sm:flex sm:items-stretch" : ""}>
          {view.imageDesktopUrl ? (
            <div className={side ? "sm:w-2/5 sm:shrink-0" : ""}>
              <BannerImage view={view} className={side ? "h-auto w-full sm:h-full sm:object-cover" : "h-auto max-h-80 w-full object-cover"} />
            </div>
          ) : null}
          <div className="min-w-0 flex-1 p-6 sm:p-7">
            <p id={titleId} className="display text-xl leading-tight sm:text-2xl" dir="auto">
              {view.title}
            </p>
            {view.body ? (
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed opacity-80" dir="auto">
                {view.body}
              </p>
            ) : null}
            {view.cta && view.href ? (
              <a
                href={href}
                onClick={onCta}
                rel="nofollow"
                className="mt-5 inline-flex items-center rounded-full px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90"
                style={{ background: c.btnBg, color: c.btnFg }}
              >
                {view.cta}
              </a>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
