import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clearLimit, hit, isLimited } from "@/lib/rate-limit";
import { verifyPassword } from "./password";
import type { SessionUser } from "./guards";

/** Wrong passwords allowed per admin within 15 minutes; then confirmations wait. */
const TRIES = 5;
const WINDOW_MS = 15 * 60_000;

export type ConfirmResult = "ok" | "password" | "rate";

/**
 * The admin types their own password again before a membership change (grant, add months,
 * cancel), so a signed-in screen left open can't be used to hand out or take away months.
 * Checked here in the action, so it holds whatever the page sends. Failed tries are written
 * to the audit log.
 */
export async function confirmPassword(actor: SessionUser, password: FormDataEntryValue | null, action: string): Promise<ConfirmResult> {
  const key = `admin-confirm:${actor.id}`;
  if (isLimited(key, TRIES)) return "rate";
  const pw = typeof password === "string" ? password.slice(0, 200) : "";
  const user = await db.user.findUnique({ where: { id: actor.id }, select: { passwordHash: true } });
  if (pw !== "" && (await verifyPassword(pw, user?.passwordHash))) {
    clearLimit(key);
    return "ok";
  }
  hit(key, TRIES, WINDOW_MS);
  await audit(actor.id, "admin.confirm_failed", "User", actor.id, { action });
  return "password";
}
