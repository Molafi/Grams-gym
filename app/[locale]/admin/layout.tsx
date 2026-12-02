import { getTranslations } from "next-intl/server";
import { LogOut, User } from "lucide-react";
import { requireRole } from "@/lib/auth/guards";
import { AdminNav } from "./nav";
import { GuestGuard } from "@/features/admin/GuestGuard";
import { signOutAction } from "@/features/auth/actions";
import { ChangePasswordForm } from "@/features/auth/AuthForms";
import { Card } from "@/components/ui/primitives";
import { Link } from "@/lib/i18n/navigation";

export const metadata = { robots: { index: false, follow: false } };

/** Lives outside <GuestGuard> (which blocks every form) so the view-only guest can sign out too. */
function SignOutButton({ locale, label, className = "" }: { locale: string; label: string; className?: string }) {
  return (
    <form action={signOutAction} className={className}>
      <input type="hidden" name="locale" value={locale} />
      <button
        type="submit"
        data-testid="admin-sign-out"
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-white/[.04] hover:text-ink"
      >
        <LogOut className="flip-rtl h-4 w-4" aria-hidden /> {label}
      </button>
    </form>
  );
}

/**
 * Back to the account page (own membership and days left). Admins and coaches are members too,
 * and the header icon takes the team to the admin area, so this is their way back.
 */
function MyAccountLink({ label, className = "" }: { label: string; className?: string }) {
  return (
    <Link
      href="/account"
      data-testid="admin-my-account"
      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-white/[.04] hover:text-ink ${className}`}
    >
      <User className="h-4 w-4" aria-hidden /> {label}
    </Link>
  );
}

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await requireRole(locale, "STAFF", `/${locale}/admin`);
  const t = await getTranslations({ locale, namespace: "admin" });
  const ta = await getTranslations({ locale, namespace: "account" });
  const tn = await getTranslations({ locale, namespace: "nav" });
  const roleLabel = user.role === "ADMIN" ? t("roleAdmin") : t("roleStaff");

  return (
    <div className="mx-auto flex min-h-screen max-w-[1600px] gap-8 px-5 pb-24 pt-28 sm:px-8">
      <aside className="hidden w-56 shrink-0 lg:block">
        <div className="sticky top-28">
          <p className="eyebrow mb-1">{t("title")}</p>
          <p className="mb-6 truncate text-sm text-muted">
            {user.name ?? user.email} · {roleLabel}
          </p>
          <AdminNav role={user.role} />
          <div className="mt-4 space-y-0.5 border-t border-hairline pt-4">
            <MyAccountLink label={tn("account")} />
            <SignOutButton locale={locale} label={tn("signOut")} />
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="mb-6 lg:hidden">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="truncate text-sm text-muted">
              {user.name ?? user.email} · {roleLabel}
            </p>
            <div className="flex shrink-0 items-center">
              <MyAccountLink label={tn("account")} />
              <SignOutButton locale={locale} label={tn("signOut")} />
            </div>
          </div>
          <AdminNav role={user.role} horizontal />
        </div>
        {user.isGuest ? (
          <p role="status" className="mb-6 rounded-xl border border-navy/60 bg-white/[.04] px-4 py-3 text-sm">
            {t("guestBanner")}
          </p>
        ) : null}
        {user.mustChangePassword ? (
          // A temporary password opens nothing in the admin area (the server refuses every admin
          // action too, lib/auth/guards.ts): choosing a real one comes first.
          <div data-testid="admin-must-change">
            <Card className="max-w-xl p-7">
              <h2 className="display text-xl">{ta("mustChangeTitle")}</h2>
              <p className="mb-6 mt-2 text-sm text-muted">{ta("mustChangeBody")}</p>
              <ChangePasswordForm />
            </Card>
          </div>
        ) : (
          <GuestGuard enabled={user.isGuest}>{children}</GuestGuard>
        )}
      </div>
    </div>
  );
}
