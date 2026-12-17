"use client";

// Die Karte der Entdecken-Seiten samt Spot-Vorschau. Kommt per dynamic() nach (ExploreShell), damit Mapbox nur lädt,
// wenn die Karte wirklich zu sehen ist: ab md immer (rechte Spalte), am Handy erst mit „Karte".
//
// Am Handy liegt über der Karte das bekannte Sheet: eingefahren die Anzahl, hochgezogen ohne Auswahl die Kategorien als
// Reihen zum Wischen, mit Auswahl deren Karten als Raster. Ein Tipp auf eine Karte dort oder auf einen Pin öffnet die Vorschau (SpotSheet), wie auf
// der bisherigen Karte. Ab md öffnet ein Pin die schwebende Vorschau über der Karte (SpotCardDesktop).

import { AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import type { Season } from "@/lib/season";
import { SHEET_PEEK_VAR, useSheetPeek } from "@/lib/sheet-metrics";
import { useViewportHeight } from "@/lib/viewport";
import { useAi } from "@/components/ai/AiProvider";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import MobileSheet, { type Detent } from "@/components/MobileSheet";
import SeasonPill from "@/components/SeasonPill";
import SpotCard from "@/components/SpotCard";
import SpotCardDesktop from "@/components/SpotCardDesktop";
import SpotMap, { type MapMarker } from "@/components/SpotMap";
import SpotSheet, { SPOT_SHEET_PEEK } from "@/components/SpotSheet";
import { useSpotSelection } from "@/components/useSpotSelection";
import type { ExploreSelection } from "./ExploreShell";
import FeedRow from "./FeedRow";
import SecretsTile from "./SecretsTile";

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
  onOpenSearch,
  spotRequest,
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
  /** Suchfeld der Kartenansicht: Karte zu, Suche auf (mit dem Wort, das im Feld stand). */
  onOpenSearch: (q: string) => void;
  spotRequest: { n: number; slug: string };
}) {
  const t = useTranslations("Explore");
  const tc = useTranslations("Common");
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
    dismissing,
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

  // Suche mit genau einem Treffer: dessen Vorschau öffnen (ExploreShell.requestSpot).
  const handledSpot = useRef(spotRequest.n);
  useEffect(() => {
    if (spotRequest.n === handledSpot.current) return;
    handledSpot.current = spotRequest.n;
    openSpot(spotRequest.slug);
  }, [spotRequest, openSpot]);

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
  const searchText = selection?.kind === "search" ? selection.q : "";
  // Was im Suchfeld steht, wenn man aus dem Filter zurück in die Suche geht: das Suchwort bzw. der Kategoriename
  // (ohne Emoji), wie in der App.
  const filterTerm = useMemo(() => {
    if (!selection) return "";
    if (selection.kind === "search") return selection.q;
    if (selection.kind === "list") return "";
    return categories.find((c) => c.key === selection.key && c.season === selection.season)?.title ?? "";
  }, [selection, categories]);
  const selectionKey = !selection ? "all" : selection.kind === "category" ? selection.key : selection.kind === "search" ? `q:${selection.q}` : "list";

  // Im Sheet zuerst die offenen Spots, die Geheimtipps danach: Die Karte zeigt alle, die Liste beginnt nie mit einer
  // Wand aus verschwommenen Bildern.
  const sheetSpots = useMemo(() => [...pinSpots.filter((s) => !s.locked), ...pinSpots.filter((s) => s.locked)], [pinSpots]);

  // Ohne Auswahl nicht alle Spots als eine lange Wand, sondern nach Kategorien in Reihen zum Wischen, wie früher und
  // wie auf der Startseite (Anton 15.12.2026: „schön nach Kategorien sortiert … übersichtlich, ohne Overload“). Je
  // Reihe die offenen Spots in der Reihenfolge der Kategorie; ein Tipp auf den Titel zeigt die ganze Kategorie auf der
  // Karte. Geheimtipps bleiben als Pins auf der Karte, in den Reihen stünden sie nur verschwommen da.
  const rows = useMemo(() => {
    if (selection) return [];
    const onMap = new Set(pinSlugs);
    const list: { key: string; title: string; cat: ExploreSelection | null; spots: ExploreSpot[] }[] = categories
      .filter((c) => c.season === season)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => {
        const spots = c.slugs
          .map((slug) => bySlug.get(slug))
          .filter((sp): sp is ExploreSpot => sp != null && !sp.locked && onMap.has(sp.slug));
        return { key: c.key, title: `${c.emoji ? `${c.emoji} ` : ""}${c.title}`, cat: { kind: "category" as const, key: c.key, season }, spots };
      })
      // Eine Reihe mit nur einem Spot wirkt verloren (Winter, wo für Gäste vieles Geheimtipp ist): Der Spot kommt in
      // die letzte Reihe „Weitere Spots", zusammen mit offenen Spots ohne Kategorie dieser Saison.
      .filter((r) => r.spots.length > 1);
    const inRow = new Set(list.flatMap((r) => r.spots.map((sp) => sp.slug)));
    const left = sheetSpots.filter((sp) => !sp.locked && !inRow.has(sp.slug));
    if (left.length) list.push({ key: "more", title: t("mapMoreSpots"), cat: null, spots: left });
    return list;
  }, [selection, categories, season, pinSlugs, bySlug, sheetSpots, t]);
  const lockedPins = useMemo(() => pinSpots.filter((s) => s.locked), [pinSpots]);

  // Kopf des Sheets. Ohne Auswahl: Anzahl und EIN Saison-Schalter (nie über der Karte, Anton 14.12.2026). Mit Auswahl
  // (Kategorie oder Suche): was gezeigt wird und wie viele. Aufgehoben wird sie EINMAL, im Suchfeld oben („×"), wie in
  // Apple Karten (Anton 17.12.2026, Web und App gleich): kein zweiter Weg im Sheet.
  const clearSelection = useCallback(() => {
    closeSpot();
    onSelect(null);
  }, [closeSpot, onSelect]);
  // Zurück in die Suche, mit dem Begriff im Feld (Tipp aufs Feld, und „‹" wenn der Filter auf der Karte entstand).
  // Der Filter fällt dabei weg: Abbrechen führt auf die Karte ohne Filter (wie in der App).
  const backToSearch = useCallback(() => {
    clearSelection();
    onOpenSearch(filterTerm);
  }, [clearSelection, onOpenSearch, filterTerm]);
  const sheetHeader = selectionTitle != null ? (
    <div data-sg="map-sheet-head" className="mb-3 flex items-center gap-1 px-4">
      <div className="min-w-0 flex-1">
        <p className="text-[17px] font-semibold leading-tight text-ink [overflow-wrap:anywhere]">{selectionTitle}</p>
        {/* Freie Spots und Geheimtipps getrennt gezählt (Anton 17.12.2026): Auf der Karte stehen beide, „1 Spot" bei
            sechs Pins verwirrte. */}
        <p className="mt-0.5 text-[13px] font-medium text-muted">
          {t("resultCount", { count: pinSpots.length - lockedPins.length })}
          {lockedPins.length > 0 && ` · ${t("secretsCount", { count: lockedPins.length })}`}
        </p>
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
          {/* Kopf der Kartenansicht wie in der App (Anton 15.12.2026, „Nur Suchfeld", „einheitlich"): links X zurück
              zur Liste, daneben das Suchfeld, keine Kategorie-Leiste. Mit Filter steht links „‹" statt X (sonst stünden
              zwei × nebeneinander, Anton 17.12.2026, App gleich): zurück, woher der Filter kam, also in die Suche, oder
              über „Karte" gekommen auf die Raster-Seite. Rechts bleibt Platz für die Karten-Knöpfe. */}
          <div className="pointer-events-none absolute left-3 right-14 top-[var(--sg-page-top)] z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={() => (selectionTitle != null && filterFromMap() ? backToSearch() : onCloseMap())}
              aria-label={selectionTitle != null ? tc("back") : t("showList")}
              data-sg="map-list-button"
              className="sg-glass sg-native-tap pointer-events-auto flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink transition-transform active:scale-95"
            >
              {selectionTitle != null ? <ChevronLeft className="h-6 w-6" /> : <CloseGlyph />}
            </button>
            {/* Suchfeld. Steht ein Filter, zeigt es ihn (Kategorie oder Suchwort) mit „×" daneben: × hebt ihn auf,
                die Karte bleibt, wo sie ist. Ein Tipp aufs Feld öffnet die Suche mit dem Begriff; neue Treffer bleiben
                auf der Karte. */}
            <div
              className={`sg-glass pointer-events-auto flex h-11 min-w-0 flex-1 items-center rounded-full ${selectionTitle != null ? "pr-1" : ""}`}
            >
              <button
                type="button"
                onClick={selectionTitle != null ? backToSearch : () => onOpenSearch(searchText)}
                aria-haspopup="dialog"
                data-sg="map-search-field"
                className={`sg-native-tap flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full pl-4 text-left text-[15px] transition active:opacity-60 ${selectionTitle != null ? "pr-1 font-medium text-ink" : "pr-4 text-muted"}`}
              >
                <SearchGlyph />
                <span className="truncate">{selectionTitle || t("searchPlaceholder")}</span>
              </button>
              {selectionTitle != null && (
                <button
                  type="button"
                  onClick={clearSelection}
                  aria-label={t("clearFilter")}
                  data-sg="map-filter-clear"
                  className="sg-hit flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-transform active:scale-90"
                >
                  <ClearGlyph />
                </button>
              )}
            </div>
          </div>
          <MobileSheet hide={previewSpot != null && !dismissing} peek={PEEK} detents={DETENTS} header={sheetHeader} contentKey={`${season}:${pinSlugs.length}:${selectionKey}`}>
            {rows.length > 0 ? (
              <div className="mt-3 space-y-8 pb-[var(--sg-page-bottom)]">
                {rows.map((r, ri) => (
                  <section key={r.key} aria-labelledby={`map-row-${r.key}`}>
                    {r.cat ? (
                      // Titel mit „›" wie im App Store: zeigt die ganze Kategorie auf der Karte.
                      <button
                        type="button"
                        onClick={() => onSelect(r.cat)}
                        className="sg-hit mb-2.5 flex cursor-pointer items-center gap-1 px-4 text-left transition-opacity active:opacity-60"
                      >
                        <h3 id={`map-row-${r.key}`} className="text-[19px] font-bold tracking-tight text-ink">
                          {r.title}
                        </h3>
                        <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted" />
                      </button>
                    ) : (
                      <h3 id={`map-row-${r.key}`} className="mb-2.5 px-4 text-[19px] font-bold tracking-tight text-ink">
                        {r.title}
                      </h3>
                    )}
                    <div data-sg={ri === 0 ? "detent-anchor" : undefined}>
                      <FeedRow>
                        {/* Zwei Karten und der Anfang der dritten: Man sieht, dass es zur Seite weitergeht. */}
                        {r.spots.slice(0, 8).map((sp, i) => (
                          <div key={sp.slug} className="w-[42vw] max-w-[190px]">
                            <SheetCard spot={sp} eager={ri === 0 && i < 3} lockedLabel={t("lockedLabel")} onOpen={openSpot} sizes="42vw" />
                          </div>
                        ))}
                      </FeedRow>
                    </div>
                  </section>
                ))}
                {lockedPins.length > 0 && (
                  <SecretsTile
                    title={t("ideaSecrets", { count: lockedPins.length })}
                    line={t("secretsLine")}
                    lockedLabel={t("lockedLabel")}
                    previews={[lockedPins[0]?.previewUrl ?? null]}
                    pins={[]}
                    from="explore_secrets"
                    variant="row"
                  />
                )}
              </div>
            ) : (
            <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 px-4 pb-[var(--sg-page-bottom)]">
              {sheetSpots.map((s, i) => (
                <div key={s.slug} data-sg={i === 0 ? "detent-anchor" : undefined}>
                  <SheetCard spot={s} eager={i < 4} lockedLabel={t("lockedLabel")} onOpen={openSpot} />
                </div>
              ))}
            </div>
            )}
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
  sizes = "45vw",
}: {
  spot: ExploreSpot;
  eager: boolean;
  lockedLabel: string;
  onOpen: (slug: string) => void;
  sizes?: string;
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
      sizes={sizes}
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

/** Wurde der Filter auf der Karte gesetzt (ExploreShell merkt das im History-Eintrag)? Sonst kam man über „Karte"
 *  von der Raster-Seite, und „‹" führt dorthin zurück. Beim Tipp gelesen, nicht beim Rendern. */
function filterFromMap(): boolean {
  return (window.history.state as { sgSelOnMap?: boolean } | null)?.sgSelOnMap === true;
}

/** Kleines „×" im grauen Kreis, wie das Löschen-Zeichen in iOS-Suchfeldern. */
function ClearGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
      <circle cx="12" cy="12" r="9" fill="currentColor" opacity="0.35" />
      <path d="m9 9 6 6M15 9l-6 6" stroke="white" strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
      <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" strokeLinecap="round" />
    </svg>
  );
}
