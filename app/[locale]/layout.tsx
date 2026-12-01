import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { routing, dirFor } from "@/lib/i18n/routing";
import { fontVariables } from "@/lib/fonts";
import { site } from "@/config/site";
import { testAccountsEnabled } from "@/lib/env";
import { getSessionUser } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { WhatsAppButton } from "@/components/layout/WhatsAppButton";
import { TestModeRibbon } from "@/components/layout/TestModeRibbon";
import { Cursor } from "@/components/layout/Cursor";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { SceneProvider } from "@/components/3d/SceneProvider";
import { Toaster } from "@/components/ui/Toaster";
import { CartSync } from "@/features/shop/CartSync";
import { bannersFor } from "@/features/banners/queries";
import { PopupHost, TopBar } from "@/components/banners/SiteBanners";
import { localBusinessJsonLd } from "@/lib/seo";
import { getMedia } from "@/lib/media";
import { getBusiness } from "@/lib/business";
import "../globals.css";
import { optionalRead } from "@/lib/db-status";
import { memo } from "@/lib/memo";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// Render per request. Every page under this layout depends on the session (navbar, test-mode
// ribbon) and on live DB data (⌘K product palette, plans, stock). Static prerendering would bake
// a signed-out shell and build-time data into the HTML, and makes `next build` require a database.
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  themeColor: "#07080A",
  colorScheme: "dark",
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: hasLocale(routing.locales, locale) ? locale : "ar", namespace: "meta" });
  return {
    metadataBase: new URL(site.url),
    title: { default: t("siteTitle"), template: `%s · GRAMS GYM` },
    description: t("siteDescription"),
    alternates: {
      canonical: `/${locale}`,
      languages: { ar: "/ar", en: "/en", "x-default": "/ar" },
    },
    openGraph: {
      type: "website",
      siteName: "GRAMS GYM",
      locale: locale === "en" ? "en_JO" : "ar_JO",
      alternateLocale: locale === "en" ? ["ar_JO"] : ["en_JO"],
      title: t("siteTitle"),
      description: t("siteDescription"),
    },
    twitter: { card: "summary_large_image" },
    icons: { icon: "/icon.svg" },
  };
}

// Product names for the ⌘K search, on every page: cached for a minute.
const palette = memo(60_000, () =>
  db.product.findMany({
    where: { active: true },
    select: { slug: true, nameAr: true, nameEn: true, brand: true },
    take: 100,
    orderBy: { featured: "desc" },
  }),
);

async function paletteProducts() {
  // The shell must render (fast) even if the DB is unreachable.
  return (await optionalRead("search palette", () => palette.get("all"))) ?? [];
}

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const [user, products, t, ta] = await Promise.all([
    getSessionUser().catch(() => null),
    paletteProducts(),
    getTranslations({ locale, namespace: "testMode" }),
    getTranslations({ locale, namespace: "a11y" }),
  ]);
  const tc = await getTranslations({ locale, namespace: "contact" });
  const media = await getMedia();
  const biz = await getBusiness();
  // Announcements: the strip above the header (one) and pop-ups (PopupHost picks per page).
  const [[topBar], popups] = await Promise.all([bannersFor("top_bar", locale, { limit: 1 }), bannersFor("popup", locale, { limit: 10 })]);
  const bodyVars = {
    ...(testAccountsEnabled ? { "--ribbon-h": "28px" } : {}),
    ...(topBar ? { "--topbar-h": "44px" } : {}),
  } as React.CSSProperties;

  return (
    <html lang={locale} dir={dirFor(locale)} className={fontVariables} suppressHydrationWarning>
      <body
        className="bg-bg text-ink"
        style={Object.keys(bodyVars).length ? bodyVars : undefined}
      >
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessJsonLd(locale, biz)).replace(/</g, "\\u003c") }} />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-ember focus:px-4 focus:py-2 focus:text-[#130800]">
          {ta("skip")}
        </a>
        <NextIntlClientProvider>
          <SceneProvider>
            {testAccountsEnabled ? <TestModeRibbon label={t("ribbon")} /> : null}
            {topBar ? <TopBar view={topBar} closeLabel={ta("close")} /> : null}
            <Navbar user={user ? { name: user.name, role: user.role } : null} products={products} logoSrc={media.logo.src} />
            <main id="main" className="relative" style={{ paddingTop: "calc(var(--ribbon-h, 0px) + var(--topbar-h, 0px))" }}>
              {children}
            </main>
            <Footer locale={locale} />
            <WhatsAppButton locale={locale} label={tc("whatsapp")} />
            <CartSync userId={user?.id ?? null} />
            {popups.length ? <PopupHost popups={popups} closeLabel={ta("close")} /> : null}
            <SmoothScroll />
            <Cursor />
            <Toaster />
          </SceneProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
