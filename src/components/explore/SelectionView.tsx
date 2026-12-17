"use client";

// Liste statt Feed, wenn eine Kategorie (aus Suche oder Karte) oder „alle Treffer" einer Suche gewählt ist.
// Zwei Spalten auf jeder Breite: dieselbe SpotCard wie im Feed, kein zweites Kartenformat.

import { useTranslations } from "next-intl";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import { useProGate } from "@/components/ProGate";
import { ChevronLeft } from "@/components/icons";
import type { ExploreSelection } from "./ExploreShell";
import { MAX_TEASERS, mixTeasers } from "@/lib/explore-feed";
import FeedSpotCard from "./FeedSpotCard";
import SecretsTile from "./SecretsTile";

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
  // Kategorie: wie eine Region (ExploreListPage) zuerst offene Spots, höchstens MAX_TEASERS Geheimtipps dazwischen und nie mehr
  // als offene daneben, der Rest als EINE Kachel am Ende. Vorher kamen sie in der Reihenfolge des Katalogs, und im Winter
  // begannen „Skihütten & Cafés" mit drei verschwommenen Geheimtipps hintereinander (Anton 15.12.2026).
  const isCategory = selection.kind === "category";
  const openSpots = isCategory ? spots.filter((s) => !s.locked) : spots;
  const lockedSpots = isCategory ? spots.filter((s) => s.locked) : [];
  const teaserCount = Math.min(MAX_TEASERS, openSpots.length, lockedSpots.length);
  const grid = isCategory ? mixTeasers(openSpots, lockedSpots.slice(0, teaserCount)) : spots;
  const rest = lockedSpots.slice(teaserCount);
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
      <p className="mb-4 mt-1 text-[13px] font-medium text-muted">
        {/* Freie Spots und Geheimtipps getrennt, wie im Kopf der Karte und in der App (Anton 17.12.2026: „1 Spot · 5
            Geheimtipps"): „6 Spots" versprach sechs offene, zu sehen ist einer. */}
        {selection.kind === "search" && selection.pending
          ? "\u00a0"
          : `${t("resultCount", { count: openSpots.length })}${lockedSpots.length > 0 ? ` · ${t("secretsCount", { count: lockedSpots.length })}` : ""}`}
      </p>
      {selection.kind === "search" && selection.pending && (
        // Geteilter Link mit ?suche=: Die Treffer laden noch. Gerüst in der Form des Rasters, nie ein leerer Moment.
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-4" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <div className="sg-skeleton aspect-[4/3] w-full rounded-[16px]" />
              <div className="sg-skeleton mt-3 h-4 w-2/3 rounded" />
              <div className="sg-skeleton mt-2 h-3 w-5/6 rounded" />
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-4" data-pins={spots.map((s) => s.slug).join(" ")}>
        {grid.map((s, i) => (
          <FeedSpotCard key={s.slug} spot={s} grid eager={i < 4} from={from} />
        ))}
      </div>
      {rest.length > 0 && (
        <div className="-mx-4 mt-8 md:-mx-6">
          <SecretsTile
            title={t("ideaSecrets", { count: rest.length })}
            line={t("secretsLine")}
            lockedLabel={t("lockedLabel")}
            previews={[rest[0]?.previewUrl ?? null]}
            pins={[]}
            from={from}
            gate={{ label: `🤫 ${cat?.title ?? ""}`, subtitle: t("gateHere", { count: lockedSpots.length }) }}
            variant="row"
          />
        </div>
      )}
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
      {spots.length === 0 && locked === 0 && !(selection.kind === "search" && selection.pending) && (
        <p className="text-sm text-muted">{t("empty")}</p>
      )}
    </section>
  );
}
