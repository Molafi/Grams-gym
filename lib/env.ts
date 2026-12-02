import "server-only";
import { z } from "zod";

/** "true"/"false" strings → boolean with a default. */
const flag = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : v === "true" || v === "1"));

const opt = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),

  ENABLE_TEST_ACCOUNT: flag(false),
  ALLOW_TEST_ACCOUNT_IN_PROD: flag(false),
  TEST_MEMBER_EMAIL: opt,
  TEST_MEMBER_PASSWORD: opt,
  TEST_ADMIN_EMAIL: opt,
  TEST_ADMIN_PASSWORD: opt,
  /** View-only guest admin (99002). Always on in local test mode; in production only with this flag. */
  ENABLE_GUEST_ADMIN: flag(false),
  GUEST_ADMIN_PASSWORD: opt,

  LEMONSQUEEZY_API_KEY: opt,
  LEMONSQUEEZY_STORE_ID: opt,
  LEMONSQUEEZY_WEBHOOK_SECRET: opt,
  // Fails closed: defaults to live mode in production so a forgotten variable can't let
  // anyone buy a membership with a test card.
  LEMONSQUEEZY_TEST_MODE: flag(process.env.NODE_ENV !== "production"),
  LS_VARIANT_SUPPLEMENT_ORDER: opt,
  /** Currency of the Lemon Squeezy store (custom prices are sent in its minor units). */
  LS_STORE_CURRENCY: opt
    .transform((v) => (v ?? "USD").toUpperCase())
    .refine((v) => /^[A-Z]{3}$/.test(v), "must be a 3-letter currency code"),
  /** Store-currency units per 1 JOD, e.g. 1.41 for USD. Required for LS supplement orders when the store isn't JOD. */
  LS_JOD_EXCHANGE_RATE: opt
    .transform((v) => (v === undefined ? undefined : Number(v)))
    .refine((v) => v === undefined || (Number.isFinite(v) && v > 0), "must be a positive number"),

  SUPPLEMENT_PAYMENT_MODE: z.enum(["manual", "lemonsqueezy"]).default("manual"),
  MEMBERSHIP_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(3),
  DELIVERY_FEE_MINOR: z.coerce.number().int().min(0).default(2000),

  /** Lets a script send member lists to POST /api/admin/import ("Authorization: Bearer <token>"). */
  IMPORT_API_TOKEN: opt.refine((v) => v === undefined || v.length >= 24, "must be at least 24 characters"),

  RESEND_API_KEY: opt,
  EMAIL_FROM: opt,

  /** Shared secret for the legacy desktop-DB sync endpoint (/api/sync/legacy). */
  SYNC_SECRET: opt,

  /**
   * WhatsApp Business Platform (Cloud API), for sending from Admin → WhatsApp automatically
   * (docs/WHATSAPP.md). Optional: without them the page opens chats one by one instead.
   */
  WHATSAPP_TOKEN: opt,
  WHATSAPP_PHONE_NUMBER_ID: opt.refine((v) => v === undefined || /^\d{5,30}$/.test(v), "must be the numeric phone number ID"),
  /** Graph API base, e.g. https://graph.facebook.com/v23.0 (tests point it at a stand-in). */
  WHATSAPP_API_URL: opt.refine((v) => v === undefined || /^https?:\/\/[^\s]+$/.test(v), "must be a URL"),

  /** Free days for the inviter when an invited member's first membership starts. 0 = off. */
  REFERRAL_BONUS_DAYS: z.coerce.number().int().min(0).max(90).default(7),
  /** One-time free days for having both an email and a phone number on file. 0 = off. */
  CONTACT_BONUS_DAYS: z.coerce.number().int().min(0).max(30).default(1),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (parsed.success) return parsed.data;
  if (process.env.SKIP_ENV_VALIDATION) {
    // Build images without secrets. Runtime will still fail on first DB/auth access.
    return schema.parse({
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL || "postgresql://invalid",
      AUTH_SECRET: process.env.AUTH_SECRET || "skip-env-validation-placeholder",
    });
  }
  const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`\n❌ Invalid environment variables:\n${issues}\nSee .env.example\n`);
}

export const env = load();

/** Single switch for the build-phase test accounts. */
export const testAccountsEnabled =
  env.ENABLE_TEST_ACCOUNT && (env.NODE_ENV !== "production" || env.ALLOW_TEST_ACCOUNT_IN_PROD);

/**
 * The one-click *admin* test login is never offered in production, even with
 * ALLOW_TEST_ACCOUNT_IN_PROD: anyone who can reach /signin would become ADMIN.
 */
export const testAdminEnabled = testAccountsEnabled && env.NODE_ENV !== "production";

/**
 * Whether memberships/orders created in test mode (payment simulator, LS test checkouts)
 * still count. Once the site is live (test accounts off, LS live mode) they grant nothing.
 */
/** Guest admin password. Local test mode falls back to "guest-preview"; production needs it set. */
export const guestAdminPassword = env.GUEST_ADMIN_PASSWORD ?? (testAdminEnabled ? "guest-preview" : undefined);

/** The view-only guest admin can sign in (it can never change anything, see assertRole). */
export const guestAdminEnabled = Boolean(guestAdminPassword) && (testAdminEnabled || env.ENABLE_GUEST_ADMIN);

export const testDataAllowed = testAccountsEnabled || env.LEMONSQUEEZY_TEST_MODE;


/** The legacy desktop-DB sync endpoint only accepts requests when a secret is set. */
export const syncConfigured = Boolean(env.SYNC_SECRET && env.SYNC_SECRET.length >= 16);

/** Admin → WhatsApp can send automatically through the WhatsApp Cloud API. */
export const whatsappConfigured = Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

export const lemonSqueezyConfigured = Boolean(
  env.LEMONSQUEEZY_API_KEY && env.LEMONSQUEEZY_STORE_ID && env.LEMONSQUEEZY_WEBHOOK_SECRET,
);

/**
 * Payment simulator: lets testers complete a membership "checkout" without a
 * Lemon Squeezy account. Only when LS is NOT configured AND test accounts are on.
 */
export const paymentSimulatorEnabled = !lemonSqueezyConfigured && testAccountsEnabled;

/** Plan codes use hyphens ("elite-plus"); setting names use underscores (LS_VARIANT_ELITE_PLUS_MONTHLY). */
const variantKey = (slug: string, interval: string) => `LS_VARIANT_${slug.toUpperCase().replace(/-/g, "_")}_${interval.toUpperCase()}`;
const VARIANT_KEY = /^LS_VARIANT_([A-Z0-9]+(?:_[A-Z0-9]+)*)_(MONTHLY|QUARTERLY|YEARLY)$/;

export function lsVariantId(slug: string, interval: string): string | undefined {
  const v = process.env[variantKey(slug, interval)];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

/**
 * Reverse lookup: variant ID → (plan slug, interval). Used by the webhook. Reads every
 * LS_VARIANT_<PLAN>_<INTERVAL> setting, so plans added in /admin/plans work too.
 */
export function planForVariant(variantId: string | number): { slug: string; interval: string } | undefined {
  const id = String(variantId).trim();
  if (!id) return undefined;
  for (const [key, value] of Object.entries(process.env)) {
    const m = VARIANT_KEY.exec(key);
    if (m && value?.trim() === id) return { slug: m[1]!.toLowerCase().replace(/_/g, "-"), interval: m[2]!.toLowerCase() };
  }
  return undefined;
}
