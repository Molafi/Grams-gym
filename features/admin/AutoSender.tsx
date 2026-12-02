"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/primitives";
import { formatMemberNumber } from "@/lib/member-number";
import { fillTemplate, MIN_AUTO_GAP_SECONDS, templateParams } from "@/lib/broadcast";
import { autoSendOne, type BroadcastAudience, type BroadcastRecipient } from "./broadcast-actions";

type Mode = "template" | "text";
type LogLine = { number: number; name: string | null; ok: boolean; detail?: string };

/** Ready-made template settings per preset (the templates to create are in docs/WHATSAPP.md). */
const PRESET_TEMPLATES = {
  login: { template: "gg_login", params: "{firstName}, {number}, {site}" },
  renew: { template: "gg_renew", params: "{firstName}, {daysLeft}, {site}" },
  custom: { template: "", params: "{firstName}" },
} as const;

/**
 * Admin → WhatsApp, automatic: sends to the loaded members one after another through the
 * WhatsApp Cloud API, waiting the chosen gap between messages, while this page stays open.
 * Pausing (or closing the page) keeps the position; a problem that would hit every message
 * (wrong template, daily limit…) stops it.
 */
export function AutoSender({
  audience,
  recipients,
  preset,
  text,
  gap,
}: {
  audience: BroadcastAudience;
  recipients: BroadcastRecipient[];
  preset: keyof typeof PRESET_TEMPLATES;
  /** The message box: sent as plain text in "text" mode. */
  text: string;
  gap: number;
}) {
  const t = useTranslations("admin.broadcast.auto");
  const key = `gg-broadcast-auto:${audience}`;
  const [mode, setMode] = useState<Mode>("template");
  const [template, setTemplate] = useState<string>(PRESET_TEMPLATES[preset].template);
  const [language, setLanguage] = useState("ar");
  const [params, setParams] = useState<string>(PRESET_TEMPLATES[preset].params);
  const [index, setIndex] = useState(() => {
    if (typeof window === "undefined") return 0;
    const v = Number(localStorage.getItem(key) ?? 0);
    return Number.isInteger(v) && v > 0 && v <= recipients.length ? v : 0;
  });
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [log, setLog] = useState<LogLine[]>([]);
  const [counts, setCounts] = useState({ sent: 0, failed: 0 });
  const [stopped, setStopped] = useState("");
  const run = useRef({ on: false, index, timer: null as ReturnType<typeof setTimeout> | null });
  const seconds = Math.max(MIN_AUTO_GAP_SECONDS, gap);

  // A new preset fills in its template settings.
  const [lastPreset, setLastPreset] = useState(preset);
  if (preset !== lastPreset) {
    setLastPreset(preset);
    setTemplate(PRESET_TEMPLATES[preset].template);
    setParams(PRESET_TEMPLATES[preset].params);
  }

  useEffect(() => {
    run.current.index = index;
    localStorage.setItem(key, String(index));
  }, [index, key]);
  useEffect(
    () => () => {
      run.current.on = false;
      if (run.current.timer) clearTimeout(run.current.timer);
    },
    [],
  );

  const settings = { mode, template: template.trim(), language: language.trim(), params, text };
  const settingsOk = mode === "template" ? /^[a-z0-9_]+$/.test(settings.template) && /^[a-z]{2,3}(_[A-Z]{2})?$/.test(settings.language) : text.trim() !== "";

  function stop(reason = "") {
    run.current.on = false;
    if (run.current.timer) clearTimeout(run.current.timer);
    setRunning(false);
    setWaiting(0);
    if (reason) setStopped(reason);
  }

  function countdown(s: number, then: () => void) {
    setWaiting(s);
    if (s <= 0) return then();
    run.current.timer = setTimeout(() => run.current.on && countdown(s - 1, then), 1000);
  }

  async function step() {
    if (!run.current.on) return;
    const i = run.current.index;
    const r = recipients[i];
    if (!r) return stop();
    setWaiting(0);
    const res = await autoSendOne({ memberNumber: r.number, ...settings });
    if (!run.current.on) return;
    if (res.error === "tooFast") return countdown(2, () => void step());
    setLog((l) => [{ number: r.number, name: r.name, ok: Boolean(res.ok), detail: res.detail ?? (res.error ? t(`errors.${res.error}`) : undefined) }, ...l].slice(0, 8));
    setCounts((c) => (res.ok ? { ...c, sent: c.sent + 1 } : { ...c, failed: c.failed + 1 }));
    if (!res.ok && res.stop) return stop(t("stoppedBy", { detail: res.detail ?? (res.error ? t(`errors.${res.error}`) : "") }));
    // Move on only after this one is done, so a refresh never sends anyone twice.
    const next = i + 1;
    run.current.index = next;
    setIndex(next);
    if (next >= recipients.length) return stop();
    countdown(seconds, () => void step());
  }

  function start() {
    if (!settingsOk || running) return;
    setStopped("");
    run.current.on = true;
    setRunning(true);
    void step();
  }

  const current = recipients[index];
  const done = index >= recipients.length;
  const fields = current ? { number: current.number, name: current.name, daysLeft: current.daysLeft } : null;

  return (
    <div data-testid="auto-sender">
      <Card className="space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="display text-xl">{t("title")}</h2>
        <span className="text-sm text-muted" data-testid="auto-progress">
          {t("progress", { done: Math.min(index, recipients.length), total: recipients.length, sent: counts.sent, failed: counts.failed })}
        </span>
      </div>

      <div className="flex flex-wrap gap-2" role="radiogroup">
        {(["template", "text"] as const).map((m) => (
          <label key={m} className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm ${mode === m ? "border-ember text-ink" : "border-hairline text-muted"}`}>
            <input type="radio" name="autoMode" value={m} checked={mode === m} onChange={() => setMode(m)} disabled={running} className="sr-only" />
            {t(`modes.${m}`)}
          </label>
        ))}
      </div>

      {mode === "template" ? (
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <label>
            <span className="mb-1 block text-xs text-muted">{t("template")}</span>
            <input value={template} onChange={(e) => setTemplate(e.target.value.trim().toLowerCase())} disabled={running} className="field font-mono" dir="ltr" placeholder="gg_login" data-testid="auto-template" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-muted">{t("language")}</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={running} className="field" dir="ltr">
              <option value="ar">ar</option>
              <option value="en">en</option>
              <option value="en_US">en_US</option>
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs text-muted">{t("params", { vars: "{{1}}, {{2}}…" })}</span>
            <input value={params} onChange={(e) => setParams(e.target.value)} disabled={running} className="field font-mono" dir="ltr" data-testid="auto-params" />
            <span className="mt-1 block text-xs text-muted">{t("paramsHint", { example: "{firstName}, {number}, {site}" })}</span>
          </label>
        </div>
      ) : (
        <p className="rounded-xl border border-warning/40 bg-warning/[.06] px-4 py-3 text-xs text-muted">{t("textWarning")}</p>
      )}

      {fields && !done ? (
        <div className="rounded-xl border border-hairline bg-white/[.03] p-4 text-sm" data-testid="auto-preview">
          <p className="mb-2 text-xs text-muted">
            {t("next")}: <span className="text-ink">{current?.name ?? "—"}</span>{" "}
            <span className="font-mono text-ember" dir="ltr">
              {current ? formatMemberNumber(current.number) : ""}
            </span>
          </p>
          {mode === "template" ? (
            <ol className="list-inside list-decimal space-y-0.5 font-mono text-xs" dir="ltr">
              {templateParams(params, fields).map((p, i) => (
                <li key={i}>
                  {`{{${i + 1}}}`} = <span dir="auto">{p}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="whitespace-pre-wrap" dir="auto">
              {fillTemplate(text, fields)}
            </p>
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {running ? (
          <Button type="button" variant="ghost" onClick={() => stop()} className="border border-hairline-strong" data-testid="auto-pause">
            <Pause className="h-4 w-4" aria-hidden /> {waiting ? t("pauseWaiting", { s: waiting }) : t("sending")}
          </Button>
        ) : (
          <Button type="button" onClick={start} disabled={!settingsOk || done} data-testid="auto-start">
            <Play className="h-4 w-4" aria-hidden /> {index > 0 && !done ? t("resume") : t("start", { count: recipients.length - index })}
          </Button>
        )}
        {index > 0 && !running ? (
          <button
            type="button"
            onClick={() => {
              setIndex(0);
              setCounts({ sent: 0, failed: 0 });
              setLog([]);
              setStopped("");
            }}
            className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t("restart")}
          </button>
        ) : null}
        <p className="text-xs text-muted">{t("gapNote", { s: seconds })}</p>
      </div>
      {done ? (
        <p className="text-sm text-success" data-testid="auto-done">
          {t("done", { count: recipients.length })}
        </p>
      ) : null}
      {stopped ? (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/[.08] px-4 py-3 text-sm text-danger" data-testid="auto-stopped">
          {stopped}
        </p>
      ) : null}
      {log.length ? (
        <ul className="space-y-1 text-xs" data-testid="auto-log">
          {log.map((l, i) => (
            <li key={`${l.number}-${i}`} className={l.ok ? "text-success" : "text-danger"}>
              {l.ok ? "✓" : "✕"} {l.name ?? "—"} <span dir="ltr">{formatMemberNumber(l.number)}</span>
              {l.detail ? <span className="text-muted"> · {l.detail}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-muted">{t("keepOpen")}</p>
      </Card>
    </div>
  );
}
