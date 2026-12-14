"use client";

// Entdecken neu (Web): die Hülle um Liste und Karte. Eine Seite für alle Breiten, das Layout steht in CSS:
//
// - Handy: die Liste steht im normalen Seitenfluss (scrollt wie jede Seite). „Karte" legt die Karte als Ebene
//   darüber (?ansicht=karte, Zurück schliesst sie wieder). Die Karte lädt erst, wenn sie zum ersten Mal sichtbar
//   wird: Wer nur durch die Liste blättert, lädt kein Mapbox.
// - Ab md (Tablet, Laptop, grosser Bildschirm): Liste links, Karte rechts, immer beide sichtbar (wie Airbnb).
//   Die Pins folgen den Karten, die gerade im Bild stehen ([data-pins] im Feed).
//
// Die Saison wählt der Besucher. Der Server liefert BEIDE Saisonen aus, CSS blendet die andere aus
// (data-season, globals.css „ENTDECKEN"). So steht schon im ersten Bild das Richtige da, ohne Umbau.
//
// Diese Datei ist bewusst leicht: Karte, Spot-Vorschau und Handy-Sheet liegen in ExploreMapPane und kommen
// per dynamic() nach.

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import { naturalSeason, readStoredSeason, writeStoredSeason, type Season } from "@/lib/season";
import SelectionView from "./SelectionView";

const ExploreMapPane = dynamic(() => import("./ExploreMapPane"), { ssr: false });

/** Was statt des Feeds in der Liste steht: eine Kategorie aus Suche/Karte oder alle Treffer einer Suche. */
export type ExploreSelection =
  | { kind: "category"; key: string; season: Season }
  | { kind: "search"; q: string; slugs: string[]; lockedCount: number }
  /** Eine Reihe ohne eigene Seite ganz zeigen (z. B. Deine Geheimtipps am Handy). */
  | { kind: "list"; title: string; slugs: string[] };

type ShellValue = {
  season: Season;
  setSeason: (s: Season) => void;
  selection: ExploreSelection | null;
  select: (s: ExploreSelection | null) => void;
  openMap: () => void;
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
  /** Kamera-Gedächtnis der Karte (lib/map-view-memory.ts), je Seite eigen. */
  viewKey: string;
  children: ReactNode;
}) {
  const t = useTranslations("Explore");
  const [season, setSeasonState] = useState<Season>(naturalSeason);
  const [selection, setSelection] = useState<ExploreSelection | null>(null);
  const isPhone = usePhone();

  // Gespeicherte Saison nach dem ersten Bild übernehmen (wie bisher auf der Karte, lib/season.ts).
  useEffect(() => {
    void Promise.resolve().then(() => {
      const s = readStoredSeason();
      if (s) setSeasonState(s);
    });
  }, []);

  const setSeason = useCallback((s: Season) => {
    setSeasonState(s);
    writeStoredSeason(s);
    // Eine Kategorie gehört zu ihrer Saison; eine Suche bleibt stehen.
    setSelection((cur) => (cur?.kind === "category" && cur.season !== s ? null : cur));
  }, []);

  // ── Karte am Handy: ?ansicht=karte ──────────────────────────────────────────────────────────
  const params = useSearchParams();
  const pathname = usePathname();
  const mapView = params.get("ansicht") === "karte";
  // Haben WIR die Karte geöffnet (dann ist Zurück der Weg zurück), oder kam jemand direkt mit dem Link? Der Merker
  // steht zusätzlich im History-Eintrag: Wer von der Karte auf einen Spot geht und per Zurück wiederkommt, hat eine
  // frisch geladene Seite (Ref leer), der Listen-Eintrag liegt aber noch davor.
  const pushedRef = useRef(false);
  const openMap = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("ansicht", "karte");
    window.history.pushState({ sgMap: true }, "", url);
    pushedRef.current = true;
  }, []);
  const closeMap = useCallback(() => {
    const state = window.history.state as { sgMap?: unknown } | null;
    if (pushedRef.current || state?.sgMap === true) {
      pushedRef.current = false;
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("ansicht");
    window.history.replaceState(null, "", url);
  }, []);
  // Wer per Browser-Zurück die Karte verlässt, hat den Eintrag schon verlassen.
  useEffect(() => {
    if (!mapView) pushedRef.current = false;
  }, [mapView, pathname]);

  const select = useCallback(
    (s: ExploreSelection | null) => {
      setSelection(s);
      if (s?.kind === "category" && s.season !== season) {
        setSeasonState(s.season);
        writeStoredSeason(s.season);
      }
      // Neue Auswahl: oben anfangen, sonst stünde man mitten in einer anderen Liste.
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [season],
  );

  // ── Pins folgen der Liste (ab md) ──────────────────────────────────────────────────────────
  const feedRef = useRef<HTMLDivElement>(null);
  const [tracked, setTracked] = useState<string[]>([]);
  useEffect(() => {
    const root = feedRef.current;
    if (!root) return;
    const visible = new Map<Element, string[]>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      const set = new Set<string>();
      for (const slugs of visible.values()) for (const s of slugs) set.add(s);
      const next = [...set].sort();
      setTracked((cur) => (cur.length === next.length && cur.every((s, i) => s === next[i]) ? cur : next));
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const pins = (e.target as HTMLElement).dataset.pins?.split(" ").filter(Boolean) ?? [];
          if (e.isIntersecting && pins.length) visible.set(e.target, pins);
          else visible.delete(e.target);
        }
        if (timer) clearTimeout(timer);
        // Kurz warten: Beim schnellen Scrollen soll die Karte nicht bei jeder Reihe neu einpassen.
        timer = setTimeout(flush, 250);
      },
      { rootMargin: "-15% 0px -25% 0px" },
    );
    root.querySelectorAll("[data-pins]").forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const seasonSpots = useMemo(() => spots.filter((s) => s.seasons.includes(season)), [spots, season]);
  const bySlug = useMemo(() => new Map(spots.map((s) => [s.slug, s])), [spots]);

  const selectionSlugs = useMemo(() => {
    if (!selection) return null;
    if (selection.kind !== "category") return selection.slugs;
    const cat = categories.find((c) => c.key === selection.key && c.season === selection.season);
    return cat ? cat.slugs : [];
  }, [selection, categories]);

  // Welche Spots die Karte zeigt: Auswahl > (Desktop) was in der Liste im Bild steht > Seite > ganze Saison.
  const pinSlugs = useMemo(() => {
    if (selectionSlugs) return selectionSlugs;
    const scope = scopeSlugs?.filter((s) => bySlug.get(s)?.seasons.includes(season));
    if (!isPhone && tracked.length) return tracked;
    if (scope?.length) return scope;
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

  const value = useMemo<ShellValue>(
    () => ({ season, setSeason, selection, select, openMap }),
    [season, setSeason, selection, select, openMap],
  );

  const showMap = mapView && isPhone;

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
            />
          )}
        </div>

        {/* „Karte", nur am Handy und nur in der Liste. Schwebt über der Tab-Leiste. Zurück zur Liste geht es auf der
            Karte oben (ExploreMapPane), damit hier nichts über dem hochgezogenen Sheet schwebt. */}
        {!showMap && (
          <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--sg-nav-h)+16px)] z-[31] flex justify-center md:hidden">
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
