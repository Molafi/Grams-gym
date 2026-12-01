import { addDismissed, DISMISS_COOKIE } from "@/lib/banners";

/**
 * Remember (for 30 days) that this visitor closed a banner. A cookie, not localStorage, so the
 * server leaves it out of the page next time instead of showing it and hiding it after load.
 */
export function rememberDismissed(id: string) {
  const current = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${DISMISS_COOKIE}=`))
    ?.slice(DISMISS_COOKIE.length + 1);
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${DISMISS_COOKIE}=${addDismissed(current ? decodeURIComponent(current) : "", id)}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax${secure}`;
}
