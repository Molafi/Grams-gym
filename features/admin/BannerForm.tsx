"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ImagePlus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/primitives";
import { BannerCard } from "@/components/banners/BannerCard";
import {
  BANNER_AUDIENCES,
  BANNER_IMAGE_LAYOUTS,
  BANNER_PAGES,
  BANNER_PLACEMENTS,
  BANNER_SHAPES,
  BANNER_SIZES,
  BANNER_THEMES,
  bannerColors,
  contrastRatio,
  POPUP_FREQUENCIES,
  POPUP_POSITIONS,
  type BannerAudience,
  type BannerPlacement,
  type BannerStyle,
  type BannerView,
} from "@/lib/banners";
import { saveBanner, type BannerFormState } from "@/features/banners/actions";

export type BannerFormData = {
  id?: string;
  placement: BannerPlacement;
  audience: BannerAudience;
  pages: string[];
  style: BannerStyle;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  linkUrl: string;
  imageDesktopUrl: string;
  imageMobileUrl: string;
  /** datetime-local values, Amman time. */
  startsAt: string;
  endsAt: string;
  active: boolean;
  dismissible: boolean;
  sortOrder: number;
};

const swatch = { ember: "#FF7D09", dark: "#14171D", light: "#FFFFFF", custom: "conic-gradient(#ff7d09, #2a5c8f, #25d366, #ff7d09)" } as const;

/** Small segmented choice (radio buttons that look like pills). */
function Choice<T extends string>({ name, value, options, label, onChange }: { name: string; value: T; options: readonly T[]; label: (o: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((o) => (
        <label key={o} className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-sm transition-colors ${value === o ? "border-ember text-ink" : "border-hairline text-muted hover:text-ink"}`}>
          <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} className="sr-only" />
          {label(o)}
        </label>
      ))}
    </div>
  );
}

function ImageField({ name, label, value, onChange }: { name: string; label: string; value: string; onChange: (v: string) => void }) {
  const t = useTranslations("admin.banners");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function upload(file: File) {
    setBusy(true);
    setFailed(false);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/admin/banner-image", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as { url?: string };
      if (!res.ok || !json.url) throw new Error("upload");
      onChange(json.url);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <input type="hidden" name={name} value={value} />
      <div className="flex flex-wrap items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- a small admin thumbnail of the uploaded file
          <img src={value} alt="" className="h-14 w-24 rounded-lg border border-hairline object-cover" />
        ) : null}
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-hairline-strong px-4 py-2 text-sm text-muted hover:text-ink">
          <ImagePlus className="h-4 w-4" aria-hidden /> {busy ? t("uploading") : t("upload")}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            className="sr-only"
            disabled={busy}
            data-testid={`upload-${name}`}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
        </label>
        {value ? (
          <button type="button" onClick={() => onChange("")} className="inline-flex items-center gap-1 text-xs text-muted hover:text-danger">
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("removeImage")}
          </button>
        ) : null}
      </div>
      {failed ? <p className="mt-1 text-xs text-danger">{t("errors.upload")}</p> : null}
    </div>
  );
}

/** A mock screen with the pop-up where it will open. */
function PopupPreview({ view, closeLabel }: { view: BannerView; closeLabel: string }) {
  const p = view.style.position;
  const box = {
    center: "inset-0 flex items-center justify-center bg-black/50 p-4",
    bottom_end: "bottom-3 end-3 flex justify-end",
    bottom_start: "bottom-3 start-3 flex justify-start",
    top: "inset-x-0 top-0",
    bottom: "inset-x-0 bottom-0",
  }[p];
  const w = p === "top" || p === "bottom" ? "w-full" : { sm: "w-[55%]", md: "w-[70%]", lg: "w-[92%]" }[view.style.size];
  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-hairline bg-[radial-gradient(90%_70%_at_50%_20%,#1c2029,#07080a)]">
      <div className="absolute inset-x-4 top-4 space-y-2 opacity-30">
        <div className="h-3 w-1/3 rounded bg-white/40" />
        <div className="h-8 w-2/3 rounded bg-white/30" />
        <div className="h-3 w-1/2 rounded bg-white/20" />
      </div>
      <div className={`absolute ${box}`}>
        <div className={`${w} origin-center scale-[0.8]`}>
          <BannerCard view={p === "top" || p === "bottom" ? { ...view, style: { ...view.style, shape: "square" } } : view} closeLabel={closeLabel} onClose={() => {}} preview />
        </div>
      </div>
    </div>
  );
}

export function BannerForm({ initial }: { initial: BannerFormData }) {
  const t = useTranslations("admin.banners");
  const ta = useTranslations("a11y");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<BannerFormState, FormData>(saveBanner, {});
  const [d, setD] = useState<BannerFormData>(initial);
  const [previewLang, setPreviewLang] = useState<"ar" | "en">(locale === "en" ? "en" : "ar");
  const set = <K extends keyof BannerFormData>(k: K, v: BannerFormData[K]) => setD((x) => ({ ...x, [k]: v }));
  const setStyle = <K extends keyof BannerStyle>(k: K, v: BannerStyle[K]) => setD((x) => ({ ...x, style: { ...x.style, [k]: v } }));
  const bad = (f: string) => (state.fields?.includes(f) ? "border-danger" : "");
  const isPopup = d.placement === "popup";
  const isBar = d.placement === "top_bar";
  const colors = bannerColors(d.style);
  const lowContrast = d.style.theme === "custom" && contrastRatio(colors.bg, colors.fg) < 4.5;

  const en = previewLang === "en";
  const view: BannerView = {
    id: d.id ?? "preview",
    placement: d.placement,
    title: (en ? d.titleEn : d.titleAr) || t("previewTitle"),
    body: (en ? d.bodyEn : d.bodyAr) || null,
    cta: (en ? d.ctaLabelEn : d.ctaLabelAr) || null,
    href: d.linkUrl ? "#" : null,
    imageDesktopUrl: d.imageDesktopUrl || null,
    imageMobileUrl: d.imageMobileUrl || null,
    dismissible: d.dismissible,
    pages: d.pages,
    style: d.style,
  };

  const text = (name: keyof BannerFormData, max: number, area = false, dir: "rtl" | "ltr" = "rtl") => (
    <label className="block">
      <span className="mb-1 block text-xs text-muted">{t(`fields.${name}` as "fields.titleAr")}</span>
      {area ? (
        <textarea name={name} value={String(d[name])} onChange={(e) => set(name, e.target.value as never)} maxLength={max} rows={3} dir={dir} className={`field w-full ${bad(name)}`} />
      ) : (
        <input name={name} value={String(d[name])} onChange={(e) => set(name, e.target.value as never)} maxLength={max} dir={dir} className={`field ${bad(name)}`} autoComplete="off" />
      )}
    </label>
  );

  return (
    <form action={action} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]" data-testid="banner-form">
      <input type="hidden" name="locale" value={locale} />
      {d.id ? <input type="hidden" name="id" value={d.id} /> : null}
      <div className="min-w-0 space-y-6">
        <Card className="space-y-5 p-6">
          <h2 className="display text-xl">{t("whereTitle")}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {BANNER_PLACEMENTS.map((p) => (
              <label key={p} className={`cursor-pointer rounded-xl border p-3 text-sm transition-colors ${d.placement === p ? "border-ember bg-ember/[.06]" : "border-hairline hover:border-hairline-strong"}`}>
                <input
                  type="radio"
                  name="placement"
                  value={p}
                  checked={d.placement === p}
                  onChange={() => setD((x) => ({ ...x, placement: p, ...(p === "account" && x.audience === "everyone" ? { audience: "members" as const } : {}) }))}
                  className="sr-only"
                />
                <span className="font-medium">{t(`placements.${p}`)}</span>
              </label>
            ))}
          </div>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">{t("fields.audience")}</span>
            <select name="audience" value={d.audience} onChange={(e) => set("audience", e.target.value as BannerAudience)} className="field">
              {BANNER_AUDIENCES.map((a) => (
                <option key={a} value={a}>
                  {t(`audiences.${a}`)}
                </option>
              ))}
            </select>
          </label>
        </Card>

        <Card className="space-y-4 p-6">
          <h2 className="display text-xl">{t("textTitle")}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-4">
              {text("titleAr", 120)}
              {text("bodyAr", 300, true)}
              {text("ctaLabelAr", 40)}
            </div>
            <div className="space-y-4">
              {text("titleEn", 120, false, "ltr")}
              {text("bodyEn", 300, true, "ltr")}
              {text("ctaLabelEn", 40, false, "ltr")}
            </div>
          </div>
          {text("linkUrl", 500, false, "ltr")}
          <p className="text-xs text-muted">{t("textHint")}</p>
        </Card>

        {isBar ? null : (
          <Card className="space-y-4 p-6">
            <h2 className="display text-xl">{t("imageTitle")}</h2>
            <ImageField name="imageDesktopUrl" label={t("fields.image")} value={d.imageDesktopUrl} onChange={(v) => set("imageDesktopUrl", v)} />
            <ImageField name="imageMobileUrl" label={t("fields.imageMobile")} value={d.imageMobileUrl} onChange={(v) => set("imageMobileUrl", v)} />
            {state.fields?.includes("imageDesktopUrl") ? <p className="text-xs text-danger">{t("errors.posterImage")}</p> : null}
          </Card>
        )}
        {isBar ? (
          <>
            <input type="hidden" name="imageDesktopUrl" value={d.imageDesktopUrl} />
            <input type="hidden" name="imageMobileUrl" value={d.imageMobileUrl} />
          </>
        ) : null}

        <Card className="space-y-5 p-6">
          <h2 className="display text-xl">{t("lookTitle")}</h2>
          <div>
            <span className="mb-2 block text-xs text-muted">{t("fields.theme")}</span>
            <div className="flex flex-wrap gap-3" role="radiogroup">
              {BANNER_THEMES.map((th) => (
                <label key={th} className={`flex cursor-pointer items-center gap-2 rounded-full border py-1.5 pe-4 ps-1.5 text-sm ${d.style.theme === th ? "border-ember text-ink" : "border-hairline text-muted"}`}>
                  <input type="radio" name="theme" value={th} checked={d.style.theme === th} onChange={() => setStyle("theme", th)} className="sr-only" />
                  <span className="h-6 w-6 rounded-full border border-white/20" style={{ background: swatch[th] }} aria-hidden />
                  {t(`themes.${th}`)}
                </label>
              ))}
            </div>
          </div>
          <div className={`flex flex-wrap items-end gap-4 ${d.style.theme === "custom" ? "" : "hidden"}`}>
            <label>
              <span className="mb-1 block text-xs text-muted">{t("fields.bg")}</span>
              <input type="color" name="bg" value={d.style.bg} onChange={(e) => setStyle("bg", e.target.value.toUpperCase())} className="h-10 w-16 cursor-pointer rounded-lg border border-hairline bg-transparent" />
            </label>
            <label>
              <span className="mb-1 block text-xs text-muted">{t("fields.fg")}</span>
              <input type="color" name="fg" value={d.style.fg} onChange={(e) => setStyle("fg", e.target.value.toUpperCase())} className="h-10 w-16 cursor-pointer rounded-lg border border-hairline bg-transparent" />
            </label>
            {lowContrast ? <p className="text-xs text-warning">{t("lowContrast")}</p> : null}
          </div>
          <div>
            <span className="mb-2 block text-xs text-muted">{t("fields.shape")}</span>
            <Choice name="shape" value={d.style.shape} options={BANNER_SHAPES} label={(o) => t(`shapes.${o}`)} onChange={(v) => setStyle("shape", v)} />
          </div>
          {isBar ? (
            <input type="hidden" name="imageLayout" value={d.style.imageLayout} />
          ) : (
            <div>
              <span className="mb-2 block text-xs text-muted">{t("fields.imageLayout")}</span>
              <Choice name="imageLayout" value={d.style.imageLayout} options={BANNER_IMAGE_LAYOUTS} label={(o) => t(`imageLayouts.${o}`)} onChange={(v) => setStyle("imageLayout", v)} />
            </div>
          )}
        </Card>

        {isPopup ? (
          <div data-testid="popup-settings">
          <Card className="space-y-5 p-6">
            <h2 className="display text-xl">{t("popupTitle")}</h2>
            <div>
              <span className="mb-2 block text-xs text-muted">{t("fields.position")}</span>
              <Choice name="position" value={d.style.position} options={POPUP_POSITIONS} label={(o) => t(`positions.${o}`)} onChange={(v) => setStyle("position", v)} />
            </div>
            <div>
              <span className="mb-2 block text-xs text-muted">{t("fields.size")}</span>
              <Choice name="size" value={d.style.size} options={BANNER_SIZES} label={(o) => t(`sizes.${o}`)} onChange={(v) => setStyle("size", v)} />
            </div>
            <div className="flex flex-wrap items-end gap-6">
              <div>
                <span className="mb-2 block text-xs text-muted">{t("fields.frequency")}</span>
                <Choice name="frequency" value={d.style.frequency} options={POPUP_FREQUENCIES} label={(o) => t(`frequencies.${o}`)} onChange={(v) => setStyle("frequency", v)} />
              </div>
              <label>
                <span className="mb-1 block text-xs text-muted">{t("fields.delay")}</span>
                <input type="number" name="delaySeconds" min={0} max={60} value={d.style.delaySeconds} onChange={(e) => setStyle("delaySeconds", Math.max(0, Math.min(60, Number(e.target.value) || 0)))} className="field !w-24 text-start" dir="ltr" />
              </label>
            </div>
            <div>
              <span className="mb-2 block text-xs text-muted">{t("fields.pages")}</span>
              <div className="flex flex-wrap gap-2">
                {BANNER_PAGES.map((p) => (
                  <label key={p} className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-sm ${d.pages.includes(p) ? "border-ember text-ink" : "border-hairline text-muted"}`}>
                    <input
                      type="checkbox"
                      name="pages"
                      value={p}
                      checked={d.pages.includes(p)}
                      onChange={(e) => set("pages", e.target.checked ? [...d.pages, p] : d.pages.filter((x) => x !== p))}
                      className="sr-only"
                    />
                    {t(`pageNames.${p}`)}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{d.pages.length === 0 ? t("allPages") : t("somePages", { count: d.pages.length })}</p>
            </div>
          </Card>
          </div>
        ) : (
          <>
            {(["position", "size", "frequency"] as const).map((k) => (
              <input key={k} type="hidden" name={k} value={d.style[k]} />
            ))}
            <input type="hidden" name="delaySeconds" value={d.style.delaySeconds} />
          </>
        )}

        <Card className="space-y-4 p-6">
          <h2 className="display text-xl">{t("whenTitle")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              <span className="mb-1 block text-xs text-muted">{t("fields.startsAt")}</span>
              <input type="datetime-local" name="startsAt" value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} className={`field text-start ${bad("startsAt")}`} dir="ltr" />
            </label>
            <label>
              <span className="mb-1 block text-xs text-muted">{t("fields.endsAt")}</span>
              <input type="datetime-local" name="endsAt" value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} className={`field text-start ${bad("endsAt")}`} dir="ltr" />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="active" checked={d.active} onChange={(e) => set("active", e.target.checked)} className="accent-[#ff7d09]" /> {t("fields.active")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="dismissible" checked={d.dismissible} onChange={(e) => set("dismissible", e.target.checked)} className="accent-[#ff7d09]" /> {t("fields.dismissible")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              {t("fields.sortOrder")}
              <input type="number" name="sortOrder" min={0} max={10000} value={d.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value) || 0)} className="field !w-20 text-start" dir="ltr" />
            </label>
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={pending} data-testid="banner-save">
            <Save className="h-4 w-4" aria-hidden /> {pending ? tc("loading") : t("save")}
          </Button>
          {state.error ? (
            <p role="alert" className="text-sm text-danger">
              {t(`errors.${state.error}`)} {state.fields?.length ? <span className="text-muted">({t("textHint")})</span> : null}
            </p>
          ) : null}
        </div>
      </div>

      <aside className="xl:sticky xl:top-28 xl:self-start">
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="display text-lg">{t("previewTitleLabel")}</h2>
            <div className="flex gap-1 text-xs">
              {(["ar", "en"] as const).map((l) => (
                <button key={l} type="button" onClick={() => setPreviewLang(l)} className={`rounded-full border px-3 py-1 ${previewLang === l ? "border-ember text-ink" : "border-hairline text-muted"}`}>
                  {l === "ar" ? "العربية" : "English"}
                </button>
              ))}
            </div>
          </div>
          <div dir={en ? "ltr" : "rtl"} data-testid="banner-preview">
            {isPopup ? (
              <PopupPreview view={view} closeLabel={ta("close")} />
            ) : isBar ? (
              <div className="flex items-center justify-center gap-3 rounded-xl px-4 py-2.5 text-sm" style={{ background: colors.bg, color: colors.fg }}>
                <span className="truncate">
                  <span className="font-semibold">{view.title}</span>
                  {view.body ? <span className="opacity-80"> · {view.body}</span> : null}
                </span>
                {view.cta && view.href ? (
                  <span className="shrink-0 rounded-full px-3 py-1 text-xs font-medium" style={{ background: colors.btnBg, color: colors.btnFg }}>
                    {view.cta}
                  </span>
                ) : null}
              </div>
            ) : (
              <BannerCard view={view} closeLabel={ta("close")} onClose={d.dismissible ? () => {} : undefined} preview />
            )}
          </div>
          <p className="text-xs text-muted">{t("previewHint")}</p>
        </Card>
      </aside>
    </form>
  );
}
