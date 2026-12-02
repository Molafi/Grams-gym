"use server";

import { db } from "@/lib/db";
import { assertRole } from "@/lib/auth/guards";
import { audit } from "@/lib/audit";
import { toE164 } from "@/lib/business";
import { isMembershipActive, remainingFor } from "@/features/billing/membership";
import { whatsappConfigured } from "@/lib/env";
import { sendWhatsApp, type WaMessage } from "@/lib/whatsapp";
import { fillTemplate, MIN_AUTO_GAP_SECONDS, templateParams } from "@/lib/broadcast";
import { clientIp } from "@/lib/rate-limit";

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

/* ─── Automatic sending (WhatsApp Cloud API) ─────────────────────────────── */

export type AutoSendState = {
  ok?: boolean;
  /** "stop": account/template problem — every next message would fail the same way. */
  error?: "notConfigured" | "invalid" | "notFound" | "noPhone" | "tooFast" | "failed";
  stop?: boolean;
  /** Meta's error message, for the admin. */
  detail?: string;
};

const lastSend = new Map<string, number>();

/**
 * Admin → WhatsApp, automatic mode: send one member their message through the Cloud API. The
 * page calls this once per member with the gap the admin chose; the server builds the message
 * from the member's own record (the page only says who and which message) and refuses sends
 * closer together than MIN_AUTO_GAP_SECONDS per admin.
 */
export async function autoSendOne(input: {
  memberNumber: number;
  mode: "template" | "text";
  template?: string;
  language?: string;
  params?: string;
  text?: string;
}): Promise<AutoSendState> {
  const actor = await assertRole("ADMIN");
  if (!whatsappConfigured) return { error: "notConfigured", stop: true };
  const n = Number(input.memberNumber);
  if (!Number.isSafeInteger(n) || n <= 0) return { error: "invalid" };
  let message: WaMessage | null = null;
  if (input.mode === "template") {
    const name = String(input.template ?? "").trim();
    const lang = String(input.language ?? "").trim();
    if (!/^[a-z0-9_]{1,512}$/.test(name) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(lang)) return { error: "invalid", stop: true };
    message = { kind: "template", name, language: lang, params: [] };
  } else {
    const text = String(input.text ?? "");
    if (!text.trim() || text.length > 900) return { error: "invalid", stop: true };
    message = { kind: "text", body: text };
  }

  const key = `${actor.id}:${await clientIp().catch(() => "")}`;
  const now = Date.now();
  if (now - (lastSend.get(key) ?? 0) < MIN_AUTO_GAP_SECONDS * 1000) return { error: "tooFast" };
  lastSend.set(key, now);

  // Same rules as the recipient list: a real member with a phone.
  const m = await db.user.findUnique({
    where: { memberNumber: n },
    select: { id: true, name: true, phone: true, memberNumber: true, role: true, isTestAccount: true, isGuest: true, isDemo: true, subscriptions: { orderBy: { createdAt: "desc" }, take: 5 } },
  });
  if (!m || m.role !== "MEMBER" || m.isTestAccount || m.isGuest || m.isDemo) return { error: "notFound" };
  const phone = waPhone(m.phone);
  if (!phone) return { error: "noPhone" };
  const at = new Date();
  const sub = m.subscriptions.find((s) => isMembershipActive(s, at)) ?? m.subscriptions[0] ?? null;
  const rem = sub && isMembershipActive(sub, at) ? remainingFor(sub, at) : null;
  const fields = { number: m.memberNumber, name: m.name, daysLeft: rem ? rem.days : null };
  if (message.kind === "template") message = { ...message, params: templateParams(String(input.params ?? ""), fields) };
  else message = { kind: "text", body: fillTemplate(message.body, fields) };

  const res = await sendWhatsApp(phone, message);
  await audit(actor.id, res.ok ? "whatsapp.sent" : "whatsapp.failed", "User", m.id, {
    memberNumber: m.memberNumber,
    mode: message.kind,
    ...(message.kind === "template" ? { template: message.name } : {}),
    ...(res.ok ? { id: res.id } : { code: res.code, error: res.message }),
  });
  return res.ok ? { ok: true } : { error: "failed", stop: res.stop, detail: res.message };
}

/** Whether the page can offer automatic sending (the settings are in Vercel). */
export async function autoSendAvailable(): Promise<boolean> {
  await assertRole("ADMIN");
  return whatsappConfigured;
}
