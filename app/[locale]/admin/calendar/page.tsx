import type { DateTimeFormatOptions } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { firstParam, type PageProps } from "@/lib/metadata";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth/guards";
import { fallbackIfTableMissing } from "@/lib/db-status";
import { Card } from "@/components/ui/primitives";
import { Link } from "@/lib/i18n/navigation";
import { COACH_KEYS } from "@/lib/coaches";
import { coachScope } from "@/lib/coach-accounts";
import { addDays, ammanDay, ammanTime, dayStartsAt, parseDay, weekDays, weekStart } from "@/lib/calendar";
import { formatMemberNumber } from "@/lib/member-number";
import { AppointmentControls, AppointmentForm } from "@/features/admin/CalendarForms";

export const dynamic = "force-dynamic";

const statusTone = {
  scheduled: "border-hairline-strong",
  done: "border-success/40 bg-success/[.05]",
  cancelled: "border-hairline opacity-60 line-through decoration-white/30",
  no_show: "border-danger/40 bg-danger/[.05]",
} as const;

/**
 * A coach's week (Saturday to Friday, Amman time): appointments per day, and a form to book
 * one. Coaches see only their own calendar; admins pick a coach.
 */
export default async function CalendarPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each admin page checks the role itself; the layout check alone is not an auth boundary.
  const me = await requireRole(locale, "STAFF", `/${locale}/admin/calendar`);
  const sp = await searchParams;
  const scope = await coachScope(me, firstParam(sp.coach));
  const t = await getTranslations({ locale, namespace: "admin.calendar" });

  if (!scope.coach) {
    return (
      <div className="space-y-8">
        <h1 className="display text-4xl">{t("myTitle")}</h1>
        <Card className="max-w-2xl p-6">
          <p className="text-sm text-muted" data-testid="calendar-not-linked">
            {t("notLinked")}
          </p>
        </Card>
      </div>
    );
  }
  const coach = scope.coach;
  const tco = await getTranslations({ locale, namespace: "coaches" });
  const f = await getFormatter({ locale });

  const today = ammanDay(new Date());
  const start = weekStart(parseDay(firstParam(sp.week)) ?? today);
  const days = weekDays(start);
  const from = dayStartsAt(start);
  const to = dayStartsAt(addDays(start, 7));

  const db0 = { needsUpdate: false };
  const [appointments, trainees] = await Promise.all([
    db.appointment
      .findMany({
        where: { coach, startsAt: { gte: from, lt: to } },
        orderBy: { startsAt: "asc" },
        include: { user: { select: { id: true, name: true, memberNumber: true } } },
        take: 500,
      })
      .catch((e: unknown) => {
        db0.needsUpdate = true;
        return fallbackIfTableMissing("appointments", [] as never[])(e);
      }),
    db.user.findMany({ where: { ptCoach: coach }, select: { id: true, name: true, memberNumber: true }, orderBy: { name: "asc" }, take: 500 }),
  ]);
  const byDay = new Map<string, typeof appointments>();
  for (const a of appointments) {
    const d = ammanDay(a.startsAt);
    byDay.set(d, [...(byDay.get(d) ?? []), a]);
  }
  const booked = appointments.filter((a) => a.status !== "cancelled").length;
  const weekHref = (week: string) => `/admin/calendar?week=${week}${scope.isAdmin ? `&coach=${coach}` : ""}`;
  const dayLabel = (d: string, opts: DateTimeFormatOptions) => f.dateTime(dayStartsAt(d), opts);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="display text-4xl">{scope.isAdmin ? t("title") : t("myTitle")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{scope.isAdmin ? t("body") : t("myBody")}</p>
      </div>

      {scope.isAdmin ? (
        <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label={t("chooseCoach")} data-testid="calendar-coach-tabs">
          {COACH_KEYS.map((k) => (
            <a
              key={k}
              href={`?coach=${k}&week=${start}`}
              aria-current={k === coach ? "true" : undefined}
              className={`rounded-full border px-4 py-1.5 ${k === coach ? "border-ember text-ink" : "border-hairline text-muted hover:text-ink"}`}
            >
              {tco(k)}
            </a>
          ))}
        </div>
      ) : null}

      {db0.needsUpdate ? (
        <p role="alert" className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
          {t("needsUpdate")}
        </p>
      ) : null}

      <Card className="p-6">
        <h2 className="display flex items-center gap-2 text-xl">
          <CalendarDays className="h-5 w-5 text-ember" aria-hidden /> {t("addTitle", { coach: tco(coach) })}
        </h2>
        <div className="mt-4">
          <AppointmentForm
            key={`${coach}:${start}`}
            coach={coach}
            trainees={trainees.map((tr) => ({ id: tr.id, label: `${tr.name ?? "—"} · ${formatMemberNumber(tr.memberNumber)}` }))}
            defaultDay={days.includes(today) ? today : start}
          />
        </div>
        {trainees.length === 0 ? <p className="mt-2 text-xs text-muted">{t("noTrainees")}</p> : null}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href={weekHref(addDays(start, -7))} className="inline-flex items-center gap-1 rounded-full border border-hairline px-3 py-1.5 text-muted hover:text-ink" data-testid="calendar-prev">
            <ChevronLeft className="flip-rtl h-4 w-4" aria-hidden /> {t("prevWeek")}
          </Link>
          <Link href={weekHref(weekStart(today))} className="rounded-full border border-hairline px-3 py-1.5 text-muted hover:text-ink">
            {t("thisWeek")}
          </Link>
          <Link href={weekHref(addDays(start, 7))} className="inline-flex items-center gap-1 rounded-full border border-hairline px-3 py-1.5 text-muted hover:text-ink" data-testid="calendar-next">
            {t("nextWeek")} <ChevronRight className="flip-rtl h-4 w-4" aria-hidden />
          </Link>
        </div>
        <p className="text-sm text-muted">
          <span className="tabular">
            {dayLabel(start, { day: "numeric", month: "short" })} – {dayLabel(addDays(start, 6), { day: "numeric", month: "short", year: "numeric" })}
          </span>{" "}
          · <span data-testid="calendar-week-count">{t("weekCount", { count: booked })}</span>
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7" data-testid="calendar-week">
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const isToday = d === today;
          return (
            <section key={d} data-testid={`calendar-day-${d}`} className={`card min-h-40 min-w-0 p-3 ${isToday ? "ring-1 ring-ember" : ""}`} aria-label={dayLabel(d, { weekday: "long", day: "numeric", month: "long" })}>
              <header className="mb-3 flex items-baseline justify-between gap-2">
                <p className={`text-xs ${isToday ? "text-ember" : "text-muted"}`}>
                  {dayLabel(d, { weekday: "long" })}
                  {isToday ? ` · ${t("today")}` : ""}
                </p>
                <p className="display tabular text-lg">{dayLabel(d, { day: "numeric" })}</p>
              </header>
              {items.length === 0 ? (
                <p className="text-xs text-muted">—</p>
              ) : (
                <ul className="space-y-2">
                  {items.map((a) => (
                    <li key={a.id} className={`rounded-xl border p-2.5 ${statusTone[a.status]}`} data-testid="calendar-item">
                      <p className="tabular text-xs text-ember" dir="ltr">
                        {ammanTime(a.startsAt)}–{ammanTime(a.endsAt)}
                      </p>
                      <p className="mt-0.5 break-words text-sm font-medium leading-snug">
                        {a.user ? (
                          <Link href={`/admin/trainees/${a.user.id}`} className="hover:text-ember">
                            {a.user.name ?? formatMemberNumber(a.user.memberNumber)}
                          </Link>
                        ) : (
                          a.title
                        )}
                      </p>
                      {a.user && a.title ? <p className="text-xs">{a.title}</p> : null}
                      {a.note ? <p className="mt-0.5 break-words text-xs text-muted">{a.note}</p> : null}
                      <AppointmentControls id={a.id} status={a.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
