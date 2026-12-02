import { getTranslations } from "next-intl/server";
import { LayoutDashboard, LogOut } from "lucide-react";
import { requireUser } from "@/lib/auth/guards";
import { Card, Container } from "@/components/ui/primitives";
import { buttonClass } from "@/components/ui/Button";
import { Link } from "@/lib/i18n/navigation";
import { signOutAction } from "@/features/auth/actions";
import { ChangePasswordForm } from "@/features/auth/AuthForms";
import { AccountTabs } from "./tabs";
import { formatMemberNumber } from "@/lib/member-number";
import { db } from "@/lib/db";
import { optionalRead } from "@/lib/db-status";

export const metadata = { robots: { index: false } };

export default async function AccountLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await requireUser(locale, `/${locale}/account`);
  const t = await getTranslations({ locale, namespace: "account" });
  const tn = await getTranslations({ locale, namespace: "nav" });
  // "My sessions" for members with a personal coach, or with sessions booked by one.
  const hasSessions = Boolean(
    await optionalRead("sessions tab", async () => {
      const me = await db.user.findUnique({ where: { id: user.id }, select: { ptCoach: true } });
      return me?.ptCoach ? true : (await db.appointment.count({ where: { userId: user.id } }).catch(() => 0)) > 0;
    }),
  );

  return (
    <section className="min-h-[80vh] pb-24 pt-36">
      <Container>
        <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="eyebrow mb-3">{t("title")}</p>
            <h1 className="display text-4xl sm:text-5xl">{t("hello", { name: user.name ?? "" })}</h1>
            <p className="mt-3 text-sm text-muted">
              {t("yourNumber")}{" "}
              <span className="font-mono text-base text-ember" dir="ltr" data-testid="member-number">
                {formatMemberNumber(user.memberNumber)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            {/* Staff and admins land here after signing in: one click to their dashboard.
                Not while a temporary password still has to be replaced. */}
            {(user.role === "STAFF" || user.role === "ADMIN") && !user.mustChangePassword ? (
              // Coaches (STAFF) only have their own trainees in the admin area.
              <Link href={user.role === "ADMIN" ? "/admin" : "/admin/trainees"} className={buttonClass("primary", "sm")} data-testid="open-admin">
                <LayoutDashboard className="h-4 w-4" aria-hidden />
                {user.role === "ADMIN" ? t("adminDashboard") : t("myTrainees")}
              </Link>
            ) : null}
            <form action={signOutAction}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className="inline-flex items-center gap-2 text-sm text-muted hover:text-ink">
                <LogOut className="flip-rtl h-4 w-4" aria-hidden /> {tn("signOut")}
              </button>
            </form>
          </div>
        </div>
        {user.mustChangePassword ? (
          // A temporary password (first sign-in with the membership number, or one the front
          // desk gave): choosing a real one comes before everything else in the account.
          <Card className="max-w-xl p-7">
            <h2 className="display text-xl">{t("mustChangeTitle")}</h2>
            <p className="mb-6 mt-2 text-sm text-muted">{t("mustChangeBody")}</p>
            <ChangePasswordForm />
          </Card>
        ) : (
          <>
            <AccountTabs sessions={hasSessions} />
            <div className="mt-10">{children}</div>
          </>
        )}
      </Container>
    </section>
  );
}
