import "server-only";
import { env } from "@/lib/env";

/**
 * Sending through the WhatsApp Business Platform (Cloud API). Only template messages reach
 * people who haven't messaged the gym in the last 24 hours, so automatic broadcasts use an
 * approved template (docs/WHATSAPP.md); plain text only reaches recent chats.
 */

const DEFAULT_API = "https://graph.facebook.com/v23.0";

export type WaMessage =
  | { kind: "template"; name: string; language: string; params: string[] }
  | { kind: "text"; body: string };

export type WaResult =
  | { ok: true; id: string | null }
  /**
   * `stop`: a problem with the account or template (wrong token, unknown template, daily limit
   * reached, sending too fast): sending to the next members would fail the same way.
   */
  | { ok: false; code: number | null; message: string; stop: boolean };

/** Error codes that affect every send, not just this member (Meta's Cloud API error codes). */
const STOP_CODES = new Set([0, 3, 10, 190, 200, 368, 4, 80007, 130429, 130472, 131031, 131042, 131048, 132000, 132001, 132005, 132007, 132012, 132015, 132016, 133010]);

export function waBody(to: string, m: WaMessage) {
  return m.kind === "text"
    ? { messaging_product: "whatsapp", to, type: "text", text: { body: m.body, preview_url: false } }
    : {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: m.name,
          language: { code: m.language },
          ...(m.params.length ? { components: [{ type: "body", parameters: m.params.map((text) => ({ type: "text", text })) }] } : {}),
        },
      };
}

/** Sends one message. `to`: international digits without "+", e.g. 962790000000. Never throws. */
export async function sendWhatsApp(to: string, m: WaMessage): Promise<WaResult> {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) return { ok: false, code: null, message: "not configured", stop: true };
  const base = (env.WHATSAPP_API_URL ?? DEFAULT_API).replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(waBody(to, m)),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { code?: number; message?: string; error_data?: { details?: string } } };
    if (res.ok && !json.error) return { ok: true, id: json.messages?.[0]?.id ?? null };
    const code = typeof json.error?.code === "number" ? json.error.code : null;
    const message = (json.error?.error_data?.details || json.error?.message || `HTTP ${res.status}`).slice(0, 300);
    return { ok: false, code, message, stop: res.status === 401 || res.status === 403 || (code !== null && STOP_CODES.has(code)) };
  } catch (e) {
    return { ok: false, code: null, message: e instanceof Error ? e.message.slice(0, 200) : "network error", stop: true };
  }
}
