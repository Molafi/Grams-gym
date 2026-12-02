import { formatMemberNumber } from "@/lib/member-number";

/** What a broadcast message can say about one member. Pure, shared by the page and the server. */
export type BroadcastFields = { number: number; name: string | null; daysLeft: number | null };

export const BROADCAST_PLACEHOLDERS = ["{firstName}", "{name}", "{number}", "{daysLeft}", "{site}"] as const;
export const SITE_ADDRESS = "www.gramsgym.com";

/** Fill {number} {name} {firstName} {daysLeft} {site} for one member. */
export function fillTemplate(tpl: string, r: BroadcastFields): string {
  const name = r.name?.trim() || "";
  const firstName = name.split(/\s+/)[0] ?? "";
  return tpl
    .replaceAll("{number}", formatMemberNumber(r.number))
    .replaceAll("{name}", name)
    .replaceAll("{firstName}", firstName)
    .replaceAll("{daysLeft}", r.daysLeft != null ? String(r.daysLeft) : "")
    .replaceAll("{site}", SITE_ADDRESS);
}

/**
 * Template variables ({{1}}, {{2}}…) as the admin lists them: "{firstName}, {number}".
 * Each becomes one value, in order. Empty values get "-" (WhatsApp rejects empty ones).
 */
export function templateParams(list: string, r: BroadcastFields): string[] {
  return list
    .split(/[,،\n]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 10)
    .map((p) => fillTemplate(p, r).trim() || "-");
}

/** Gap between automatic sends, in seconds: at least this, whatever the page asks for. */
export const MIN_AUTO_GAP_SECONDS = 10;
