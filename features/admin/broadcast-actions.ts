"use server";

import { db } from "@/lib/db";
import { assertRole } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { toE164 } from "@/lib/business";
import { isMembershipActive, remainingFor } from "@/features/billing/membership";

/**
 * Builds the recipient list for the WhatsApp broadcast (app/[locale]/admin/broadcast). The admin
 * sends from their own WhatsApp, one chat at a time with a cooldown (features/admin/BroadcastTool),
 * so this only reads members and returns the fields the message can use. It never sends anything
 * itself and never returns a password: passwords are hashed and can't be read back.
 */

export type BroadcastAudience = "noPassword" | "all" | "active" | "expiring" | "expired";

export type BroadcastRecipient = {
  /** Membership number (integer; the UI shows it as five digits). */
  number: number;
  name: string | null;
  /** Full international form with no "+", e.g. 9627xxxxxxxx, ready for wa.me. */
  phone: string;
  /** Whole days left on the current membership, when there is an active one. */
  daysLeft: number | null;
  active: boolean;
};

export type BroadcastResult = {
  audience: BroadcastAudience;
  recipients: BroadcastRecipient[];
  /** Members in this audience with no usable phone number (can't be messaged). */
  noPhone: number;
};

/** A Jordanian mobile needs enough digits to dial; skip blanks and landlines-with-too-few-digits. */
function waPhone(raw: string | null): string | null {
  if (!raw) return null;
  const e164 = toE164(raw).replace(/^\+/, "");
  return /^\d{9,15}$/.test(e164) ? e164 : null;
}

export async function broadcastRecipients(audienceRaw: string): Promise<BroadcastResult> {
  const actor = await assertRole("ADMIN");
  const audience = (["noPassword", "all", "active", "expiring", "expired"] as const).find((a) => a === audienceRaw);
  if (!audience) throw new Error("unknown audience");

  const now = new Date();
  // Real members only: never the demo, test or guest logins, and not staff/admin (coaches).
  const members = await db.user.findMany({
    where: { role: "MEMBER", isTestAccount: false, isGuest: false, isDemo: false, phone: { not: null } },
    select: {
      name: true,
      phone: true,
      memberNumber: true,
      passwordHash: true,
      importedAt: true,
      subscriptions: { orderBy: { createdAt: "desc" }, take: 5 },
    },
    take: 20_000,
  });

  let noPhone = 0;
  const recipients: BroadcastRecipient[] = [];
  for (const m of members) {
    const phone = waPhone(m.phone);
    // "noPassword": imported members who haven't chosen a password yet — their number is still
    // their first password, so the login message is exactly right for them.
    if (audience === "noPassword" && !(m.importedAt !== null && m.passwordHash === null)) continue;

    const sub = m.subscriptions.find((s) => isMembershipActive(s, now)) ?? m.subscriptions[0] ?? null;
    const active = sub ? isMembershipActive(sub, now) : false;
    const rem = sub ? remainingFor(sub, now) : null;
    const endingSoon = active && rem !== null && rem.kind !== "renews" && rem.days <= 7;
    // Expired: had a membership, not active now, and not a future-dated one.
    const expired = !active && sub !== null && rem !== null && rem.kind !== "starts";

    if (audience === "active" && !active) continue;
    if (audience === "expiring" && !endingSoon) continue;
    if (audience === "expired" && !expired) continue;

    if (!phone) {
      noPhone++;
      continue;
    }
    recipients.push({ number: m.memberNumber, name: m.name, phone, daysLeft: active && rem ? rem.days : null, active });
  }

  // Newest members and those ending soonest tend to matter most; keep a stable, useful order.
  recipients.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.active && b.active) return (a.daysLeft ?? 0) - (b.daysLeft ?? 0);
    return b.number - a.number;
  });

  await audit(actor.id, "broadcast.build", "User", null, { audience, recipients: recipients.length, noPhone });
  return { audience, recipients, noPhone };
}
