import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft, CalendarDays, MessageCircle, Phone, StickyNote } from "lucide-react";
import type { PageProps } from "@/lib/metadata";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth/guards";
import { fallbackIfTableMissing } from "@/lib/db-status";
import { urgency } from "@/lib/membership";
import { toE164 } from "@/lib/business";
import { isMembershipActive, remainingFor } from "@/features/billing/membership";
import { INTERVAL_MONTHS } from "@/config/plans";
import { Badge, Card } from "@/components/ui/primitives";
import { DaysLeft } from "@/components/admin/DaysLeft";
import { Link } from "@/lib/i18n/navigation";
import { isCoachKey } from "@/lib/coaches";
import { canManageTrainee, coachScope } from "@/lib/coach-accounts";
import { ammanDay, ammanTime } from "@/lib/calendar";
import { formatMemberNumber } from "@/lib/member-number";
import { AppointmentForm, DeleteNoteButton, NoteForm } from "@/features/admin/CalendarForms";

export const dynamic = "force-dynamic";

/**
 * One trainee, for their coach (and admins): membership, private notes, and appointments with a
 * form to book the next one. A coach can only open their own trainees.
 */
export default async function TraineeDetailPage({ params }: PageProps<{ id: string }>) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  // Each admin page checks the role itself; the layout check alone is not an auth boundary.
  const me = await requireRole(locale, "STAFF", `/${locale}/admin/trainees/${id}`);
  if (!/^[a-z0-9]{10,40}$/i.test(id)) notFound();
  const scope = await coachScope(me, null);
  const trainee = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      memberNumber: true,
      phone: true,
      ptCoach: true,
      ptCoachSetAt: true,
      subscriptions: { include: { plan: true }, orderBy: { createdAt: "desc" }, take: 5 },
    },
  });
  if (!trainee || !canManageTrainee(scope, trainee.ptCoach)) notFound();

  const t = await getTranslations({ locale, namespace: "admin.trainees.detail" });
  const tt = await getTranslations({ locale, namespace: "admin.trainees" });
  const tcal = await getTranslations({ locale, namespace: "admin.calendar" });
  const tb = await getTranslations({ locale, namespace: "billing.status" });
  const tco = await getTranslations({ locale, namespace: "coaches" });
  const f = await getFormatter({ locale });
  const coach = isCoachKey(trainee.ptCoach) ? trainee.ptCoach : null;
  const now = new Date();

  const sub = trainee.subscriptions.find((s) => isMembershipActive(s, now)) ?? trainee.subscriptions[0] ?? null;
  const active = sub ? isMembershipActive(sub, now) : false;
  const rem = sub ? remainingFor(sub, now) : null;

  // A coach sees their own appointments with this trainee; admins every coach's.
  const apptWhere = { userId: trainee.id, ...(scope.isAdmin ? {} : { coach: scope.mine ?? "" }) };
  const db0 = { needsUpdate: false };
  const missing = (where: string) => (e: unknown) => {
    db0.needsUpdate = true;
    return fallbackIfTableMissing(where, [] as never[])(e);
  };
  const [notes, upcoming, past] = await Promise.all([
    db.traineeNote.findMany({ where: { userId: trainee.id }, orderBy: { createdAt: "desc" }, take: 100 }).catch(missing("trainee notes")),
    db.appointment.findMany({ where: { ...apptWhere, startsAt: { gte: now } }, orderBy: { startsAt: "asc" }, take: 10 }).catch(missing("appointments")),
    db.appointment.findMany({ where: { ...apptWhere, startsAt: { lt: now } }, orderBy: { startsAt: "desc" }, take: 10 }).catch(missing("appointments")),
  ]);
  const authorIds = [...new Set(notes.map((n) => n.authorId).filter((a): a is string => Boolean(a)))];
  const authors = new Map((authorIds.length ? await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } }) : []).map((a) => [a.id, a.name]));
  const phone = trainee.phone && trainee.phone.replace(/\D/g, "").length >= 8 ? trainee.phone : null;
  const when = (d: Date) => `${f.dateTime(d, { weekday: "short", day: "numeric", month: "short" })} · ${ammanTime(d)}`;

  const apptList = (items: typeof upcoming, empty: string) =>
    items.length === 0 ? (
      <p className="text-sm text-muted">{empty}</p>
    ) : (
      <ul className="space-y-2">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-hairline px-3 py-2 text-sm">
            <span>
              <span className="tabular text-ember">{when(a.startsAt)}</span>
              {a.title ? <span className="text-muted"> · {a.title}</span> : null}
              {scope.isAdmin && isCoachKey(a.coach) ? <span className="text-muted"> · {tco(a.coach)}</span> : null}
            </span>
            <span className="text-xs text-muted">{tcal(`status.${a.status}`)}</span>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="space-y-8">
      <Link href="/admin/trainees" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="flip-rtl h-4 w-4" aria-hidden /> {t("back")}
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-4xl">{trainee.name ?? "—"}</h1>
          <p className="mt-2 text-sm text-muted" dir="ltr">
            <span className="font-mono text-ember">{formatMemberNumber(trainee.memberNumber)}</span>
            {trainee.phone ? ` · ${trainee.phone}` : ""}
          </p>
          {coach ? (
            <p className="mt-2 text-sm">
              <Badge tone="ember">{tco(coach)}</Badge>
              {trainee.ptCoachSetAt ? <span className="ms-2 text-xs text-muted">{tt("since")} {f.dateTime(trainee.ptCoachSetAt, { dateStyle: "medium" })}</span> : null}
            </p>
          ) : null}
        </div>
        {phone ? (
          <div className="flex items-center gap-2">
            <a
              href={`https://wa.me/${toE164(phone).replace(/^\+/, "")}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-success/40 px-4 py-2 text-sm text-success hover:bg-success/10"
            >
              <MessageCircle className="h-4 w-4" aria-hidden /> {tt("whatsapp")}
            </a>
            <a href={`tel:${toE164(phone)}`} className="inline-flex items-center gap-1.5 rounded-full border border-hairline-strong px-4 py-2 text-sm text-muted hover:text-ink">
              <Phone className="h-4 w-4" aria-hidden /> {tt("call")}
            </a>
          </div>
        ) : null}
      </div>

      <Card className="flex flex-wrap items-center gap-6 p-5">
        <div>
          <p className="text-xs text-muted">{tt("membership")}</p>
          <p className="text-sm">{sub ? (locale === "en" ? sub.plan.nameEn : sub.plan.nameAr) : tt("noMembership")}</p>
        </div>
        <div className="min-w-48 flex-1">
          {sub?.status === "paused" ? (
            <Badge tone="navy">{tb("paused")}</Badge>
          ) : sub && rem ? (
            <DaysLeft remaining={rem} urgency={urgency(rem)} periodLeft={active ? Math.min(1, rem.days / (INTERVAL_MONTHS[sub.interval] * 30)) : 0} locale={locale} />
          ) : null}
        </div>
      </Card>

      {db0.needsUpdate ? (
        <p role="alert" className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
          {tcal("needsUpdate")}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h2 className="display flex items-center gap-2 text-xl">
            <StickyNote className="h-5 w-5 text-ember" aria-hidden /> {t("notesTitle")}
          </h2>
          <p className="mb-4 mt-1 text-xs text-muted">{t("notesBody")}</p>
          <NoteForm userId={trainee.id} />
          <ul className="mt-6 space-y-3" data-testid="notes-list">
            {notes.length === 0 ? <li className="text-sm text-muted">{t("noNotes")}</li> : null}
            {notes.map((n) => (
              <li key={n.id} className="rounded-xl border border-hairline p-3">
                <p className="whitespace-pre-wrap text-sm" dir="auto">
                  {n.body}
                </p>
                <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
                  <span>
                    {(n.authorId && authors.get(n.authorId)) || "—"} · {f.dateTime(n.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                  {scope.isAdmin || n.authorId === me.id ? <DeleteNoteButton id={n.id} /> : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-6">
          <h2 className="display flex items-center gap-2 text-xl">
            <CalendarDays className="h-5 w-5 text-ember" aria-hidden /> {t("appointmentsTitle")}
          </h2>
          {coach ? (
            <div className="mt-4 border-b border-hairline pb-5">
              <p className="mb-3 text-sm text-muted">{t("book")}</p>
              <AppointmentForm coach={coach} trainees={[]} defaultDay={ammanDay(now)} fixedTrainee={{ id: trainee.id, label: trainee.name ?? "" }} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">{t("noCoach")}</p>
          )}
          <h3 className="mb-2 mt-5 text-sm font-medium">{t("upcoming")}</h3>
          {apptList(upcoming, t("noUpcoming"))}
          <h3 className="mb-2 mt-5 text-sm font-medium">{t("past")}</h3>
          {apptList(past, "—")}
          <Link href={`/admin/calendar${scope.isAdmin && coach ? `?coach=${coach}` : ""}`} className="mt-5 inline-block text-sm text-ember underline underline-offset-4">
            {t("openCalendar")}
          </Link>
        </Card>
      </div>
    </div>
  );
}
