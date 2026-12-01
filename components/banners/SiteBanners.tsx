"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "@/lib/i18n/navigation";
import { bannerColors, pageKeyFor, popupDue, showsOnPage, type BannerView } from "@/lib/banners";
import { BannerCard } from "./BannerCard";
import { rememberDismissed } from "./dismiss";

/** The strip above the header, on every page. Its height is --topbar-h (set by the layout). */
export function TopBar({ view, closeLabel }: { view: BannerView; closeLabel: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  const c = bannerColors(view.style);
  const close = () => {
    rememberDismissed(view.id);
    document.body.style.setProperty("--topbar-h", "0px");
    setOpen(false);
  };
  return (
    <div
      role="region"
      aria-label={view.title}
      data-testid="top-bar"
      className="fixed inset-x-0 z-[55] flex h-[var(--topbar-h)] items-center gap-2 px-4 text-sm"
      style={{ top: "var(--ribbon-h, 0px)", background: c.bg, color: c.fg }}
    >
      <div className="mx-auto flex min-w-0 max-w-[1320px] flex-1 items-center justify-center gap-3">
        <p className="min-w-0 truncate" dir="auto">
          <span className="font-semibold">{view.title}</span>
          {view.body ? <span className="hidden opacity-80 md:inline"> · {view.body}</span> : null}
        </p>
        {view.cta && view.href ? (
          <a href={view.href} rel="nofollow" className="shrink-0 rounded-full px-3 py-1 text-xs font-medium" style={{ background: c.btnBg, color: c.btnFg }}>
            {view.cta}
          </a>
        ) : null}
      </div>
      {view.dismissible ? (
        <button type="button" onClick={close} aria-label={closeLabel} className="shrink-0 rounded-full p-1 opacity-80 transition-opacity hover:opacity-100">
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** An announcement on a page (home, packages, shop, account) that the visitor can close. */
export function InlineBanner({ view, closeLabel }: { view: BannerView; closeLabel: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <BannerCard
      view={view}
      closeLabel={closeLabel}
      onClose={
        view.dismissible
          ? () => {
              rememberDismissed(view.id);
              setOpen(false);
            }
          : undefined
      }
    />
  );
}

const SEEN = (id: string) => `gg-popup:${id}`;
const width = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-3xl" } as const;
/** Corner pop-ups sit above the WhatsApp button (bottom-5 end-5, 56 px). */
const place = {
  center: "inset-0 items-center justify-center p-4",
  bottom_end: "bottom-24 end-4 start-4 justify-end sm:start-auto",
  bottom_start: "bottom-24 start-4 end-4 justify-start sm:end-auto",
  top: "inset-x-0 top-[calc(var(--ribbon-h,0px)+var(--topbar-h,0px))] justify-center",
  bottom: "inset-x-0 bottom-0 justify-center",
} as const;

function seenAt(id: string): number | null {
  try {
    const v = Number(localStorage.getItem(SEEN(id)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
function seenThisVisit(id: string): boolean {
  try {
    return sessionStorage.getItem(SEEN(id)) === "1";
  } catch {
    return false;
  }
}
function markSeen(id: string) {
  try {
    localStorage.setItem(SEEN(id), String(Date.now()));
    sessionStorage.setItem(SEEN(id), "1");
  } catch {
    /* private mode: it may show again, that's all */
  }
}

/**
 * Opens one pop-up per page view: the first (in the admin's order) that's set for this page and
 * due (once / daily / each visit), after its delay. Never in the admin area, sign-in or checkout.
 */
export function PopupHost({ popups, closeLabel }: { popups: BannerView[]; closeLabel: string }) {
  const pathname = usePathname();
  const [shown, setShown] = useState<BannerView | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  /** The path a pop-up already opened on: at most one per page view, even after it's closed. */
  const openedOn = useRef<string | null>(null);
  const page = pageKeyFor(pathname);

  useEffect(() => {
    if (shown || openedOn.current === pathname) return;
    const now = Date.now();
    const next = popups.find((p) => showsOnPage(p.pages, page) && popupDue(p.style.frequency, seenAt(p.id), seenThisVisit(p.id), now));
    if (!next) return;
    const timer = setTimeout(() => {
      markSeen(next.id); // shown = seen: it won't follow the visitor from page to page
      openedOn.current = pathname;
      setShown(next);
    }, next.style.delaySeconds * 1000);
    return () => clearTimeout(timer);
  }, [page, pathname, popups, shown]);

  const visible = shown && showsOnPage(shown.pages, page) ? shown : null;

  useEffect(() => {
    if (!visible) return;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShown(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const s = visible?.style;
  const bar = s?.position === "top" || s?.position === "bottom";
  return (
    <AnimatePresence>
      {visible && s ? (
        <motion.div
          key={visible.id}
          className={`fixed z-[70] flex ${place[s.position]} ${s.position === "center" ? "bg-black/60 backdrop-blur-sm" : "pointer-events-none"}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={s.position === "center" ? (e) => e.target === e.currentTarget && setShown(null) : undefined}
          data-testid="popup"
          data-position={s.position}
        >
          <motion.div
            role="dialog"
            aria-modal={s.position === "center" ? true : undefined}
            aria-labelledby={`popup-title-${visible.id}`}
            className={`pointer-events-auto relative w-full ${bar ? "" : width[s.size]} shadow-[0_30px_80px_-20px_rgba(0,0,0,.8)]`}
            initial={{ opacity: 0, y: s.position === "top" ? -16 : 16, scale: s.position === "center" ? 0.97 : 1 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: s.position === "top" ? -16 : 16 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <BannerCard
              view={bar ? { ...visible, style: { ...s, shape: "square" } } : visible}
              titleId={`popup-title-${visible.id}`}
              closeLabel={closeLabel}
              onClose={() => setShown(null)}
              onCta={() => setShown(null)}
            />
            {/* For focus on open (BannerCard's own close button can't take a ref). */}
            <button ref={closeBtn} type="button" onClick={() => setShown(null)} className="sr-only">
              {closeLabel}
            </button>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
