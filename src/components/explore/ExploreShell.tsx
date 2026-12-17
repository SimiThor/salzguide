"use client";

// Entdecken neu (Web): die Hülle um Liste und Karte. Eine Seite für alle Breiten, das Layout steht in CSS:
//
// - Handy: die Liste steht im normalen Seitenfluss (scrollt wie jede Seite). „Karte" legt die Karte als Ebene
//   darüber (?ansicht=karte, Zurück schliesst sie wieder). Die Karte lädt erst, wenn sie zum ersten Mal sichtbar
//   wird: Wer nur durch die Liste blättert, lädt kein Mapbox.
// - Ab md (Tablet, Laptop, grosser Bildschirm): Liste links, Karte rechts, immer beide sichtbar (wie Airbnb).
//   Die Pins folgen den Karten, die gerade im Bild stehen ([data-pins] im Feed).
// - Eine Auswahl (Kategorie aus der Suche, alle Treffer einer Suche, eine ganze Reihe) steht in der Adresse
//   (?kategorie=, ?suche=, ?liste=): Browser-Zurück und „‹" führen gleich zurück, ein geteilter Link öffnet dieselbe
//   Ansicht. Die Suche bleibt, wo sie geöffnet wurde (Anton 17.12.2026, Web und App gleich): Aus der Liste zeigt eine
//   Kategorie ihre Raster-Seite, auf der Karte bleibt die Karte stehen und zeigt nur noch die Treffer. Was gefiltert
//   ist, steht dann im Suchfeld der Karte, mit „×" zum Aufheben.
//
// Die Saison wählt der Besucher. Der Server liefert BEIDE Saisonen aus, CSS blendet die andere aus
// (data-season, globals.css „ENTDECKEN"). Welche zu sehen ist, weiss der Server schon (Cookie, initialSeason):
// So steht im ersten Bild die richtige, nichts springt nach dem Laden um.
//
// Diese Datei ist bewusst leicht: Karte, Spot-Vorschau und Handy-Sheet liegen in ExploreMapPane und kommen
// per dynamic() nach.

import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import { readSeasonChoice, writeStoredSeason, type Season } from "@/lib/season";
import { trackExploreInterest } from "@/lib/explore-interest-track";
import SelectionView from "./SelectionView";

/** Die Auswahl in der Adresse. Werte sind Schlüssel bzw. der Suchtext, nie Slugs (die stehen im History-Eintrag). */
const SEL_PARAMS = ["kategorie", "suche", "liste"] as const;
/** sgSelOnMap: Die Auswahl wurde auf der Karte gesetzt. „×" führt dann per Zurück auf die Karte ohne Filter. */
type HistoryState = { sgSel?: ExploreSelection | null; sgSelPushed?: boolean; sgSelOnMap?: boolean } | null;

function selectionUrl(sel: ExploreSelection | null): URL {
  const url = new URL(window.location.href);
  for (const p of SEL_PARAMS) url.searchParams.delete(p);
  if (sel?.kind === "category") url.searchParams.set("kategorie", sel.key);
  else if (sel?.kind === "search") url.searchParams.set("suche", sel.q);
  else if (sel?.kind === "list") url.searchParams.set("liste", "1");
  return url;
}
/**
 * Nur UNSERE Felder des History-Eintrags. Nie den ganzen window.history.state weiterreichen: Darin stehen Nexts eigene
 * Felder (__NA, Baum der Seite), und mit ihnen übernimmt Next die Adresse nicht (useSearchParams bliebe alt, Zurück
 * stellte eine falsche Seite her). Next ergänzt seine Felder selbst.
 */
type OwnState = NonNullable<HistoryState> & { sgMap?: boolean; sgMapFrom?: string };
function ownState(extra: OwnState): OwnState {
  const cur = (window.history.state ?? {}) as OwnState;
  return { sgSel: cur.sgSel, sgSelPushed: cur.sgSelPushed, sgSelOnMap: cur.sgSelOnMap, sgMap: cur.sgMap, sgMapFrom: cur.sgMapFrom, ...extra };
}
const selectionId = (sel: ExploreSelection | null) =>
  !sel ? "" : sel.kind === "category" ? `c:${sel.season}:${sel.key}` : sel.kind === "search" ? `s:${sel.q}:${sel.pending ? 1 : 0}` : `l:${sel.title}`;

const ExploreMapPane = dynamic(() => import("./ExploreMapPane"), { ssr: false });

/** Was statt des Feeds in der Liste steht: eine Kategorie aus Suche/Karte oder alle Treffer einer Suche. */
export type ExploreSelection =
  | { kind: "category"; key: string; season: Season }
  /** pending: aus der Adresse wiederhergestellt (?suche=), die Treffer laden noch. */
  | { kind: "search"; q: string; slugs: string[]; lockedCount: number; pending?: boolean }
  /** Eine Reihe ohne eigene Seite ganz zeigen (z. B. Deine Geheimtipps am Handy). */
  | { kind: "list"; title: string; slugs: string[] };

/** Auswahl aus der Adresse. Rein, also auch beim Server-Render: Ein geteilter Link (?kategorie=, ?suche=) zeigt so
 *  schon im ersten Bild die Kategorie bzw. das Gerüst der Suche, statt kurz die Startseite (Review 15.12.2026).
 *  ?liste= hängt an Spots aus dem History-Eintrag und ist darum erst im Browser lesbar (fromHistory). */
function selectionFromUrl(
  get: (k: string) => string | null,
  categories: ExploreCategory[],
  season: Season,
  fromHistory: HistoryState | null,
): ExploreSelection | null {
  const kat = get("kategorie");
  if (kat) {
    const cat =
      categories.find((c) => c.key === kat && c.season === season && c.slugs.length > 0) ??
      categories.find((c) => c.key === kat && c.slugs.length > 0);
    return cat ? { kind: "category", key: cat.key, season: cat.season as Season } : null;
  }
  const q = get("suche");
  if (q) {
    const kept = fromHistory?.sgSel;
    return kept?.kind === "search" && kept.q === q ? kept : { kind: "search", q, slugs: [], lockedCount: 0, pending: true };
  }
  if (get("liste")) {
    const kept = fromHistory?.sgSel;
    return kept?.kind === "list" ? kept : null;
  }
  return null;
}

type ShellValue = {
  season: Season;
  setSeason: (s: Season) => void;
  selection: ExploreSelection | null;
  select: (s: ExploreSelection | null) => void;
  openMap: () => void;
  /** Suche öffnen, von aussen (Suchfeld der Kartenansicht). `n` zählt hoch, damit jeder Tipp ankommt. */
  searchRequest: { n: number; q: string };
  requestSearch: (q: string) => void;
  /** Die Karte liegt am Handy offen: Die Suche öffnet über ihr, Treffer bleiben auf der Karte. */
  onMap: boolean;
  /** Einen Spot auf der Karte als Vorschau öffnen (Suche mit genau einem Treffer). `n` zählt hoch wie bei der Suche. */
  spotRequest: { n: number; slug: string };
  requestSpot: (slug: string) => void;
};

const Ctx = createContext<ShellValue | null>(null);

export function useExploreShell(): ShellValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useExploreShell nur innerhalb von <ExploreShell>");
  return v;
}

// Nur für Logik (welche Pins, welche Vorschau), nie fürs Layout: Das entscheidet CSS.
const PHONE_MQ = "(max-width: 767px)";
function subscribePhone(cb: () => void) {
  const mq = window.matchMedia(PHONE_MQ);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const usePhone = () =>
  useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_MQ).matches,
    () => true,
  );

export default function ExploreShell({
  spots,
  categories,
  savedSlugs,
  loggedIn,
  scopeSlugs,
  initialSeason,
  viewKey,
  children,
}: {
  /** Katalog des Betrachters (beide Saisonen). Für Gäste stehen Geheimtipps nur als „locked-N" darin. */
  spots: ExploreSpot[];
  categories: ExploreCategory[];
  savedSlugs: string[];
  loggedIn: boolean;
  /** Regions- und Ideen-Seiten: Diese Spots zeigt die Karte, solange nichts anderes im Bild ist. */
  scopeSlugs?: string[];
  /** Die Saison fürs erste Bild, vom Server (Cookie oder Datum, list-page-data.ts initialSeason). */
  initialSeason: Season;
  /** Kamera-Gedächtnis der Karte (lib/map-view-memory.ts), je Seite eigen. */
  viewKey: string;
  children: ReactNode;
}) {
  const t = useTranslations("Explore");
  const locale = useLocale();
  const params = useSearchParams();
  // Erstes Bild schon mit der Auswahl aus der Adresse; eine Kategorie der anderen Saison bringt ihre Saison mit.
  const [initialSelection] = useState(() => selectionFromUrl((k) => params.get(k), categories, initialSeason, null));
  const [season, setSeasonState] = useState<Season>(
    initialSelection?.kind === "category" ? initialSelection.season : initialSeason,
  );
  const [selection, setSelection] = useState<ExploreSelection | null>(initialSelection);
  const isPhone = usePhone();
  // Hat der Link die Saison gewechselt, merken wie jede andere Wahl (Cookie), sonst stünde nach „‹" und Neuladen
  // wieder die alte Saison da.
  useEffect(() => {
    if (initialSelection?.kind === "category" && initialSelection.season !== initialSeason) {
      writeStoredSeason(initialSelection.season);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim ersten Bild
  }, []);

  // Nur noch für Wahlen von vor dem Cookie (localStorage): einmal übernehmen und als Cookie merken, danach
  // kennt der Server sie. Sonst ist hier nichts zu tun, die Saison stimmt schon im ersten Bild.
  useEffect(() => {
    const s = readSeasonChoice();
    // Ein Kategorie-Link bringt seine Saison mit, die alte Wahl tritt dann zurück.
    if (s && s !== initialSeason && initialSelection?.kind !== "category") {
      void Promise.resolve().then(() => {
        setSeasonState(s);
        writeStoredSeason(s);
      });
    }
  }, [initialSeason, initialSelection]);

  const bySlug = useMemo(() => new Map(spots.map((s) => [s.slug, s])), [spots]);
  const selectionRef = useRef<ExploreSelection | null>(null);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);
  const setSeason = useCallback((s: Season) => {
    setSeasonState(s);
    writeStoredSeason(s);
    // Interesse zählen (lib/explore-interest-track.ts): nur der Wechsel durch den Gast, nicht das erste Bild.
    trackExploreInterest("season", s, locale, s);
    // Eine Kategorie gehört zu ihrer Saison; eine Suche bleibt stehen.
    const cur = selectionRef.current;
    if (cur?.kind === "category" && cur.season !== s) {
      setSelection(null);
      window.history.replaceState(ownState({ sgSel: null }), "", selectionUrl(null));
    }
  }, [locale]);

  // ── Karte am Handy: ?ansicht=karte ──────────────────────────────────────────────────────────
  const pathname = usePathname();
  const mapView = params.get("ansicht") === "karte";
  // Haben WIR die Karte geöffnet (dann ist Zurück der Weg zurück), oder kam jemand direkt mit dem Link? Der Merker
  // steht zusätzlich im History-Eintrag: Wer von der Karte auf einen Spot geht und per Zurück wiederkommt, hat eine
  // frisch geladene Seite (Ref leer), der Listen-Eintrag liegt aber noch davor.
  const pushedRef = useRef(false);
  const openMap = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("ansicht", "karte");
    // Die Auswahl (mit den Treffern einer Suche) reist mit: Zurück von der Karte braucht sie nicht neu zu laden.
    // sgMapFrom: welche Auswahl beim Öffnen galt. Wird auf der Karte geleert („‹"), führt „Liste" nicht per Zurück auf
    // den alten Eintrag (dort stünde die Auswahl wieder), sondern bleibt auf diesem.
    window.history.pushState(
      { sgMap: true, sgSel: (window.history.state as HistoryState)?.sgSel ?? null, sgMapFrom: selectionId(selectionRef.current) },
      "",
      url,
    );
    pushedRef.current = true;
  }, []);
  const closeMap = useCallback(() => {
    const state = window.history.state as { sgMap?: unknown; sgMapFrom?: string } | null;
    const sameSelection = (state?.sgMapFrom ?? "") === selectionId(selectionRef.current);
    if ((pushedRef.current || state?.sgMap === true) && sameSelection) {
      pushedRef.current = false;
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("ansicht");
    window.history.replaceState(ownState({ sgMap: undefined }), "", url);
  }, []);
  // Wer per Browser-Zurück die Karte verlässt, hat den Eintrag schon verlassen.
  useEffect(() => {
    if (!mapView) pushedRef.current = false;
  }, [mapView, pathname]);

  // Auswahl setzen = Adresse ändern. Eine neue Auswahl ist ein neuer History-Eintrag (Zurück führt zur Startseite);
  // ein Wechsel innerhalb einer Auswahl ersetzt ihn. „‹" (null) geht per Zurück, wenn WIR den Eintrag angelegt haben,
  // sonst (geteilter Link, Karte offen) wird die Adresse nur bereinigt.
  const select = useCallback(
    (s: ExploreSelection | null) => {
      const state = (window.history.state ?? {}) as NonNullable<HistoryState>;
      setSelection(s);
      // Interesse zählen: eine angetippte Kategorie (nicht die aus einem geteilten Link oder per Zurück).
      if (s?.kind === "category") trackExploreInterest("category", s.key, locale, s.season);
      if (s?.kind === "category" && s.season !== season) {
        setSeasonState(s.season);
        writeStoredSeason(s.season);
      }
      const onMap = mapView && isPhone;
      if (s) {
        const url = selectionUrl(s);
        if (state.sgSel) window.history.replaceState(ownState({ sgSel: s }), "", url);
        else window.history.pushState({ sgSel: s, sgSelPushed: true, sgSelOnMap: onMap || undefined }, "", url);
      } else if (state.sgSelPushed && (!onMap || state.sgSelOnMap)) {
        // Auf der Karte gesetzt und auf der Karte aufgehoben: Der Eintrag davor ist die Karte ohne Filter.
        window.history.back();
      } else {
        window.history.replaceState(ownState({ sgSel: null, sgSelPushed: undefined }), "", selectionUrl(null));
      }
      // Neue Auswahl: oben anfangen, sonst stünde man mitten in einer anderen Liste.
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [season, mapView, isPhone, locale],
  );

  // Adresse -> Auswahl: beim Laden (geteilter Link) und bei Browser-Zurück/-Vor. Die Treffer einer Suche liegen im
  // History-Eintrag; fehlen sie (frisch geöffneter Link), fragt die Suche sie neu an.
  const katParam = params.get("kategorie");
  const searchParam = params.get("suche");
  const listParam = params.get("liste");
  useEffect(() => {
    const next = selectionFromUrl(
      (k) => (k === "kategorie" ? katParam : k === "suche" ? searchParam : k === "liste" ? listParam : null),
      categories,
      season,
      window.history.state as HistoryState,
    );
    void Promise.resolve().then(() => {
      setSelection((cur) => (selectionId(cur) === selectionId(next) ? cur : next));
      if (next?.kind === "category" && next.season !== season) {
        setSeasonState(next.season);
        writeStoredSeason(next.season);
      }
    });
    // Unbekannter Schlüssel oder eine Reihe ohne ihre Spots (neu geladen): Adresse bereinigen statt leerer Liste.
    if (!next && (katParam || listParam)) window.history.replaceState(ownState({ sgSel: null }), "", selectionUrl(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur die Adresse löst aus, nicht Saison oder Katalog
  }, [katParam, searchParam, listParam]);

  // Wiederhergestellte Suche: Treffer nachladen, dann im History-Eintrag merken (Zurück lädt nicht erneut).
  const pendingQ = selection?.kind === "search" && selection.pending ? selection.q : null;
  useEffect(() => {
    if (!pendingQ) return;
    const ctrl = new AbortController();
    const url = `/api/explore/search?${new URLSearchParams({ q: pendingQ, season, lang: locale })}`;
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ spots?: { slug: string }[]; lockedCount?: number }>) : null))
      .catch(() => null)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        const done: ExploreSelection = {
          kind: "search",
          q: pendingQ,
          slugs: (res?.spots ?? []).map((h) => h.slug).filter((slug) => bySlug.has(slug)),
          lockedCount: res?.lockedCount ?? 0,
        };
        setSelection((cur) => (cur?.kind === "search" && cur.q === pendingQ ? done : cur));
        window.history.replaceState(ownState({ sgSel: done }), "", window.location.href);
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- einmal je wiederhergestellter Suche
  }, [pendingQ]);

  // ── Pins folgen der Liste (ab md) ──────────────────────────────────────────────────────────
  // Gemessen wird, welche [data-pins] gerade im mittleren Band des Fensters stehen (15 % von oben bis 25 % von
  // unten). Sofort vor dem ersten Bild und bei jedem Saison- oder Auswahl-Wechsel (Layout-Effekt: die Karte bekommt
  // gleich die richtigen Pins, nie erst alle und dann wenige), beim Scrollen mit kurzer Ruhepause, damit die Karte
  // nicht bei jeder Reihe neu einpasst. Ausgeblendetes (andere Saison, display:none) hat keine Fläche und zählt nicht.
  const feedRef = useRef<HTMLDivElement>(null);
  const [tracked, setTracked] = useState<string[] | null>(null);
  const measurePins = useCallback(() => {
    const root = feedRef.current;
    if (!root) return;
    const vh = window.innerHeight;
    const top = vh * 0.15;
    const bottom = vh * 0.75;
    const set = new Set<string>();
    root.querySelectorAll<HTMLElement>("[data-pins]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height === 0 || r.bottom <= top || r.top >= bottom) return;
      for (const slug of el.dataset.pins?.split(" ") ?? []) if (slug) set.add(slug);
    });
    const next = [...set].sort();
    setTracked((cur) => (cur && cur.length === next.length && cur.every((s, i) => s === next[i]) ? cur : next));
  }, []);
  useLayoutEffect(() => {
    measurePins();
  }, [measurePins, season, selection]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(measurePins, 220);
    };
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      if (timer) clearTimeout(timer);
    };
  }, [measurePins]);

  const seasonSpots = useMemo(() => spots.filter((s) => s.seasons.includes(season)), [spots, season]);

  const selectionSlugs = useMemo(() => {
    if (!selection) return null;
    if (selection.kind !== "category") return selection.slugs;
    const cat = categories.find((c) => c.key === selection.key && c.season === selection.season);
    return cat ? cat.slugs : [];
  }, [selection, categories]);

  // Welche Spots die Karte zeigt: Auswahl > (Desktop) was in der Liste im Bild steht > Seite > ganze Saison.
  // Immer nur Spots der gewählten Saison: Auch eine Liste, die gerade umschaltet, bringt keinen fremden Pin mit.
  const pinSlugs = useMemo(() => {
    const inSeason = (slugs: string[]) => slugs.filter((s) => bySlug.get(s)?.seasons.includes(season));
    if (selectionSlugs) return selectionSlugs;
    const fromList = !isPhone && tracked ? inSeason(tracked) : [];
    if (fromList.length) return fromList;
    // Regions- und Ideen-Seite: nur ihre Spots, auch wenn es in dieser Saison keine gibt. Sonst stünden auf
    // „Pinzgau, noch keine Tipps" die Pins des ganzen Landes.
    if (scopeSlugs) return inSeason(scopeSlugs);
    return seasonSpots.map((s) => s.slug);
  }, [selectionSlugs, scopeSlugs, bySlug, season, isPhone, tracked, seasonSpots]);

  // ── Karte erst laden, wenn ihr Platz sichtbar ist ──────────────────────────────────────────
  const mapBoxRef = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    const el = mapBoxRef.current;
    if (!el || mapReady) return;
    const check = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setMapReady(true);
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    check();
    return () => ro.disconnect();
  }, [mapReady]);

  // Suchfeld der Kartenansicht: Die Suche legt sich über die Karte, die Karte bleibt darunter stehen. Eine gewählte
  // Kategorie oder „Alle zeigen" filtert dann die Pins, statt zur Liste zu wechseln (Anton 17.12.2026: „je nachdem,
  // wo man sich gerade befindet"). Abbrechen führt auf die Karte zurück, nicht auf die Startseite.
  const [searchRequest, setSearchRequest] = useState({ n: 0, q: "" });
  const requestSearch = useCallback((q: string) => {
    setSearchRequest((r) => ({ n: r.n + 1, q }));
  }, []);

  // Genau ein Treffer und Suchen gedrückt: gleich die Vorschau dieses Spots auf der Karte, ohne Filter-Zwischenstufe
  // „· 1 Spot" (Anton 17.12.2026, wie Apple Karten, App gleich).
  const [spotRequest, setSpotRequest] = useState({ n: 0, slug: "" });
  const requestSpot = useCallback((slug: string) => {
    setSpotRequest((r) => ({ n: r.n + 1, slug }));
  }, []);

  const showMap = mapView && isPhone;

  const value = useMemo<ShellValue>(
    () => ({ season, setSeason, selection, select, openMap, searchRequest, requestSearch, onMap: showMap, spotRequest, requestSpot }),
    [season, setSeason, selection, select, openMap, searchRequest, requestSearch, showMap, spotRequest, requestSpot],
  );

  return (
    <Ctx.Provider value={value}>
      <div
        data-season={season}
        data-view={showMap ? "map" : "list"}
        className="sg-explore group/explore md:grid md:grid-cols-[var(--sg-explore-list)_minmax(0,1fr)]"
      >
        {/* Liste. Bewusst ohne eigenen Stapel-Kontext (kein isolate, kein z-index): Die Suche legt sich am Handy
            als Fläche über Kopf- und Tab-Leiste und braucht dafür die oberste Ebene der Seite. */}
        <div ref={feedRef} className="relative min-w-0 pb-6 pt-[var(--sg-page-top)] md:pt-6">
          {selection && (
            <SelectionView
              selection={selection}
              slugs={selectionSlugs ?? []}
              bySlug={bySlug}
              categories={categories}
              onClear={() => select(null)}
            />
          )}
          <div className={selection ? "hidden" : undefined}>{children}</div>
        </div>

        {/* Karte. Handy: unsichtbar, bis ?ansicht=karte sie als Ebene über die Liste legt (z-30: unter
            Kopf- und Tab-Leiste, z-40/z-50). Ab md: rechte Spalte, klebt unter dem Kopf. */}
        <div
          ref={mapBoxRef}
          className="hidden group-data-[view=map]/explore:fixed group-data-[view=map]/explore:inset-0 group-data-[view=map]/explore:z-[30] group-data-[view=map]/explore:block md:sticky md:top-[var(--sg-header-h)] md:z-auto md:block md:h-[calc(100svh-var(--sg-header-h))] md:border-l md:border-black/5"
        >
          {/* Dieselbe Ladefläche wie im Lade-Gerüst (ExploreSkeleton), ohne Schimmer: Bis die Karte ihr eigenes
              Ladebild zeigt (MapLoading), steht hier ohne Lücke dasselbe Raster, kein leerer Moment dazwischen. Sie
              bleibt unter der fertigen Karte liegen, darum bewusst ohne Animation (die liefe sonst unsichtbar weiter). */}
          <div aria-hidden className="sg-map-loading absolute inset-0" />
          {mapReady && (
            <ExploreMapPane
              spots={spots}
              seasonSpots={seasonSpots}
              pinSlugs={pinSlugs}
              categories={categories}
              season={season}
              onSeason={setSeason}
              selection={selection}
              onSelect={select}
              savedSlugs={savedSlugs}
              loggedIn={loggedIn}
              viewKey={viewKey}
              phoneMap={showMap}
              isPhone={isPhone}
              onCloseMap={closeMap}
              onOpenSearch={requestSearch}
              spotRequest={spotRequest}
            />
          )}
        </div>

        {/* „Karte", nur am Handy und nur in der Liste. Schwebt über der Tab-Leiste. Zurück zur Liste geht es auf der
            Karte oben (ExploreMapPane), damit hier nichts über dem hochgezogenen Sheet schwebt. */}
        {!showMap && (
          <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--sg-nav-h)+12px)] z-[31] flex justify-center md:hidden">
            <button
              type="button"
              onClick={openMap}
              className="pointer-events-auto flex h-11 cursor-pointer items-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,0.55)] transition-transform active:scale-95"
            >
              <MapGlyph />
              {t("showMap")}
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

function MapGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden>
      <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Z" strokeLinejoin="round" />
      <path d="M9 4v14M15 6v14" />
    </svg>
  );
}
