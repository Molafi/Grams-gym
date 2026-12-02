"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { MessageCircle, RotateCcw, Users } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/primitives";
import { formatMemberNumber } from "@/lib/member-number";
import { broadcastRecipients, type BroadcastAudience, type BroadcastRecipient } from "./broadcast-actions";
import { fillTemplate } from "@/lib/broadcast";
import { AutoSender } from "./AutoSender";

const AUDIENCES: BroadcastAudience[] = ["noPassword", "all", "active", "expiring", "expired"];
const PRESETS = ["login", "renew", "custom"] as const;
const MIN_COOLDOWN = 15;
const DEFAULT_COOLDOWN = 30;

/** `auto`: the WhatsApp Cloud API is set up, so messages can go out automatically. */
export function BroadcastTool({ auto = false }: { auto?: boolean }) {
  const t = useTranslations("admin.broadcast");
  const tc = useTranslations("common");
  const locale = useLocale();

  const [audience, setAudience] = useState<BroadcastAudience>("noPassword");
  const [result, setResult] = useState<{ audience: BroadcastAudience; recipients: BroadcastRecipient[]; noPhone: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [preset, setPreset] = useState<(typeof PRESETS)[number]>("login");
  const [message, setMessage] = useState(() => t.raw("presets.login") as string);
  const [cooldown, setCooldown] = useState(DEFAULT_COOLDOWN);
  const [how, setHow] = useState<"auto" | "manual">(auto ? "auto" : "manual");

  const [index, setIndex] = useState(0);
  const [sent, setSent] = useState<Set<number>>(new Set());
  const [left, setLeft] = useState(0); // cooldown seconds remaining
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const recipients = result?.recipients ?? [];
  const current = recipients[index];
  const done = result !== null && index >= recipients.length;
  const progressKey = result ? `gg-broadcast:${result.audience}` : "";

  // Remember where this audience left off (survives a refresh); written outside render.
  useEffect(() => {
    if (progressKey) localStorage.setItem(progressKey, String(index));
  }, [index, progressKey]);

  function stopTimer() {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }
  useEffect(() => stopTimer, []);

  async function load() {
    setLoading(true);
    try {
      const r = await broadcastRecipients(audience);
      // Resume at the saved position for this audience (set here, not in an effect).
      const saved = Number(localStorage.getItem(`gg-broadcast:${r.audience}`) ?? 0);
      stopTimer();
      setLeft(0);
      setSent(new Set());
      setIndex(Number.isFinite(saved) && saved > 0 && saved <= r.recipients.length ? saved : 0);
      setResult(r);
    } finally {
      setLoading(false);
    }
  }

  function choosePreset(p: (typeof PRESETS)[number]) {
    setPreset(p);
    if (p !== "custom") setMessage((t.raw(`presets.${p}`) as string));
  }

  function waHref(r: BroadcastRecipient) {
    return `https://wa.me/${r.phone}?text=${encodeURIComponent(fillTemplate(message, r))}`;
  }

  // Opening the chat starts the cooldown; "next" unlocks when it reaches 0.
  function opened() {
    if (!current) return;
    setSent((s) => new Set(s).add(current.number));
    stopTimer();
    setLeft(cooldown);
    timer.current = setInterval(() => {
      setLeft((v) => {
        if (v <= 1) stopTimer();
        return Math.max(0, v - 1);
      });
    }, 1000);
  }

  function next() {
    stopTimer();
    setLeft(0);
    setIndex((i) => i + 1);
  }

  function restart() {
    stopTimer();
    setLeft(0);
    setSent(new Set());
    setIndex(0);
  }

  const preview = useMemo(() => (current ? fillTemplate(message, current) : ""), [message, current]);

  return (
    <div className="space-y-6">
      {/* Step 1 — audience */}
      <Card className="p-6">
        <h2 className="display flex items-center gap-2 text-xl">
          <Users className="h-5 w-5 text-ember" aria-hidden /> {t("audienceTitle")}
        </h2>
        <p className="mb-4 mt-1 text-sm text-muted">{t("audienceBody")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[16rem] flex-1">
            <span className="mb-1 block text-xs text-muted">{t("audience")}</span>
            <select
              value={audience}
              onChange={(e) => {
                setAudience(e.target.value as BroadcastAudience);
                setResult(null);
              }}
              className="field"
              data-testid="broadcast-audience"
            >
              {AUDIENCES.map((a) => (
                <option key={a} value={a}>
                  {t(`audiences.${a}`)}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" onClick={load} disabled={loading}>
            {loading ? tc("loading") : t("load")}
          </Button>
        </div>
        {result ? (
          <p className="mt-3 text-sm" data-testid="broadcast-count">
            {t("loaded", { count: result.recipients.length })}
            {result.noPhone > 0 ? <span className="text-muted"> · {t("noPhone", { count: result.noPhone })}</span> : null}
          </p>
        ) : null}
      </Card>

      {/* Step 2 — message */}
      {result ? (
        <Card className="p-6">
          <h2 className="display text-xl">{t("messageTitle")}</h2>
          <div className="mb-3 mt-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => choosePreset(p)}
                className={`rounded-full border px-4 py-1.5 text-sm ${preset === p ? "border-ember text-ink" : "border-hairline text-muted hover:text-ink"}`}
              >
                {t(`presetNames.${p}`)}
              </button>
            ))}
          </div>
          <textarea
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setPreset("custom");
            }}
            rows={5}
            maxLength={900}
            dir="auto"
            className="field w-full"
            data-testid="broadcast-message"
          />
          <p className="mt-2 text-xs text-muted">{t("placeholders", { number: "{number}", name: "{name}", firstName: "{firstName}", daysLeft: "{daysLeft}", site: "{site}" })}</p>
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-hairline pt-4">
            <label>
              <span className="mb-1 block text-xs text-muted">{t("cooldown")}</span>
              <input
                type="number"
                min={MIN_COOLDOWN}
                max={600}
                value={cooldown}
                onChange={(e) => setCooldown(Math.max(MIN_COOLDOWN, Math.min(600, Number(e.target.value) || DEFAULT_COOLDOWN)))}
                className="field !w-28 text-start"
                dir="ltr"
                data-testid="broadcast-cooldown"
              />
            </label>
            <p className="flex-1 text-xs text-muted">{t("cooldownHint", { min: MIN_COOLDOWN })}</p>
          </div>
          <p className="mt-3 rounded-xl border border-warning/40 bg-warning/[.06] px-4 py-3 text-xs text-muted">{t("banNote")}</p>
        </Card>
      ) : null}

      {result && recipients.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="radiogroup" aria-label={t("howLabel")}>
          {(["auto", "manual"] as const).map((h) => (
            <label key={h} className={`cursor-pointer rounded-full border px-4 py-1.5 ${how === h ? "border-ember text-ink" : "border-hairline text-muted"} ${h === "auto" && !auto ? "opacity-50" : ""}`}>
              <input type="radio" name="how" value={h} checked={how === h} disabled={h === "auto" && !auto} onChange={() => setHow(h)} className="sr-only" />
              {t(`how.${h}`)}
            </label>
          ))}
          {!auto ? <span className="text-xs text-muted">{t("autoOff")}</span> : null}
        </div>
      ) : null}

      {result && recipients.length > 0 && how === "auto" ? (
        <AutoSender key={result.audience} audience={result.audience} recipients={recipients} preset={preset} text={message} gap={cooldown} />
      ) : null}

      {/* Step 3 — send, one at a time */}
      {result && recipients.length > 0 && how === "manual" ? (
        <Card className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="display text-xl">{t("sendTitle")}</h2>
            <span className="text-sm text-muted" data-testid="broadcast-progress">
              {t("progress", { done: Math.min(index, recipients.length), total: recipients.length })}
            </span>
          </div>
          <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-ember transition-[width] duration-500" style={{ width: `${(Math.min(index, recipients.length) / recipients.length) * 100}%` }} />
          </div>

          {done ? (
            <div className="space-y-4 py-4 text-center" data-testid="broadcast-done">
              <p className="display text-2xl">{t("allDone", { count: recipients.length })}</p>
              <button type="button" onClick={restart} className={buttonClass("ghost", "sm", "border border-hairline-strong")}>
                <RotateCcw className="h-4 w-4" aria-hidden /> {t("restart")}
              </button>
            </div>
          ) : current ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {current.name ?? "—"} <span className="font-mono text-ember" dir="ltr">{formatMemberNumber(current.number)}</span>
                </p>
                <p className="text-xs text-muted" dir="ltr">+{current.phone}</p>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-hairline bg-white/[.03] p-4 text-sm" dir="auto" data-testid="broadcast-preview">
                {preview}
              </pre>
              <div className="flex flex-wrap items-center gap-3">
                <a href={waHref(current)} target="_blank" rel="noopener noreferrer" onClick={opened} className={buttonClass("primary", "md")} data-testid="broadcast-open">
                  <MessageCircle className="h-4 w-4" aria-hidden /> {t("openWhatsapp")}
                </a>
                <Button type="button" variant="ghost" onClick={next} disabled={left > 0} className="border border-hairline-strong" data-testid="broadcast-next">
                  {left > 0 ? t("waiting", { s: left }) : sent.has(current.number) ? t("next") : t("skip")}
                </Button>
                {index > 0 ? (
                  <button type="button" onClick={restart} className="text-xs text-muted hover:text-ink">
                    <RotateCcw className="inline h-3.5 w-3.5" aria-hidden /> {t("restart")}
                  </button>
                ) : null}
              </div>
              <p className="text-xs text-muted">{t("sendHint")}</p>
            </div>
          ) : null}
        </Card>
      ) : result && recipients.length === 0 ? (
        <Card className="p-6">
          <p className="text-sm text-muted">{t("empty")}</p>
        </Card>
      ) : null}

      <p className="text-xs text-muted" dir={locale === "ar" ? "rtl" : "ltr"}>
        {t("passwordNote")}
      </p>
    </div>
  );
}
