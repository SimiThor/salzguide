"use client";

// Kopf der Regions- und Ideen-Seiten: zurück zu Entdecken und die Saison (dieselbe wie auf der Startliste).

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Season } from "@/lib/season";
import { ChevronLeft } from "@/components/icons";
import SeasonPill from "@/components/SeasonPill";
import { useExploreShell } from "./ExploreShell";

export function ListPageHead() {
  const t = useTranslations("Explore");
  const { season, setSeason } = useExploreShell();
  return (
    <div className="mb-4 flex items-center justify-between gap-2 px-4 md:px-6">
      <Link
        href="/explore"
        className="sg-hit -ml-1 inline-flex items-center gap-1 rounded-full py-1 pr-2 text-[15px] font-medium text-accent"
      >
        <ChevronLeft className="h-4 w-4" />
        {t("backToExplore")}
      </Link>
      <SeasonPill
        season={season}
        onToggle={() => setSeason(season === "summer" ? "winter" : "summer")}
        labels={{
          summer: t("summer"),
          winter: t("winter"),
          switchTo: season === "summer" ? t("switchToWinter") : t("switchToSummer"),
        }}
      />
    </div>
  );
}

export function SeasonEmpty({ text, other, label, show }: { text: string; other: Season; label: string; show: boolean }) {
  const { setSeason } = useExploreShell();
  return (
    <div className="rounded-[22px] bg-white px-5 py-8 text-center ring-1 ring-black/[0.06]">
      <p className="text-[15px] text-ink">{text}</p>
      {show && (
        <button
          type="button"
          onClick={() => setSeason(other)}
          className="mt-4 inline-flex cursor-pointer items-center rounded-full bg-ink px-4 py-2 text-[15px] font-semibold text-white"
        >
          {label}
        </button>
      )}
    </div>
  );
}
