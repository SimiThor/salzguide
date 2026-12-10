"use client";

import { useLocale, useTranslations } from "next-intl";
import { appStoreBadgeSrc, appStoreUrl, trackAppPromo, type AppPromoPlacement } from "@/lib/app-promo";

// Apples offizielles „Laden im App Store"-Badge. Regeln von Apple: nur die Original-Grafik,
// schwarz, nie verändert oder animiert, mindestens 40 px hoch, rundum ein Viertel der Höhe
// Freiraum (wer es einbaut, hält ihn frei), ein Badge je Bildschirm. Nur am iPhone/iPad
// sichtbar (sg-only-ios); am Computer steht an seiner Stelle der QR-Code. Darum auch kein
// Drück-Effekt (scale): „Don't modify, angle, or animate the App Store badge."
export default function AppStoreBadge({
  placement,
  height = 44,
  everywhere = false,
  className = "",
}: {
  placement: AppPromoPlacement;
  height?: number;
  /** Auch am Computer zeigen (öffnet dort Apples Store-Seite), z. B. neben dem QR-Code. */
  everywhere?: boolean;
  className?: string;
}) {
  const locale = useLocale();
  const t = useTranslations("AppPromo");
  return (
    <a
      href={appStoreUrl(placement)}
      onClick={() => trackAppPromo("click", placement, locale)}
      className={`${everywhere ? "" : "sg-only-ios "}inline-block shrink-0 ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- Apples SVG, unverändert */}
      <img src={appStoreBadgeSrc(locale)} alt={t("badgeAlt")} height={height} style={{ height, width: "auto" }} />
    </a>
  );
}
