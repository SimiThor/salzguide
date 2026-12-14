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
}: {
  spot: SpotCardData;
  /** Im Raster füllt die Karte ihre Spalte, in einer Reihe hat sie eine feste Breite. */
  grid?: boolean;
  eager?: boolean;
  from: ProGateSurface;
}) {
  const t = useTranslations("Explore");
  const gate = useProGate();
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
      sizeClassName={grid ? "w-full" : "w-[76vw] max-w-[300px] md:w-full md:max-w-none"}
      sizes={grid ? "(min-width: 1280px) 440px, (min-width: 768px) 27vw, 45vw" : "(min-width: 1280px) 440px, (min-width: 768px) 27vw, 76vw"}
    />
  );
  if (spot.locked) {
    return (
      <button
        type="button"
        onClick={() => gate.show({ previewUrl: spot.previewUrl, emoji: spot.emoji, label: t("lockedLabel"), from })}
        className="sg-tap-card block w-full cursor-pointer text-left"
      >
        {card}
      </button>
    );
  }
  return (
    <Link href={`/spot/${spot.slug}`} className="sg-tap-card block w-full text-left">
      {card}
    </Link>
  );
}
