import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { alternatesFor, BASE_META_OTHER, ogFor } from "@/lib/metadata";
import { IPHONE_LINK_SOURCES, appStoreUrl } from "@/lib/app-promo";
import AppIcon from "@/components/app/AppIcon";
import AppStoreBadge from "@/components/app/AppStoreBadge";
import AppQrCard from "@/components/app/AppQrCard";
import { CTA_PRIMARY } from "@/components/landing/cta";

// Der Kurzlink salzguide.com/iphone für Videos, Bio, Flyer und Mails (/app ist für die Seiten
// in der App vergeben, lib/routes.ts). Am iPhone/iPad geht es sofort weiter in den App Store,
// am Computer steht der QR-Code, auf anderen Handys ein ehrlicher Satz und der Weg zur Karte.
//
// Die Quelle kommt als ?c=qr|bio|video|mail|flyer und wird zur Apple-Kampagne (lib/app-promo.ts,
// appCampaign). Der Sprung passiert im Browser, damit die Seite vorberechnet bleibt: Das
// Startskript im <head> hat data-sg-os schon gesetzt, wenn das Skript unten läuft.

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "AppPromo" });
  return {
    title: t("pageTitle"),
    description: t("endText"),
    alternates: alternatesFor(locale, "/iphone"),
    // Ohne Apples App-Banner: Diese Seite IST der Hinweis.
    other: { ...BASE_META_OTHER },
    ...ogFor({ locale, path: "/iphone", title: t("pageTitle"), description: t("endText") }),
  };
}

export default async function IphonePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AppPromo" });

  const targets: Record<string, string> = { "": appStoreUrl("link") };
  for (const s of IPHONE_LINK_SOURCES) targets[s] = appStoreUrl("link", s);
  const jump = `(function(){try{if(document.documentElement.getAttribute("data-sg-os")!=="ios")return;var m=${JSON.stringify(
    targets,
  )};var c=new URLSearchParams(location.search).get("c")||"";location.replace(Object.prototype.hasOwnProperty.call(m,c)?m[c]:m[""])}catch(e){}})()`;

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col items-center px-6 pt-[calc(var(--sg-page-top)+2.5rem)] text-center md:pt-24">
      <script dangerouslySetInnerHTML={{ __html: jump }} />
      <AppIcon size={112} />
      <h1 className="mt-7 text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-[40px]">
        {t("pageTitle")}
      </h1>
      <p className="mt-2 max-w-[32ch] text-balance text-[17px] text-muted">{t("endText")}</p>

      {/* iPhone: Falls der Sprung nicht klappt (Inhaltsblocker), bleibt das Badge. */}
      <AppStoreBadge placement="link" height={48} className="mt-8" />
      <AppQrCard placement="link" className="mt-10" />

      {/* Weder iPhone noch Computer: nichts versprechen, was man nicht laden kann. */}
      <div className="sg-only-other mt-8 flex flex-col items-center">
        <p className="max-w-[34ch] text-balance text-[15px] text-muted">{t("otherPhones")}</p>
        <Link href="/explore" className={`mt-6 inline-block w-full max-w-[320px] ${CTA_PRIMARY}`}>
          {t("toMap")}
        </Link>
      </div>
    </div>
  );
}
