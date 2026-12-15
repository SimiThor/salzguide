"use client";

// Eine Spot-Karte im Entdecken-Feed: freie Spots sind echte Links auf die Spot-Seite (Google folgt ihnen, Cmd-Klick
// öffnet einen Tab), gesperrte sind Knöpfe, die den einen Pro-Hinweis öffnen (ProGate). Ein gesperrter Spot trägt
// nur seine Tarnung „locked-N" und ein unscharfes Vorschaubild, nie Titel oder Foto.

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { SpotCardData } from "@/lib/spots";
import type { ProGateSurface } from "@/lib/pro-gate-track";
import { useProGate } from "@/components/ProGate";
import SpotCard from "@/components/SpotCard";

export default function FeedSpotCard({
  spot,
  grid = false,
  eager = false,
  from,
  gate: context,
}: {
  spot: SpotCardData;
  /** Im Raster füllt die Karte ihre Spalte, in einer Reihe hat sie eine feste Breite. */
  grid?: boolean;
  eager?: boolean;
  from: ProGateSurface;
  /** Ort und Satz für den Pro-Hinweis, wenn die Karte auf einer Region- oder Ideen-Seite steht: „🤫 Tennengau" und
   *  „Hier warten 10 Geheimtipps auf dich." statt des allgemeinen Satzes (Prüfung 15.12.2026). */
  gate?: { label: string; subtitle: string; von?: string };
}) {
  const t = useTranslations("Explore");
  const gate = useProGate();
  // Die Breite trägt der äussere Knopf/Link, nicht erst die Karte darin: In der Reihe am Handy ist er das
  // Flex-Element. Mit w-full war er so breit wie die ganze Reihe und die Karte darin nur 76vw, dazwischen klaffte
  // eine Lücke von über 60 px bis zur nächsten Karte (Anton 14.12.2026).
  const width = grid ? "w-full" : "w-[76vw] max-w-[300px] md:w-full md:max-w-none";
  const card = (
    <SpotCard
      title={spot.title}
      shortDesc={spot.shortDesc}
      emoji={spot.emoji}
      imageUrl={spot.imageUrl}
      imageAiOrigin={spot.imageAiOrigin}
      previewUrl={spot.previewUrl}
      isPro={spot.isPro}
      locked={spot.locked}
      lockedLabel={t("lockedLabel")}
      eager={eager}
      // Reihe am Handy: 76vw (max 300px), ab md steht dieselbe Reihe als Raster in der Listen-Spalte.
      sizeClassName="w-full"
      sizes={grid ? "(min-width: 1280px) 440px, (min-width: 768px) 27vw, 45vw" : "(min-width: 1280px) 440px, (min-width: 768px) 27vw, 76vw"}
    />
  );
  if (spot.locked) {
    return (
      <button
        type="button"
        onClick={() => gate.show({
          previewUrl: spot.previewUrl,
          emoji: spot.emoji,
          label: context?.label ?? t("lockedLabel"),
          subtitle: context?.subtitle,
          von: context?.von,
          from,
        })}
        // Oben bündig zur offenen Karte daneben hält button.sg-tap-card in globals.css, für alle Karten-Knöpfe.
        className={`sg-tap-card block cursor-pointer text-left ${width}`}
      >
        {card}
      </button>
    );
  }
  return (
    <Link href={`/spot/${spot.slug}`} className={`sg-tap-card block text-left ${width}`}>
      {card}
    </Link>
  );
}
