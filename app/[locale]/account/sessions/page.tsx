import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarDays } from "lucide-react";
import type { PageProps } from "@/lib/metadata";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/guards";
import { fallbackIfTableMissing } from "@/lib/db-status";
import { Badge, Card } from "@/components/ui/primitives";
import { Link } from "@/lib/i18n/navigation";
import { isCoachKey } from "@/lib/coaches";
import { addDays, ammanDay, ammanTime, dayStartsAt, weekStart } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const tone = { scheduled: "ember", done: "success", cancelled: "neutral", no_show: "danger" } as const;

/**
 * A trainee's own sessions with their personal-training coach, booked by the coach in
 * Admin → Calendar. The coach's private notes are never shown here.
 */
export default async function SessionsPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await requireUser(locale, `/${locale}/account/sessions`);
  const t = await getTranslations({ locale, namespace: "account.sessionsPage" });
  const tcal = await getTranslations({ locale, namespace: "admin.calendar.status" });
  const tco = await getTranslations({ locale, namespace: "coaches" });
  const f = await getFormatter({ locale });
  const now = new Date();
  const select = { id: true, coach: true, startsAt: true, endsAt: true, title: true, status: true } as const;
  const [me, upcoming, past] = await Promise.all([
    db.user.findUnique({ where: { id: session.id }, select: { ptCoach: true } }),
    db.appointment
      .findMany({ where: { userId: session.id, endsAt: { gte: now } }, orderBy: { startsAt: "asc" }, take: 50, select })
      .catch(fallbackIfTableMissing("appointments", [] as never[])),
    db.appointment
      .findMany({ where: { userId: session.id, endsAt: { lt: now } }, orderBy: { startsAt: "desc" }, take: 20, select })
      .catch(fallbackIfTableMissing("appointments", [] as never[])),
  ]);
  const coach = isCoachKey(me?.ptCoach) ? me.ptCoach : null;

  // Upcoming sessions grouped by week (Saturday to Friday).
  const weeks = new Map<string, typeof upcoming>();
  for (const a of upcoming) {
    const w = weekStart(ammanDay(a.startsAt));
    weeks.set(w, [...(weeks.get(w) ?? []), a]);
  }
  const thisWeek = weekStart(ammanDay(now));
  const weekLabel = (w: string) =>
    w === thisWeek ? t("thisWeek") : w === addDays(thisWeek, 7) ? t("nextWeek") : `${f.dateTime(dayStartsAt(w), { day: "numeric", month: "short" })} – ${f.dateTime(dayStartsAt(addDays(w, 6)), { day: "numeric", month: "short" })}`;

  const item = (a: (typeof upcoming)[number]) => (
    <li key={a.id} className={`flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border p-4 ${a.status === "cancelled" ? "border-hairline opacity-60" : "border-hairline-strong"}`} data-testid="session">
      <div className="min-w-32">
        <p className="text-xs text-muted">{f.dateTime(a.startsAt, { weekday: "long" })}</p>
        <p className="display tabular text-xl">{f.dateTime(a.startsAt, { day: "numeric", month: "short" })}</p>
      </div>
      <div className="min-w-0 flex-1">
        <p className="tabular text-ember" dir="ltr">
          {ammanTime(a.startsAt)}–{ammanTime(a.endsAt)}
        </p>
        <p className="text-sm">
          {isCoachKey(a.coach) ? tco(a.coach) : ""}
          {a.title ? <span className="text-muted"> · {a.title}</span> : null}
        </p>
      </div>
      <Badge tone={tone[a.status]}>{tcal(a.status)}</Badge>
    </li>
  );

  return (
    <div className="space-y-6">
      <Card className="p-7">
        <h2 className="display flex items-center gap-2 text-xl">
          <CalendarDays className="h-5 w-5 text-ember" aria-hidden /> {t("title")}
        </h2>
        <p className="mt-2 text-sm text-muted">
          {coach ? t("body", { coach: tco(coach) }) : t("noCoach")}{" "}
          {coach ? null : (
            <Link href="/account/coach" className="text-ember underline underline-offset-4">
              {t("chooseCoach")}
            </Link>
          )}
        </p>
      </Card>

      {upcoming.length === 0 ? (
        <div data-testid="sessions-empty">
      <Card className="p-7 text-sm text-muted">
          {t("none")}
        </Card>
        </div>
      ) : (
        [...weeks.entries()].map(([w, items]) => (
          <section key={w} aria-label={weekLabel(w)}>
            <h3 className="mb-3 text-sm font-medium text-muted">{weekLabel(w)}</h3>
            <ul className="space-y-3">{items.map(item)}</ul>
          </section>
        ))
      )}

      {past.length ? (
        <section>
          <h3 className="mb-3 text-sm font-medium text-muted">{t("past")}</h3>
          <ul className="space-y-3">{past.map(item)}</ul>
        </section>
      ) : null}
    </div>
  );
}
