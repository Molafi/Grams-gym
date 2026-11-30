import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Dumbbell, MessageCircle, Phone } from "lucide-react";
import { firstParam, type PageProps } from "@/lib/metadata";
import { db } from "@/lib/db";
import { hasRole, requireRole } from "@/lib/auth/guards";
import { urgency } from "@/lib/membership";
import { toE164 } from "@/lib/business";
import { isMembershipActive, remainingFor } from "@/features/billing/membership";
import { INTERVAL_MONTHS } from "@/config/plans";
import { Badge, Card } from "@/components/ui/primitives";
import { DaysLeft } from "@/components/admin/DaysLeft";
import { AddTraineeForm, CoachAccountForm, RemoveTraineeButton } from "@/features/admin/TraineeForms";
import { formatMemberNumber } from "@/lib/member-number";
import { COACH_KEYS, FIRST_COACH, isCoachKey } from "@/lib/coaches";
import { coachKeyFor, getCoachAccounts } from "@/lib/coach-accounts";

export const dynamic = "force-dynamic";

/**
 * Personal-training clients per coach: who they are, how long their membership has left, and
 * one tap to message them. A coach's account (linked by an admin below) opens on their own list.
 * Trainees are the members whose PT coach is this coach (their own choice in Account → PT coach,
 * or added here by the team).
 */
export default async function TraineesPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each admin page checks the role itself; the layout check alone is not an auth boundary.
  const me = await requireRole(locale, "STAFF", `/${locale}/admin/trainees`);
  const sp = await searchParams;
  const accounts = await getCoachAccounts();
  const mine = coachKeyFor(me.memberNumber, accounts);
  const requested = firstParam(sp.coach);
  const coach = isCoachKey(requested) ? requested : (mine ?? FIRST_COACH);
  const isAdmin = hasRole(me, "ADMIN");

  const t = await getTranslations({ locale, namespace: "admin.trainees" });
  const tb = await getTranslations({ locale, namespace: "billing.status" });
  const tco = await getTranslations({ locale, namespace: "coaches" });
  const f = await getFormatter({ locale });
  const coachName = tco(coach);
  const now = new Date();

  const linkedNumber = accounts[coach];
  const [users, linkedUser] = await Promise.all([
    db.user.findMany({
      where: { ptCoach: coach },
      select: {
        id: true,
        name: true,
        memberNumber: true,
        phone: true,
        ptCoachSetAt: true,
        // The active membership is among the newest (imported ones are ordered by start date).
        subscriptions: { include: { plan: true }, orderBy: { createdAt: "desc" }, take: 5 },
      },
      take: 500,
    }),
    linkedNumber ? db.user.findUnique({ where: { memberNumber: linkedNumber }, select: { name: true } }) : null,
  ]);

  const rows = users.map((u) => {
    const sub = u.subscriptions.find((s) => isMembershipActive(s, now)) ?? u.subscriptions[0] ?? null;
    const active = sub ? isMembershipActive(sub, now) : false;
    const rem = sub ? remainingFor(sub, now) : null;
    const level = rem ? urgency(rem) : "expired";
    return { u, sub, active, rem, level, soon: active && (level === "critical" || level === "soon") };
  });
  // Ending soonest first; then frozen or ended (most recent first); then no membership at all.
  const rank = (r: (typeof rows)[number]) => (r.active ? 0 : r.sub ? 1 : 2);
  rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.active ? (a.rem?.days ?? 0) - (b.rem?.days ?? 0) : (b.sub?.endsAt?.getTime() ?? 0) - (a.sub?.endsAt?.getTime() ?? 0)),
  );
  const stats = [
    { key: "total", value: rows.length, tone: "text-ink" },
    { key: "active", value: rows.filter((r) => r.active).length, tone: "text-success" },
    { key: "endingSoon", value: rows.filter((r) => r.soon).length, tone: "text-warning" },
    { key: "inactive", value: rows.filter((r) => !r.active).length, tone: "text-muted" },
  ] as const;

  const waLink = (phone: string, name: string | null, renew: boolean) => {
    const digits = toE164(phone).replace(/^\+/, "");
    const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
    const text = renew ? t("whatsappRenew", { name: first, coach: coachName }) : t("whatsappHello", { name: first, coach: coachName });
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="display text-4xl">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{t("body")}</p>
      </div>

      <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label={t("chooseCoach")}>
        {COACH_KEYS.map((k) => (
          <a
            key={k}
            href={`?coach=${k}`}
            aria-current={k === coach ? "true" : undefined}
            className={`rounded-full border px-4 py-1.5 ${k === coach ? "border-ember text-ink" : "border-hairline text-muted hover:text-ink"}`}
          >
            {tco(k)}
            {k === mine ? <span className="ms-1.5 text-ember">· {t("you")}</span> : null}
          </a>
        ))}
      </div>

      <Card className="p-6">
        <h2 className="display flex items-center gap-2 text-2xl">
          <Dumbbell className="h-5 w-5 text-ember" aria-hidden /> {t("coachTitle", { coach: coachName })}
        </h2>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((s) => (
            <div key={s.key} className="rounded-2xl border border-hairline p-4">
              <dt className="text-xs text-muted">{t(`stats.${s.key}`)}</dt>
              <dd className={`display mt-1 text-3xl tabular ${s.tone}`} data-testid={`trainees-${s.key}`}>
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 border-t border-hairline pt-5">
          <AddTraineeForm key={coach} coach={coach} />
        </div>
        {isAdmin ? (
          <div className="mt-2 border-t border-hairline pt-5">
            <p className="mb-3 text-sm text-muted">
              {linkedNumber
                ? t("accountLinked", { coach: coachName, name: linkedUser?.name ?? "—", number: formatMemberNumber(linkedNumber) })
                : t("accountNone", { coach: coachName })}
            </p>
            <CoachAccountForm key={`${coach}:${linkedNumber ?? ""}`} coach={coach} current={linkedNumber ? formatMemberNumber(linkedNumber) : ""} />
          </div>
        ) : null}
      </Card>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">{t("empty", { coach: coachName })}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table" data-testid="trainees-table">
              <thead>
                <tr>
                  <th>{t("member")}</th>
                  <th>{t("membership")}</th>
                  <th>{t("daysLeft")}</th>
                  <th>{t("since")}</th>
                  <th>{t("contact")}</th>
                  <th>
                    <span className="sr-only">{t("remove")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ u, sub, active, rem, level, soon }) => {
                  const phone = u.phone && u.phone.replace(/\D/g, "").length >= 8 ? u.phone : null;
                  return (
                    <tr key={u.id}>
                      <td>
                        <p className="font-medium">{u.name ?? "—"}</p>
                        <p className="text-xs text-muted" dir="ltr">
                          <span className="font-mono text-ember">{formatMemberNumber(u.memberNumber)}</span>
                          {u.phone ? ` · ${u.phone}` : ""}
                        </p>
                      </td>
                      <td className="whitespace-nowrap">
                        {sub ? <span className={active ? "" : "text-muted"}>{locale === "en" ? sub.plan.nameEn : sub.plan.nameAr}</span> : <span className="text-muted">{t("noMembership")}</span>}
                      </td>
                      <td>
                        {sub?.status === "paused" ? (
                          <Badge tone="navy">{tb("paused")}</Badge>
                        ) : sub && rem ? (
                          <DaysLeft remaining={rem} urgency={level} periodLeft={active ? Math.min(1, rem.days / (INTERVAL_MONTHS[sub.interval] * 30)) : 0} locale={locale} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="tabular whitespace-nowrap text-muted">{u.ptCoachSetAt ? f.dateTime(u.ptCoachSetAt, { dateStyle: "medium" }) : "—"}</td>
                      <td>
                        {phone ? (
                          <div className="flex items-center gap-2">
                            <a
                              href={waLink(phone, u.name, soon || !active)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full border border-success/40 px-3 py-1 text-xs text-success hover:bg-success/10"
                            >
                              <MessageCircle className="h-3.5 w-3.5" aria-hidden /> {t("whatsapp")}
                            </a>
                            <a href={`tel:${toE164(phone)}`} className="inline-flex items-center gap-1.5 rounded-full border border-hairline-strong px-3 py-1 text-xs text-muted hover:text-ink">
                              <Phone className="h-3.5 w-3.5" aria-hidden /> {t("call")}
                            </a>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td>
                        <RemoveTraineeButton userId={u.id} coach={coach} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
