"use client";

// Liste statt Feed, wenn eine Kategorie (aus Suche oder Karte) oder „alle Treffer" einer Suche gewählt ist.
// Zwei Spalten auf jeder Breite: dieselbe SpotCard wie im Feed, kein zweites Kartenformat.

import { useTranslations } from "next-intl";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import { useProGate } from "@/components/ProGate";
import { ChevronLeft } from "@/components/icons";
import type { ExploreSelection } from "./ExploreShell";
import FeedSpotCard from "./FeedSpotCard";

export default function SelectionView({
  selection,
  slugs,
  bySlug,
  categories,
  onClear,
}: {
  selection: ExploreSelection;
  slugs: string[];
  bySlug: Map<string, ExploreSpot>;
  categories: ExploreCategory[];
  onClear: () => void;
}) {
  const t = useTranslations("Explore");
  const gate = useProGate();
  const spots = slugs.map((s) => bySlug.get(s)).filter((s): s is ExploreSpot => s != null);
  const cat =
    selection.kind === "category"
      ? categories.find((c) => c.key === selection.key && c.season === selection.season)
      : null;
  const title =
    selection.kind === "category"
      ? `${cat?.emoji ? `${cat.emoji} ` : ""}${cat?.title ?? ""}`
      : selection.kind === "list"
        ? selection.title
        : t("searchResultsFor", { q: selection.q });
  const locked = selection.kind === "search" ? selection.lockedCount : 0;
  // Pro-Hinweis-Messpunkt: Suche nur für Suchtreffer, sonst ist es ein Geheimtipp in einer Liste.
  const from = selection.kind === "search" ? "explore_search" : "explore_secrets";

  return (
    <section className="px-4">
      <button
        type="button"
        onClick={onClear}
        className="sg-hit -ml-1 mb-2 inline-flex cursor-pointer items-center gap-1 rounded-full py-1 pr-2 text-[15px] font-medium text-accent"
      >
        <ChevronLeft className="h-4 w-4" />
        {t("backToExplore")}
      </button>
      <h2 className="text-[26px] font-bold leading-tight tracking-tight text-ink">{title}</h2>
      <p className="mb-4 mt-1 text-[13px] font-medium text-muted">{t("resultCount", { count: spots.length })}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-4" data-pins={spots.map((s) => s.slug).join(" ")}>
        {spots.map((s, i) => (
          <FeedSpotCard key={s.slug} spot={s} grid eager={i < 4} from={from} />
        ))}
      </div>
      {locked > 0 && (
        <button
          type="button"
          onClick={() => gate.show({ label: t("lockedLabel"), from: "explore_search" })}
          className="sg-tap-card mt-6 flex w-full cursor-pointer items-center gap-3 rounded-[16px] bg-ink px-4 py-4 text-left text-white"
        >
          <span className="text-2xl" aria-hidden>
            🤫
          </span>
          <span className="min-w-0 flex-1 text-[15px] font-semibold">{t("searchLocked", { count: locked })}</span>
          <span aria-hidden className="text-white/60">
            ›
          </span>
        </button>
      )}
      {spots.length === 0 && locked === 0 && <p className="text-sm text-muted">{t("empty")}</p>}
    </section>
  );
}
