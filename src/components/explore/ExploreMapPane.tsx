"use client";

// Die Karte der Entdecken-Seiten samt Spot-Vorschau. Kommt per dynamic() nach (ExploreShell), damit Mapbox nur lädt,
// wenn die Karte wirklich zu sehen ist: ab md immer (rechte Spalte), am Handy erst mit „Karte".
//
// Am Handy liegt über der Karte das bekannte Sheet: eingefahren die Anzahl und die Kategorien, hochgezogen die
// Karten zum Durchsehen. Ein Tipp auf eine Karte dort oder auf einen Pin öffnet die Vorschau (SpotSheet), wie auf
// der bisherigen Karte. Ab md öffnet ein Pin die schwebende Vorschau über der Karte (SpotCardDesktop).

import { AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import type { Season } from "@/lib/season";
import { SHEET_PEEK_VAR, useSheetPeek } from "@/lib/sheet-metrics";
import { useViewportHeight } from "@/lib/viewport";
import { useAi } from "@/components/ai/AiProvider";
import { ChevronLeft } from "@/components/icons";
import MobileSheet, { type Detent } from "@/components/MobileSheet";
import SeasonPill from "@/components/SeasonPill";
import SpotCard from "@/components/SpotCard";
import SpotCardDesktop from "@/components/SpotCardDesktop";
import SpotMap, { type MapMarker } from "@/components/SpotMap";
import SpotSheet, { SPOT_SHEET_PEEK } from "@/components/SpotSheet";
import { useSpotSelection } from "@/components/useSpotSelection";
import type { ExploreSelection } from "./ExploreShell";

// Wie auf der bisherigen Karte: mittlere Stufe = erste Kartenreihe ganz im Bild, dann ganz auf.
const DETENTS: Detent[] = [{ fits: '[data-sg="detent-anchor"]', fallback: 0.5 }, 1];
const PEEK = { fits: '[data-sg="map-sheet-head"]', fallback: "calc(64px + var(--sg-nav-h))" };
// Abstand der eingepassten Pins zur Sheet-Kante: halber Pin (18) + Zeile mit Mapbox-Logo und „i" (~26) + Luft.
// Mit 24 lag ein Pin genau auf dem Logo (15.12.2026).
const FIT_GAP = 52;
// Salzburger Land [minLng, minLat, maxLng, maxLat]: Nur Pins darin bestimmen den Start-Ausschnitt.
const LAND_BOX: [number, number, number, number] = [12.05, 46.93, 14.0, 48.06];

export default function ExploreMapPane({
  spots,
  seasonSpots,
  pinSlugs,
  categories,
  season,
  onSeason,
  selection,
  onSelect,
  savedSlugs,
  loggedIn,
  viewKey,
  phoneMap,
  isPhone,
  onCloseMap,
}: {
  spots: ExploreSpot[];
  seasonSpots: ExploreSpot[];
  pinSlugs: string[];
  categories: ExploreCategory[];
  season: Season;
  onSeason: (s: Season) => void;
  selection: ExploreSelection | null;
  onSelect: (s: ExploreSelection | null) => void;
  savedSlugs: string[];
  loggedIn: boolean;
  viewKey: string;
  /** Handy und Karte offen. */
  phoneMap: boolean;
  isPhone: boolean;
  onCloseMap: () => void;
}) {
  const t = useTranslations("Explore");
  const vh = useViewportHeight();
  const narrow = useNarrowMap();
  const sheetPeek = useSheetPeek();
  const { setOverlayOpen } = useAi();
  const [savedSet, setSavedSet] = useState<Set<string>>(() => new Set(savedSlugs));

  const bySlug = useMemo(() => new Map(spots.map((s) => [s.slug, s])), [spots]);
  const pinSpots = useMemo(
    () => pinSlugs.map((s) => bySlug.get(s)).filter((s): s is ExploreSpot => s != null),
    [pinSlugs, bySlug],
  );

  const {
    slug: previewSlug,
    spot: previewSpot,
    open: openSpot,
    close: closeSpot,
    route,
    selectedSlug,
    focusFor,
    closing,
    setClosing,
    setDismissing,
  } = useSpotSelection(seasonSpots);

  // Solange eine Vorschau offen ist, bleiben die Pins stehen: Sonst zöge die Liste darunter sie weg.
  const [frozen, setFrozen] = useState<ExploreSpot[] | null>(null);
  useEffect(() => {
    void Promise.resolve().then(() => setFrozen((cur) => (previewSlug ? (cur ?? pinSpots) : null)));
  }, [previewSlug, pinSpots]);

  const markers = useMemo<MapMarker[]>(
    () =>
      (frozen ?? pinSpots)
        .filter((s) => s.lat != null && s.lng != null)
        .map((s) => ({ slug: s.slug, lat: s.lat as number, lng: s.lng as number, emoji: s.emoji, locked: s.locked, title: s.title })),
    [frozen, pinSpots],
  );

  // Karte am Handy zu: Vorschau mit schliessen, sonst stünde sie beim nächsten Öffnen noch da.
  useEffect(() => {
    if (isPhone && !phoneMap && previewSlug) closeSpot();
  }, [isPhone, phoneMap, previewSlug, closeSpot]);
  // Saison gewechselt: Die Vorschau gehört zur alten.
  useEffect(() => {
    closeSpot();
  }, [season, closeSpot]);

  useEffect(() => {
    setOverlayOpen(!!previewSlug);
    return () => setOverlayOpen(false);
  }, [previewSlug, setOverlayOpen]);

  const handleSavedChange = useCallback((slug: string, saved: boolean) => {
    setSavedSet((prev) => {
      const next = new Set(prev);
      if (saved) next.add(slug);
      else next.delete(slug);
      return next;
    });
  }, []);

  const padding = useMemo(
    () =>
      isPhone
        ? // Seitlich wenig Rand: Am Hochformat bestimmt die Breite den Zoom, und das Land ist breiter als hoch. Mit
          // dem Knopf-Rand rechts startete die Karte im Sommer bei Passau bis Lienz (15.12.2026). Die Knöpfe stehen
          // oben rechts, ein Pin darunter stört nicht.
          { top: 120, right: 20, left: 20, bottom: sheetPeek + FIT_GAP }
        : // Unten mehr Luft: Rechts unten schwebt Toni (ToniLauncher, 56 px + 24 px Rand) über der Karte. Rechts
          // stehen die Knöpfe. Am Tablet ist die Karte schmal (gut 350 px): weniger Rand, sonst zoomt sie bis
          // nach Bayern und Kärnten hinaus.
          narrow
          ? { top: 40, right: 56, left: 24, bottom: 88 }
          : { top: 60, right: 64, left: 60, bottom: 104 },
    [isPhone, sheetPeek, narrow],
  );
  const clusterLabel = useCallback((n: number) => t("secretsCount", { count: n }), [t]);
  const focus = focusFor(isPhone ? 110 : 60, isPhone ? Math.round((vh || 800) * SPOT_SHEET_PEEK) + FIT_GAP : 300);

  const seasonLabels = useMemo(
    () => ({
      summer: t("summer"),
      winter: t("winter"),
      switchTo: season === "summer" ? t("switchToWinter") : t("switchToSummer"),
    }),
    [t, season],
  );

  // Was die Auswahl zeigt, als Titel im Sheet (wie die Kopfzeile einer Seite in der App).
  const selectionTitle = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === "search") return t("searchResultsFor", { q: selection.q });
    if (selection.kind === "list") return selection.title;
    const cat = categories.find((c) => c.key === selection.key && c.season === selection.season);
    return cat ? `${cat.emoji ? `${cat.emoji} ` : ""}${cat.title}` : "";
  }, [selection, categories, t]);
  const selectionKey = !selection ? "all" : selection.kind === "category" ? selection.key : selection.kind === "search" ? `q:${selection.q}` : "list";

  // Im Sheet zuerst die offenen Spots, die Geheimtipps danach: Die Karte zeigt alle, die Liste beginnt nie mit einer
  // Wand aus verschwommenen Bildern.
  const sheetSpots = useMemo(() => [...pinSpots.filter((s) => !s.locked), ...pinSpots.filter((s) => s.locked)], [pinSpots]);

  // Kopf des Sheets. Ohne Auswahl: Anzahl und EIN Saison-Schalter (nie über der Karte, Anton 14.12.2026). Mit Auswahl
  // (Kategorie oder Suche): „‹" und was gezeigt wird, wie eine Seite in der App. Keine Kategorie-Zeile mehr: Kategorien
  // wählt man in der Suche, gewechselt wird über „‹" (Anton 15.12.2026, Web und App gleich, kein falsches „Alle").
  const sheetHeader = selectionTitle != null ? (
    <div data-sg="map-sheet-head" className="mb-3 flex items-center gap-1 pl-2 pr-4">
      <button
        type="button"
        aria-label={t("backToExplore")}
        onClick={() => {
          closeSpot();
          onSelect(null);
        }}
        className="sg-hit flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-accent transition-transform active:scale-95"
      >
        <ChevronLeft className="h-6 w-6" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-[17px] font-semibold leading-tight text-ink [overflow-wrap:anywhere]">{selectionTitle}</p>
        <p className="mt-0.5 text-[13px] font-medium text-muted">{t("resultCount", { count: pinSpots.length })}</p>
      </div>
    </div>
  ) : (
    <div data-sg="map-sheet-head" className="mb-3 flex items-center justify-between gap-3 px-4">
      <p className="text-[13px] font-medium text-muted">{t("resultCount", { count: pinSpots.length })}</p>
      <SeasonPill season={season} onToggle={() => onSeason(season === "summer" ? "winter" : "summer")} labels={seasonLabels} />
    </div>
  );

  return (
    <div className="relative h-full w-full" style={{ "--sg-map-bottom": phoneMap ? `calc(var(${SHEET_PEEK_VAR}) + 10px)` : "12px" } as React.CSSProperties}>
      <SpotMap
        markers={markers}
        onMarkerClick={openSpot}
        padding={padding}
        focus={focus}
        viewKey={viewKey}
        // Quellen-„i" nur am Desktop links neben dem Logo: Dort schwebt rechts unten Toni über der Karte. Am Handy wie
        // immer rechts (Anton 15.12.2026: „vor der Umstellung war das i rechts").
        attributionLeft={!isPhone}
        clusterLocked
        clusterLabel={clusterLabel}
        fitWithin={LAND_BOX}
        selectedSlug={selectedSlug}
        route={route}
        showRouteEnds={false}
        fitRoute={false}
        onMapClick={() => {
          if (!isPhone) {
            closeSpot();
            return;
          }
          setClosing(true);
          setDismissing(true);
        }}
      />

      {phoneMap && (
        <>
          <div className="pointer-events-none absolute inset-x-3 top-[var(--sg-page-top)] z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={onCloseMap}
              className="sg-native-tap pointer-events-auto flex h-11 cursor-pointer items-center gap-2 rounded-full bg-ink pl-3.5 pr-4 text-[15px] font-semibold text-white shadow-[0_6px_18px_-8px_rgba(0,0,0,0.5)] transition-transform active:scale-95"
            >
              <ListGlyph />
              {t("showList")}
            </button>
          </div>
          <MobileSheet hide={previewSpot != null} peek={PEEK} detents={DETENTS} header={sheetHeader} contentKey={`${season}:${pinSlugs.length}:${selectionKey}`}>
            <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 px-4 pb-[var(--sg-page-bottom)]">
              {sheetSpots.map((s, i) => (
                <div key={s.slug} data-sg={i === 0 ? "detent-anchor" : undefined}>
                  <SheetCard spot={s} eager={i < 4} lockedLabel={t("lockedLabel")} onOpen={openSpot} />
                </div>
              ))}
            </div>
          </MobileSheet>
        </>
      )}

      {isPhone
        ? previewSpot && (
            <SpotSheet
              spot={previewSpot}
              closing={closing}
              onDismissStart={() => setDismissing(true)}
              onClose={closeSpot}
              loggedIn={loggedIn}
              saved={savedSet.has(previewSpot.slug)}
              onSavedChange={handleSavedChange}
            />
          )
        : (
            <AnimatePresence>
              {previewSpot && (
                <SpotCardDesktop
                  key={previewSpot.slug}
                  spot={previewSpot}
                  onClose={closeSpot}
                  loggedIn={loggedIn}
                  saved={savedSet.has(previewSpot.slug)}
                  onSavedChange={handleSavedChange}
                  panelOffset
                />
              )}
            </AnimatePresence>
          )}
    </div>
  );
}

// Karte im Handy-Sheet über der Karte: Tipp öffnet die Vorschau (wie ein Pin), Cmd-Klick die Spot-Seite.
function SheetCard({
  spot,
  eager,
  lockedLabel,
  onOpen,
}: {
  spot: ExploreSpot;
  eager: boolean;
  lockedLabel: string;
  onOpen: (slug: string) => void;
}) {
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
      lockedLabel={lockedLabel}
      eager={eager}
      sizeClassName="w-full"
      sizes="45vw"
    />
  );
  if (spot.locked) {
    return (
      <button type="button" onClick={() => onOpen(spot.slug)} className="sg-tap-card block w-full cursor-pointer text-left">
        {card}
      </button>
    );
  }
  return (
    <Link
      href={`/spot/${spot.slug}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onOpen(spot.slug);
      }}
      className="sg-tap-card block w-full cursor-pointer text-left"
    >
      {card}
    </Link>
  );
}

// Tablet (md bis lg): die Karte ist nur die schmale rechte Spalte.
const NARROW_MQ = "(min-width: 768px) and (max-width: 1023px)";
function subscribeNarrow(cb: () => void) {
  const mq = window.matchMedia(NARROW_MQ);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function useNarrowMap() {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_MQ).matches, () => false);
}

function ListGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path d="M8 6h12M8 12h12M8 18h12" strokeLinecap="round" />
      <circle cx="4" cy="6" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="18" r="1" fill="currentColor" />
    </svg>
  );
}
