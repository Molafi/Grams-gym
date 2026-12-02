"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma, type OrderStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { assertRole, AuthError } from "@/lib/auth/guards";
import { confirmPassword } from "@/lib/auth/confirm";
import { signInFailKey } from "@/lib/auth/auth";
import { clearLimit, clearLimitPrefix } from "@/lib/rate-limit";
import { intervalFor, latinDigits } from "@/lib/legacy-import";
import { audit } from "@/lib/audit";
import { addMonths, effectiveEndsAt, extensionBase, MAX_ADD_MONTHS } from "@/lib/membership";
import { isMembershipActive, remainingFor } from "@/features/billing/membership";
import { onMembershipChanged } from "@/lib/rewards";
import { toMinor } from "@/lib/money";
import { processStoredEvent } from "@/lib/payments/lemonsqueezy-events";
import { closeOrder, isClosed } from "@/lib/orders";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";
import { formatMemberNumber, parseMemberNumber } from "@/lib/member-number";
import { phoneDigits } from "@/lib/phone";
import { ensureSiteNumberSequence } from "@/lib/site-numbers";
import { SYNC_PLAN_SLUG } from "@/features/admin/legacy-sync";

export type AdminState = {
  ok?: boolean;
  error?: string;
  /** Shown once to staff after creating a member or resetting a password. */
  memberNumber?: string;
  tempPassword?: string;
  name?: string | null;
  /** createStaffAccount: an existing member was given the role (no new account). */
  promoted?: boolean;
  /** createStaffAccount: the phone belongs to this member — ask the admin to confirm first. */
  confirm?: { memberNumber: string; name: string | null; phone: string; role: "STAFF" | "ADMIN" };
  /** grantMembership: the membership's new end date (ISO). */
  endsAt?: string;
};

/** Add months / cancel on one membership (Admin → Memberships). */
export type MembershipActionState = { ok?: boolean; error?: "invalid" | "notFound" | "password" | "rate"; endsAt?: string };

const locale = (fd: FormData) => (fd.get("locale") === "en" ? "en" : "ar");
const revalidateAdmin = (fd: FormData) => revalidatePath(`/${locale(fd)}/admin`, "layout");

/* ─── Memberships ────────────────────────────────────────────────────────── */

const grantSchema = z.object({
  /** Existing member: their membership number. Otherwise a new member is created. */
  memberNumber: z.string().trim().max(20).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().regex(/^[+0-9 ()-]{7,20}$/).optional(),
  plan: z.string().min(1),
  /** Any number of months (the billing period shown is derived from it, like the import does). */
  months: z.coerce.number().int().min(1).max(MAX_ADD_MONTHS),
  start: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .transform((v) => (v ? new Date(`${v}T00:00:00`) : undefined))
    .refine((d) => d === undefined || !Number.isNaN(d.getTime()), "invalid date"),
});

/** The member's front-desk membership that a grant extends: active now, or starting later. */
async function extendableManual(userId: string, now: Date) {
  return (await db.subscription.findMany({ where: { userId, provider: "manual" }, orderBy: { endsAt: "desc" } })).find(
    (s) => isMembershipActive(s, now) || remainingFor(s, now).kind === "starts",
  );
}

export type GrantPreview =
  | { found: true; name: string | null; memberNumber: string; currentEndsAt: string | null; extendsFrom: string | null }
  | { found: false };

/**
 * Before the admin confirms a grant: who the number belongs to and, if they already have a
 * front-desk membership, the date the new months are added to. Reads only.
 */
export async function grantPreview(memberNumber: string): Promise<GrantPreview> {
  try {
    await assertRole("ADMIN");
  } catch (e) {
    if (e instanceof AuthError) return { found: false };
    throw e;
  }
  const n = parseMemberNumber(String(memberNumber ?? ""));
  const user = n ? await db.user.findUnique({ where: { memberNumber: n }, select: { id: true, name: true, memberNumber: true } }) : null;
  if (!user) return { found: false };
  const now = new Date();
  const existing = await extendableManual(user.id, now);
  const end = existing ? effectiveEndsAt(existing) : null;
  return {
    found: true,
    name: user.name,
    memberNumber: formatMemberNumber(user.memberNumber),
    currentEndsAt: end ? end.toISOString() : null,
    extendsFrom: existing?.endsAt ? extensionBase(existing, now).base.toISOString() : null,
  };
}

/**
 * Pay-at-desk memberships: create a new manual membership, or — if the member already has an
 * active manual one — add the months to its end date. Asks for the admin's password first.
 */
export async function grantMembership(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const actor = await assertRole("ADMIN");
  const parsed = grantSchema.safeParse({
    memberNumber: fd.get("memberNumber") || undefined,
    email: fd.get("email") || undefined,
    name: fd.get("name") || undefined,
    phone: fd.get("phone") || undefined,
    plan: fd.get("plan"),
    months: fd.get("months"),
    start: fd.get("start") || undefined,
  });
  if (!parsed.success) return { error: "invalid" };
  const input = parsed.data;
  const plan = await db.plan.findFirst({ where: { slug: input.plan, kind: "membership" } });
  if (!plan) return { error: "plan" };

  // Everything that only reads comes first; nothing is written before the password check.
  let found: { id: string; memberNumber: number; name: string | null } | null = null;
  if (input.memberNumber) {
    const n = parseMemberNumber(input.memberNumber);
    found = n ? await db.user.findUnique({ where: { memberNumber: n }, select: { id: true, memberNumber: true, name: true } }) : null;
    if (!found) return { error: "notFound" };
  } else {
    if (!input.name || !input.phone) return { error: "newMember" };
    const samePhone = await db.user.findUnique({ where: { phoneDigits: phoneDigits(input.phone) }, select: { memberNumber: true } });
    if (samePhone) return { error: "phoneExists", memberNumber: formatMemberNumber(samePhone.memberNumber) };
  }
  const confirmed = await confirmPassword(actor, fd.get("password"), "membership.grant");
  if (confirmed !== "ok") return { error: confirmed };

  // Existing member (by number), or a new member who gets a number + temporary password.
  let user: { id: string; memberNumber: number; name: string | null };
  let tempPassword: string | undefined;
  if (found) {
    user = found;
  } else {
    tempPassword = temporaryPassword();
    try {
      // Website accounts get numbers from 50000 (the old gym program uses the lower ones).
      await ensureSiteNumberSequence();
      user = await db.user.create({
        data: {
          name: input.name!,
          phone: input.phone!,
          phoneDigits: phoneDigits(input.phone!),
          email: input.email ?? null,
          passwordHash: await hashPassword(tempPassword),
          mustChangePassword: true,
        },
        select: { id: true, memberNumber: true, name: true },
      });
    } catch {
      return { error: "emailExists" };
    }
    await audit(actor.id, "user.create", "User", user.id, { memberNumber: user.memberNumber });
  }

  const now = new Date();
  const existing = await extendableManual(user.id, now);
  const months = input.months;
  const interval = intervalFor(months);
  let endsAt: Date;

  if (existing && existing.endsAt) {
    const { base, foldBonus } = extensionBase(existing, now);
    endsAt = addMonths(base, months);
    await db.subscription.update({
      where: { id: existing.id },
      // Folded days are subtracted (not reset to 0) so a reward landing meanwhile is kept.
      data: { endsAt, planId: plan.id, interval, status: "active", cancelled: false, ...(foldBonus ? { bonusDays: { decrement: existing.bonusDays } } : {}) },
    });
    await audit(actor.id, "membership.extend", "Subscription", existing.id, { months, plan: plan.slug, endsAt: endsAt.toISOString(), via: "grant" });
  } else {
    const startsAt = input.start ?? now;
    endsAt = addMonths(startsAt, months);
    const sub = await db.subscription.create({
      data: { userId: user.id, planId: plan.id, interval, provider: "manual", status: "active", startsAt, endsAt },
    });
    await audit(actor.id, "membership.grant", "Subscription", sub.id, { plan: plan.slug, months, endsAt: endsAt.toISOString() });
  }
  // Saved bonus days move onto the membership; whoever invited this member gets their reward.
  await onMembershipChanged(user.id);
  revalidateAdmin(fd);
  return { ok: true, memberNumber: formatMemberNumber(user.memberNumber), tempPassword, name: user.name, endsAt: endsAt.toISOString() };
}

/**
 * Admins: give a member a new temporary password (they must change it on next sign-in).
 */
export async function resetMemberPassword(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const actor = await assertRole("ADMIN");
  const id = z.string().min(1).max(64).safeParse(fd.get("id"));
  if (!id.success) return { error: "notFound" };
  const target = await db.user.findUnique({ where: { id: id.data }, select: { role: true, isTestAccount: true, isGuest: true, memberNumber: true, name: true } });
  if (!target || target.isTestAccount || target.isGuest) return { error: "notFound" };
  // Whoever gets the temporary password gets into the account: the admin confirms with their own password.
  const confirmed = await confirmPassword(actor, fd.get("password"), "user.password_reset");
  if (confirmed !== "ok") return { error: confirmed };
  const tempPassword = temporaryPassword();
  // sessionVersion bump signs the member out everywhere (e.g. "someone else knows my password").
  await db.user.update({ where: { id: id.data }, data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true, sessionVersion: { increment: 1 } } });
  // A member locked out by wrong guesses can sign in with the new password straight away.
  await clearLimit(signInFailKey(target.memberNumber));
  await clearLimitPrefix(`${signInFailKey(target.memberNumber)}:`);
  await audit(actor.id, "user.password_reset", "User", id.data, { role: target.role });
  return { ok: true, tempPassword, memberNumber: formatMemberNumber(target.memberNumber), name: target.name };
}

/** Add any number of months (up to MAX_ADD_MONTHS) to a front-desk membership. Asks for the password. */
export async function extendMembership(_prev: MembershipActionState, fd: FormData): Promise<MembershipActionState> {
  const actor = await assertRole("ADMIN");
  const id = String(fd.get("id") ?? "");
  const months = z.coerce.number().int().min(1).max(MAX_ADD_MONTHS).safeParse(fd.get("months"));
  if (!id || !months.success) return { error: "invalid" };
  const sub = await db.subscription.findUnique({ where: { id } });
  if (!sub || sub.provider !== "manual") return { error: "notFound" };
  const confirmed = await confirmPassword(actor, fd.get("password"), "membership.extend");
  if (confirmed !== "ok") return { error: confirmed };
  const { base, foldBonus } = extensionBase(sub, new Date());
  const endsAt = addMonths(base, months.data);
  // Folded days are subtracted (not reset to 0) so a reward landing meanwhile is kept.
  await db.subscription.update({ where: { id }, data: { endsAt, status: "active", cancelled: false, ...(foldBonus ? { bonusDays: { decrement: sub.bonusDays } } : {}) } });
  await audit(actor.id, "membership.extend", "Subscription", id, { months: months.data, endsAt: endsAt.toISOString() });
  await onMembershipChanged(sub.userId);
  revalidateAdmin(fd);
  return { ok: true, endsAt: endsAt.toISOString() };
}

/** End a front-desk membership now. Asks for the password. */
export async function cancelManualMembership(_prev: MembershipActionState, fd: FormData): Promise<MembershipActionState> {
  const actor = await assertRole("ADMIN");
  const id = String(fd.get("id") ?? "");
  const sub = id ? await db.subscription.findUnique({ where: { id } }) : null;
  // Card subscriptions are cancelled by the member or in Lemon Squeezy.
  if (!sub || sub.provider !== "manual") return { error: "notFound" };
  const confirmed = await confirmPassword(actor, fd.get("password"), "membership.cancel");
  if (confirmed !== "ok") return { error: confirmed };
  await db.subscription.update({ where: { id }, data: { status: "expired", cancelled: true, endsAt: new Date() } });
  await audit(actor.id, "membership.cancel", "Subscription", id);
  revalidateAdmin(fd);
  return { ok: true };
}

/* ─── Members ────────────────────────────────────────────────────────────── */

export type RoleState = { ok?: boolean; error?: "invalid" | "notFound" | "password" | "rate" };

/** Make a member a coach (STAFF) or admin, or back. Asks for the admin's password. */
export async function changeRole(_prev: RoleState, fd: FormData): Promise<RoleState> {
  const actor = await assertRole("ADMIN");
  const id = z.string().min(1).max(64).safeParse(fd.get("id"));
  const role = z.enum(["MEMBER", "STAFF", "ADMIN"]).safeParse(fd.get("role"));
  if (!id.success || !role.success || id.data === actor.id) return { error: "invalid" };
  const target = await db.user.findUnique({ where: { id: id.data }, select: { isGuest: true, isTestAccount: true, role: true } });
  // The shared view-only guest and the test logins keep the role they were built with.
  if (!target || target.isGuest || target.isTestAccount) return { error: "notFound" };
  if (target.role === role.data) return { ok: true };
  const confirmed = await confirmPassword(actor, fd.get("password"), "user.role");
  if (confirmed !== "ok") return { error: confirmed };
  // sessionVersion bump: the account signs in again with its new rights everywhere.
  await db.user.update({ where: { id: id.data }, data: { role: role.data, sessionVersion: { increment: 1 } } });
  await audit(actor.id, "user.role", "User", id.data, { role: role.data, from: target.role });
  revalidateAdmin(fd);
  return { ok: true };
}

const staffSchema = z.object({
  /** Only required when creating a new account (not when confirming an existing member). */
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().regex(/^[+0-9 ()-]{7,20}$/),
  email: z.string().trim().toLowerCase().email().max(120).optional(),
  role: z.enum(["STAFF", "ADMIN"]),
  /** The existing member's number, sent back from the confirmation step. */
  confirmNumber: z.string().trim().max(20).optional(),
});

/**
 * Admins add other admins / front-desk staff. A new person gets a membership number and a
 * temporary password (changed on first sign-in). If the phone already belongs to a member,
 * the admin first sees who that is and must confirm before the member gets the role (a
 * mistyped digit must never hand admin rights to a stranger).
 */
export async function createStaffAccount(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const actor = await assertRole("ADMIN");
  const parsed = staffSchema.safeParse({
    name: fd.get("name") || undefined,
    phone: fd.get("phone"),
    email: fd.get("email") || undefined,
    role: fd.get("role"),
    confirmNumber: fd.get("confirmNumber") || undefined,
  });
  if (!parsed.success) return { error: "invalid" };
  const { name, phone, email, role, confirmNumber } = parsed.data;
  const digits = phoneDigits(phone);

  const existing = await db.user.findUnique({
    where: { phoneDigits: digits },
    select: { id: true, name: true, memberNumber: true, passwordHash: true, isGuest: true, isTestAccount: true },
  });
  if (existing) {
    if (existing.id === actor.id) return { error: "self" };
    if (existing.isGuest || existing.isTestAccount) return { error: "protected" };
    const number = formatMemberNumber(existing.memberNumber);
    if (confirmNumber !== number) return { confirm: { memberNumber: number, name: existing.name, phone, role } };
    // Someone who never had a password (e.g. imported from the old program) needs one to sign in.
    let tempPassword: string | undefined;
    if (!existing.passwordHash) tempPassword = temporaryPassword();
    await db.user.update({
      where: { id: existing.id },
      data: {
        role,
        ...(tempPassword ? { passwordHash: await hashPassword(tempPassword), mustChangePassword: true } : {}),
      },
    });
    await audit(actor.id, "user.role", "User", existing.id, { role, via: "team-form" });
    revalidateAdmin(fd);
    return { ok: true, promoted: true, memberNumber: formatMemberNumber(existing.memberNumber), tempPassword, name: existing.name };
  }

  if (!name) return { error: "invalid" };
  const tempPassword = temporaryPassword();
  try {
    await ensureSiteNumberSequence();
    const user = await db.user.create({
      data: { name, phone, phoneDigits: digits, email: email ?? null, role, passwordHash: await hashPassword(tempPassword), mustChangePassword: true },
      select: { id: true, memberNumber: true, name: true },
    });
    await audit(actor.id, "user.create_staff", "User", user.id, { memberNumber: user.memberNumber, role });
    revalidateAdmin(fd);
    return { ok: true, memberNumber: formatMemberNumber(user.memberNumber), tempPassword, name: user.name };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = String((e.meta as { target?: unknown } | undefined)?.target ?? "");
      return { error: target.includes("phone") ? "phoneTaken" : "emailExists" };
    }
    throw e;
  }
}

/* ─── Orders ─────────────────────────────────────────────────────────────── */

const ORDER_STATUSES: OrderStatus[] = ["pending", "paid", "pay_on_delivery", "processing", "ready", "completed", "cancelled", "refunded"];

export async function updateOrderStatus(fd: FormData): Promise<void> {
  const actor = await assertRole("ADMIN");
  const id = String(fd.get("id"));
  const status = z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]).parse(fd.get("status"));
  const order = await db.order.findUniqueOrThrow({ where: { id }, select: { status: true, paymentMode: true } });
  if (order.status === status) return;
  // A cancelled/refunded order has had its stock returned (possibly already resold).
  // Reopening it would sell those units twice, so staff create a new order instead.
  if (isClosed(order.status) && !isClosed(status)) throw new Error("Cancelled or refunded orders can't be reopened");

  const changed = await db.$transaction(async (tx) => {
    // Both branches only apply if the order is still in the status we read, so a
    // double-click or two staff members can't restock the same order twice.
    const ok = isClosed(status)
      ? await closeOrder(tx, id, order.status, status as "cancelled" | "refunded")
      : (await tx.order.updateMany({ where: { id, status: order.status }, data: { status } })).count === 1;
    if (ok && order.paymentMode === "manual" && (status === "completed" || status === "paid")) {
      await tx.payment.updateMany({ where: { orderId: id, provider: "manual" }, data: { status: "succeeded" } });
    }
    return ok;
  });
  if (changed) await audit(actor.id, "order.status", "Order", id, { from: order.status, to: status });
  revalidateAdmin(fd);
}

/* ─── Products ───────────────────────────────────────────────────────────── */

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const variantSchema = z.object({
  id: z.string().optional(),
  sku: z.string().trim().min(2).max(40),
  flavorAr: z.string().trim().max(40).optional(),
  flavorEn: z.string().trim().max(40).optional(),
  sizeLabel: z.string().trim().min(1).max(40),
  price: z.string().trim().min(1),
  compareAt: z.string().trim().optional(),
  stock: z.coerce.number().int().min(0).max(100000),
  /** Stock value the form loaded (existing variants only). */
  stockOrig: z.coerce.number().int().min(0).max(100000).optional(),
  active: z.boolean(),
});

const productSchema = z.object({
  id: z.string().optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,80}$/),
  category: z.enum(["protein", "creatine", "pre_workout", "amino_acids", "vitamins", "gainers", "accessories"]),
  brand: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().min(1).max(120),
  descriptionAr: z.string().trim().max(4000),
  descriptionEn: z.string().trim().max(4000),
  shape: z.enum(["tub", "shaker", "box"]),
  labelColor: hex,
  accentColor: hex,
  glbUrl: z
    .string()
    .trim()
    .optional()
    // Same-origin only (e.g. /models/whey.glb): the CSP's connect-src 'self' blocks other hosts.
    .refine((v) => !v || (v.startsWith("/") && !v.startsWith("//") && v.toLowerCase().endsWith(".glb")), "must be a local /…glb path"),
  regulatoryRef: z.string().trim().max(60).optional(),
  featured: z.boolean(),
  active: z.boolean(),
  variants: z.array(variantSchema).min(1).max(30),
});

function readVariants(fd: FormData) {
  const count = Number(fd.get("variantCount") ?? 0);
  const out: unknown[] = [];
  for (let i = 0; i < Math.min(count, 30); i++) {
    if (!fd.get(`v${i}_sku`)) continue;
    out.push({
      id: fd.get(`v${i}_id`) || undefined,
      sku: fd.get(`v${i}_sku`),
      flavorAr: fd.get(`v${i}_flavorAr`) || undefined,
      flavorEn: fd.get(`v${i}_flavorEn`) || undefined,
      sizeLabel: fd.get(`v${i}_size`),
      price: fd.get(`v${i}_price`),
      compareAt: fd.get(`v${i}_compareAt`) || undefined,
      stock: fd.get(`v${i}_stock`),
      stockOrig: fd.get(`v${i}_stockOrig`) ?? undefined,
      active: fd.get(`v${i}_active`) === "on",
    });
  }
  return out;
}

export async function saveProduct(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const actor = await assertRole("ADMIN");
  const parsed = productSchema.safeParse({
    id: fd.get("id") || undefined,
    slug: fd.get("slug"),
    category: fd.get("category"),
    brand: fd.get("brand"),
    nameAr: fd.get("nameAr"),
    nameEn: fd.get("nameEn"),
    descriptionAr: fd.get("descriptionAr") ?? "",
    descriptionEn: fd.get("descriptionEn") ?? "",
    shape: fd.get("shape"),
    labelColor: fd.get("labelColor"),
    accentColor: fd.get("accentColor"),
    glbUrl: fd.get("glbUrl") || undefined,
    regulatoryRef: fd.get("regulatoryRef") || undefined,
    featured: fd.get("featured") === "on",
    active: fd.get("active") === "on",
    variants: readVariants(fd),
  });
  if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const { variants, id, ...data } = parsed.data;

  let money: { price: number; compareAt: number | null }[];
  try {
    money = variants.map((v) => ({ price: toMinor(v.price, "JOD"), compareAt: v.compareAt ? toMinor(v.compareAt, "JOD") : null }));
  } catch {
    return { error: "price" };
  }

  const productData: Prisma.ProductUncheckedCreateInput = {
    ...data,
    glbUrl: data.glbUrl ?? null,
    regulatoryRef: data.regulatoryRef ?? null,
  };

  try {
    const saved = await db.$transaction(async (tx) => {
      const product = id ? await tx.product.update({ where: { id }, data: productData }) : await tx.product.create({ data: { ...productData, images: [] } });
      const keep: string[] = [];
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i]!;
        const m = money[i]!;
        const vData = {
          sku: v.sku,
          flavorAr: v.flavorAr ?? null,
          flavorEn: v.flavorEn ?? null,
          sizeLabel: v.sizeLabel,
          priceMinor: m.price,
          compareAtMinor: m.compareAt,
          active: v.active,
        };
        let rowId: string;
        if (v.id) {
          // Apply only the admin's change to stock (form value − loaded value) on top of the
          // live number, so units sold while the form was open aren't overwritten.
          const delta = v.stock - (v.stockOrig ?? v.stock);
          const row = await tx.productVariant.update({ where: { id: v.id, productId: product.id }, data: { ...vData, stock: { increment: delta } } });
          if (row.stock < 0) await tx.productVariant.update({ where: { id: row.id }, data: { stock: 0 } });
          rowId = row.id;
        } else {
          rowId = (await tx.productVariant.create({ data: { ...vData, stock: v.stock, productId: product.id } })).id;
        }
        keep.push(rowId);
      }
      // Variants removed from the form are deactivated (kept for order history).
      await tx.productVariant.updateMany({ where: { productId: product.id, id: { notIn: keep } }, data: { active: false } });
      return product;
    });
    await audit(actor.id, id ? "product.update" : "product.create", "Product", saved.id, { slug: saved.slug });
  } catch (e) {
    return { error: e instanceof Error && e.message.includes("Unique") ? "duplicate" : "save" };
  }
  revalidateAdmin(fd);
  revalidatePath(`/${locale(fd)}/shop`, "layout");
  return { ok: true };
}

export async function updateStock(fd: FormData): Promise<void> {
  const actor = await assertRole("ADMIN");
  const id = String(fd.get("id"));
  const stock = z.coerce.number().int().min(0).max(100000).parse(fd.get("stock"));
  await db.productVariant.update({ where: { id }, data: { stock } });
  await audit(actor.id, "variant.stock", "ProductVariant", id, { stock });
  revalidateAdmin(fd);
}

/* ─── Plans ──────────────────────────────────────────────────────────────── */

const planSchema = z.object({
  id: z.string().min(1).optional(),
  nameAr: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(60),
  taglineAr: z.string().trim().max(160),
  taglineEn: z.string().trim().max(160),
  featuresAr: z.string().max(2000),
  featuresEn: z.string().max(2000),
  priceMonthly: z.string().trim().min(1),
  priceQuarterly: z.string().trim().min(1),
  priceYearly: z.string().trim().min(1),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
  recommended: z.boolean(),
  active: z.boolean(),
});

/** "Elite Plus" → "elite-plus": the plan's code in links (?join=…) and LS_VARIANT_* settings. */
function planSlug(nameEn: string): string {
  return (
    nameEn
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30)
      .replace(/-+$/, "") || "plan"
  );
}

/** Admin → Plans: save a plan's names, benefits, prices, order and visibility, or add a new one. */
export async function savePlan(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const actor = await assertRole("ADMIN");
  const p = planSchema.safeParse({
    id: fd.get("id") || undefined,
    nameAr: fd.get("nameAr"),
    nameEn: fd.get("nameEn"),
    taglineAr: fd.get("taglineAr") ?? "",
    taglineEn: fd.get("taglineEn") ?? "",
    featuresAr: fd.get("featuresAr") ?? "",
    featuresEn: fd.get("featuresEn") ?? "",
    priceMonthly: fd.get("priceMonthly"),
    priceQuarterly: fd.get("priceQuarterly"),
    priceYearly: fd.get("priceYearly"),
    sortOrder: fd.get("sortOrder") || undefined,
    recommended: fd.get("recommended") === "on",
    active: fd.get("active") === "on",
  });
  if (!p.success) return { error: "invalid" };
  const d = p.data;
  const lines = (s: string) =>
    s
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  let prices: { priceMonthly: number; priceQuarterly: number; priceYearly: number };
  try {
    // Phones with an Arabic keyboard type Arabic digits (٣٥٫٥).
    const money = (v: string) => toMinor(latinDigits(v).replace("٫", "."), "JOD");
    prices = { priceMonthly: money(d.priceMonthly), priceQuarterly: money(d.priceQuarterly), priceYearly: money(d.priceYearly) };
  } catch {
    return { error: "price" };
  }
  if (Object.values(prices).some((v) => !Number.isSafeInteger(v) || v < 0)) return { error: "price" };
  const data = {
    nameAr: d.nameAr,
    nameEn: d.nameEn,
    taglineAr: d.taglineAr,
    taglineEn: d.taglineEn,
    featuresAr: lines(d.featuresAr),
    featuresEn: lines(d.featuresEn),
    ...prices,
    recommended: d.recommended,
    active: d.active,
    isPlaceholder: false,
  };

  if (d.id) {
    // Only the plans on this page (not the gym program's, not add-ons).
    const res = await db.plan.updateMany({
      where: { id: d.id, kind: "membership", slug: { not: SYNC_PLAN_SLUG } },
      data: { ...data, ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}) },
    });
    if (!res.count) return { error: "invalid" };
    await audit(actor.id, "plan.update", "Plan", d.id, { prices });
  } else {
    // A new plan: a free code from its English name, and after the others unless an order is given.
    const base = planSlug(d.nameEn);
    const taken = new Set((await db.plan.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map((x) => x.slug));
    taken.add(SYNC_PLAN_SLUG);
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    // (Not counting the hidden gym-program plan, which sits at 100.)
    const last = await db.plan.aggregate({ _max: { sortOrder: true }, where: { kind: "membership", slug: { not: SYNC_PLAN_SLUG } } });
    const created = await db.plan.create({
      data: { ...data, slug, kind: "membership", currency: "JOD", sortOrder: d.sortOrder ?? (last._max.sortOrder ?? 0) + 1 },
      select: { id: true },
    });
    await audit(actor.id, "plan.create", "Plan", created.id, { slug, prices });
  }
  revalidateAdmin(fd);
  revalidatePath(`/${locale(fd)}`, "layout");
  return { ok: true };
}

/** Delete a plan nobody has a membership on (otherwise it can only be hidden). */
export async function deletePlan(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const actor = await assertRole("ADMIN");
  const id = String(fd.get("id") ?? "");
  const plan = id ? await db.plan.findUnique({ where: { id }, select: { kind: true, slug: true, _count: { select: { subscriptions: true } } } }) : null;
  if (!plan || plan.kind !== "membership" || plan.slug === SYNC_PLAN_SLUG) return { error: "invalid" };
  if (plan._count.subscriptions > 0) return { error: "inUse" };
  await db.plan.delete({ where: { id } });
  await audit(actor.id, "plan.delete", "Plan", id, { slug: plan.slug });
  revalidateAdmin(fd);
  revalidatePath(`/${locale(fd)}`, "layout");
  return { ok: true };
}

/* ─── Webhooks ───────────────────────────────────────────────────────────── */

export async function retryWebhook(fd: FormData): Promise<void> {
  const actor = await assertRole("ADMIN");
  const id = String(fd.get("id"));
  // Only failed events: re-applying one that already succeeded could roll state back.
  const evt = await db.webhookEvent.findUniqueOrThrow({ where: { id }, select: { processedAt: true } });
  if (evt.processedAt) return;
  const result = await processStoredEvent(id);
  await audit(actor.id, "webhook.retry", "WebhookEvent", id, { result: result.status });
  revalidateAdmin(fd);
}

/* ─── Check-in ───────────────────────────────────────────────────────────── */

export type CheckInResult = {
  result: "allowed" | "denied" | "unknown";
  name?: string | null;
  plan?: { ar: string; en: string };
  endsAt?: string | null;
};

export async function checkInMember(_prev: CheckInResult | null, fd: FormData): Promise<CheckInResult> {
  const actor = await assertRole("ADMIN");
  const raw = String(fd.get("code") ?? "").trim();
  // Either the QR code from the member card, or a typed membership number (00042 / 42).
  const number = parseMemberNumber(raw);
  const code = raw.startsWith("GG:") ? raw.slice(3) : raw;
  const sub = number
    ? await db.subscription.findFirst({ where: { user: { memberNumber: number } }, include: { user: true, plan: true }, orderBy: { createdAt: "desc" } })
    : /^[a-z0-9]{10,40}$/i.test(code)
      ? await db.subscription.findUnique({ where: { memberCode: code }, include: { user: true, plan: true } })
      : null;
  if (!sub) {
    // A real member (typed number) without any membership: say who it is, and deny.
    if (number) {
      const member = await db.user.findUnique({ where: { memberNumber: number }, select: { id: true, name: true, email: true } });
      if (member) {
        await db.checkIn.create({ data: { userId: member.id, allowed: false, staffId: actor.id } });
        return { result: "denied", name: member.name ?? member.email };
      }
    }
    return { result: "unknown" };
  }

  // The member may have a newer membership than the one on an old card.
  const all = await db.subscription.findMany({ where: { userId: sub.userId }, include: { plan: true } });
  const now = new Date();
  const best = all.find((s) => isMembershipActive(s, now));
  const allowed = Boolean(best);
  await db.checkIn.create({ data: { subscriptionId: (best ?? sub).id, userId: sub.userId, allowed, staffId: actor.id } });
  const shown = best ?? sub;
  return {
    result: allowed ? "allowed" : "denied",
    name: sub.user.name ?? sub.user.email,
    plan: { ar: shown.plan.nameAr, en: shown.plan.nameEn },
    endsAt: (effectiveEndsAt(shown) ?? shown.renewsAt)?.toISOString() ?? null,
  };
}
