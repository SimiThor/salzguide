"use client";

// Kopf der Entdecken-Seite: Suchfeld und Saison. Die Suche öffnet am Handy als ganze Fläche (wie in der App), ab md
// als Feld mit Ergebnissen direkt darunter in der Listen-Spalte.
//
// Start (noch nichts getippt): eine wischbare Reihe runder Kategorie-Symbole, darunter die letzten drei Suchen (nur in
// diesem Browser, localStorage, nie am Server). Ab zwei Zeichen fragt sie nach einer kurzen Tipp-Pause /api/explore/search (eigene
// Grenze je IP). Ergebnisse in Gruppen, je höchstens 3, zusammen höchstens 8 Zeilen; „Alle zeigen" legt alle Spots
// als Liste (und auf die Karte). Gesperrte Treffer kommen nur als Zahl und führen zum Pro-Hinweis.

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@/i18n/navigation";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import { searchCacheKey, searchWordKey, type EventsPage, type ExploreSearchResult, type SearchEventHit } from "@/lib/explore-home-shape";
import { SEARCH_SETTLE_MS, trackExploreInterest } from "@/lib/explore-interest-track";
import { eventDaySpan, type EventItem } from "@/lib/events-format";
import { bcp47 } from "@/i18n/locales";
import { useProGate } from "@/components/ProGate";
import { useAi } from "@/components/ai/AiProvider";
import SeasonPill from "@/components/SeasonPill";
import ScrollStrip from "@/components/ScrollStrip";
import SmoothImage from "@/components/SmoothImage";
import FeedSpotCard from "./FeedSpotCard";
import { useExploreShell } from "./ExploreShell";
import type { Season } from "@/lib/season";

export type SearchLink = { key: string; name: string; href: string; emoji?: string };

const RECENT_KEY = "sg-explore-recent";
const MAX_ROWS = 8;
const PER_GROUP = 3;
/** Vorschläge in der leeren Suche: 3 bis 4, damit sie nie zur zweiten Startseite werden. */
const START_SPOTS = 4;
/** Wandern zuerst (Anton 15.12.2026): die leichte Wanderung vor allen anderen. */
const START_FIRST_CATEGORY = "hike-ez";

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
function pushRecent(q: string) {
  try {
    const next = [q, ...readRecent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // privater Modus o. Ä.: dann eben ohne Verlauf
  }
}

type State =
  | { status: "idle" }
  | { status: "loading"; q: string }
  | { status: "done"; q: string; result: ExploreSearchResult }
  | { status: "offline"; q: string };

export default function ExploreHead({
  spots,
  categories,
  regions,
  ideas,
  firstVisit,
}: {
  spots: ExploreSpot[];
  categories: ExploreCategory[];
  /** Regionen und Ideen der Startseite dieses Betrachters, je Saison (nur die mit Kachel). */
  regions: Record<"summer" | "winter", SearchLink[]>;
  ideas: Record<"summer" | "winter", SearchLink[]>;
  /** Die Reihe „Für deinen ersten Besuch" je Saison (nur freie Slugs), Quelle der Vorschläge in der leeren Suche. */
  firstVisit?: Record<"summer" | "winter", string[]>;
}) {
  const t = useTranslations("Explore");
  const locale = useLocale();
  const { season, setSeason, select, searchRequest, onMap, requestSpot } = useExploreShell();
  // Über der Karte geöffnet: Regionen und Ideen öffnen ihre Seite gleich als Karte, man bleibt in der Kartenansicht.
  // Nur Seiten mit Entdecken-Karte (Region, Idee); Touren und Events haben ihre eigene Ansicht.
  const mapHref = (href: string) => (onMap && /^\/(region|ideen)\//.test(href) ? `${href}?ansicht=karte` : href);
  const gate = useProGate();
  const ai = useAi();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const bySlug = useMemo(() => new Map(spots.map((s) => [s.slug, s])), [spots]);
  const seasonCats = useMemo(
    () => categories.filter((c) => c.season === season && c.slugs.length > 0),
    [categories, season],
  );

  // Vorschläge in der leeren Suche (Anton 15.12.2026): 3 bis 4 schöne freie Spots der Saison, Wandern zuerst, damit
  // sie nicht leer ist. Ohne Zufall und ohne Pro: erst der erste freie Spot der leichten Wanderungen, dann die Reihe
  // „Für deinen ersten Besuch" (von Hand gepflegt, Wandern und Aussicht dabei), dann die Regale der Saison. Nur
  // Spots mit Foto, denn es sind Bildkarten.
  const startSpots = useMemo(() => {
    const usable = (slug: string) => {
      const s = bySlug.get(slug);
      return s && !s.locked && !s.isPro && s.imageUrl && s.seasons.includes(season) ? s : null;
    };
    const shelf = (key: string) => categories.find((c) => c.season === season && c.key === key)?.slugs ?? [];
    const order = [
      ...shelf(START_FIRST_CATEGORY).slice(0, 1),
      ...(firstVisit?.[season] ?? []),
      ...shelf("favs"),
      ...categories.filter((c) => c.season === season).flatMap((c) => c.slugs),
    ];
    const out: ExploreSpot[] = [];
    for (const slug of order) {
      const s = usable(slug);
      if (s && !out.includes(s)) out.push(s);
      if (out.length >= START_SPOTS) break;
    }
    return out;
  }, [bySlug, categories, firstVisit, season]);

  // Kurzname unter dem runden Symbol (Explore.catShort, je Saison und Schlüssel). Eine im Admin neu angelegte Kategorie
  // hat noch keinen: dann der volle Titel, auf eine Zeile gekürzt.
  const shortTitle = (c: ExploreCategory) =>
    t.has(`catShort.${c.season}-${c.key}` as never) ? t(`catShort.${c.season}-${c.key}` as never) : c.title;

  // Gezählte Suchwörter dieser geöffneten Suche (lib/explore-interest-track.ts): jedes höchstens einmal, egal ob es
  // durch Stehenlassen oder durch einen Tipp auf einen Treffer zählt.
  const counted = useRef(new Set<string>());
  const openSearch = useCallback(() => {
    setRecent(readRecent());
    counted.current = new Set();
    setOpen(true);
  }, []);
  // Vom Suchfeld der Kartenansicht: Suche öffnen, mit dem Suchwort, das dort stand. Die Fläche hängt dann direkt am
  // body: Steht eine Kategorie oder Suche offen, ist dieser Kopf (in der Startseite) ausgeblendet, und ein fixed-Kind
  // eines display:none-Elternteils zeigt nichts.
  const [portal, setPortal] = useState(false);
  const handledRequest = useRef(searchRequest.n);
  useEffect(() => {
    if (searchRequest.n === handledRequest.current) return;
    handledRequest.current = searchRequest.n;
    void Promise.resolve().then(() => {
      openSearch();
      setPortal(true);
      setQ(searchRequest.q);
    });
  }, [searchRequest, openSearch]);
  const closeSearch = useCallback(() => {
    setPortal(false);
    setOpen(false);
    setQ("");
    setState({ status: "idle" });
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Escape schliesst. Am Handy liegt die Suche als Fläche über allem: Die Seite darunter scrollt nicht mit.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSearch();
    };
    window.addEventListener("keydown", onKey);
    document.documentElement.dataset.sgSearch = "open";
    return () => {
      window.removeEventListener("keydown", onKey);
      delete document.documentElement.dataset.sgSearch;
    };
  }, [open, closeSearch]);

  // Suchen nach kurzer Tipp-Pause. Abbrechen, sobald weitergetippt wird.
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      void Promise.resolve().then(() => setState({ status: "idle" }));
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setState({ status: "loading", q: query });
      try {
        const url = `/api/explore/search?${new URLSearchParams({ q: query, season, lang: locale })}`;
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as ExploreSearchResult;
        setState({ status: "done", q: query, result: body });
      } catch {
        if (!ctrl.signal.aborted) setState({ status: "offline", q: query });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, season, locale]);

  // Ohne Server (Grenze erreicht, offline): in den Namen der Spots am Gerät suchen, wie die App.
  const offlineHits = useMemo(() => {
    if (state.status !== "offline") return [];
    const key = searchCacheKey(state.q);
    if (!key) return [];
    return spots
      .filter((s) => !s.locked && s.seasons.includes(season) && (searchCacheKey(s.title) ?? "").includes(key))
      .map((s) => s.slug);
  }, [state, spots, season]);

  const done = state.status === "done" ? state.result : null;
  const spotSlugs = done ? done.spots.map((s) => s.slug).filter((s) => bySlug.has(s)) : offlineHits;
  const regionHits = done ? regions[season].filter((r) => done.regions.includes(r.key)) : [];
  const ideaHits = done ? ideas[season].filter((i) => done.ideas.includes(i.key)) : [];
  const catHits = done ? seasonCats.filter((c) => done.categories.includes(c.key)) : [];
  // Ältere Server-Antworten (oder ein Cache von davor) haben noch keine Events.
  const eventHits = done?.events ?? [];

  // Gruppen kürzen: je höchstens 3, zusammen höchstens 8 Zeilen, Spots zuerst, dann Events.
  const [shownSpots, shownEvents, shownRegions, shownIdeas, shownCats] = limitGroups(
    [spotSlugs, eventHits, regionHits, ideaHits, catHits] as const,
  );
  const lockedCount = done?.lockedCount ?? 0;
  // Aus der Antwort nur genau eine der beiden Saisonen übernehmen, nie die gewählte selbst.
  const otherSeason =
    (done?.otherSeason === "summer" || done?.otherSeason === "winter") && done.otherSeason !== season
      ? done.otherSeason
      : null;
  const nothing =
    (state.status === "done" || state.status === "offline") &&
    !spotSlugs.length &&
    !eventHits.length &&
    !regionHits.length &&
    !ideaHits.length &&
    !catHits.length &&
    !lockedCount;

  // Ein Suchwort zählt, wenn sein Ergebnis eine Weile unverändert steht oder ein Treffer angetippt wird; jeder
  // Tippschritt davor nicht. Ohne Server-Antwort (offline, Grenze) zählt nichts, dann wüssten wir nicht, ob es leer war.
  const countSearch = useCallback(
    (query: string, empty: boolean) => {
      const key = searchWordKey(query);
      if (!key || counted.current.has(key)) return;
      counted.current.add(key);
      trackExploreInterest("search", key, locale, season);
      if (empty) trackExploreInterest("search_empty", key, locale, season);
    },
    [locale, season],
  );
  // Das Feld gehört mit in die Abhängigkeiten: Jeder Tastendruck startet die Wartezeit neu, auch wenn das alte Ergebnis
  // noch steht. Und gezählt wird nur, wenn das Ergebnis zum Feld passt; sonst zählte beim zügigen Tippen "wan" statt
  // "wandern" (Prüfung 15.12.2026).
  useEffect(() => {
    if (state.status !== "done" || searchCacheKey(q.trim()) !== searchCacheKey(state.q)) return;
    const timer = setTimeout(() => countSearch(state.q, nothing), SEARCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [state, q, nothing, countSearch]);

  const remember = () => {
    const query = q.trim();
    if (query.length >= 2) pushRecent(query);
    if (state.status === "done") countSearch(state.q, false);
  };
  const showAll = () => {
    remember();
    // Auf der Karte und genau ein Treffer: gleich seine Vorschau statt einer Karte mit einem einzigen Pin.
    if (onMap && spotSlugs.length === 1) requestSpot(spotSlugs[0]);
    else select({ kind: "search", q: q.trim(), slugs: spotSlugs, lockedCount });
    closeSearch();
  };
  // Suchen-Taste, bevor die Treffer zum Feld da sind (schnell getippt): merken und wirken lassen, sobald sie kommen.
  // Weitertippen hebt das auf. Sonst gälte die Taste den Treffern des halben Worts oder täte gar nichts.
  const [enterFor, setEnterFor] = useState<string | null>(null);
  const resultIsCurrent = (state.status === "done" || state.status === "offline") && searchCacheKey(state.q) === searchCacheKey(q.trim());
  const submit = () => {
    if (!resultIsCurrent) {
      if (q.trim().length >= 2) setEnterFor(searchCacheKey(q.trim()));
      return;
    }
    if (spotSlugs.length) showAll();
  };
  useEffect(() => {
    if (enterFor == null || !resultIsCurrent) return;
    const go = enterFor === searchCacheKey(q.trim()) && spotSlugs.length > 0;
    void Promise.resolve().then(() => {
      setEnterFor(null);
      if (go) showAll();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur wenn die Treffer ankommen
  }, [enterFor, resultIsCurrent]);

  const seasonLabels = {
    summer: t("summer"),
    winter: t("winter"),
    switchTo: season === "summer" ? t("switchToWinter") : t("switchToSummer"),
  };

  const row =
    "sg-hit flex w-full cursor-pointer items-center gap-3 rounded-[14px] px-2 py-2 text-left transition-colors hover:bg-black/[0.04] active:bg-black/[0.06]";

  return (
    <div className="relative mb-6 px-4 md:px-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={openSearch}
          aria-haspopup="dialog"
          className="sg-glass sg-native-tap flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full px-4 text-left text-[15px] text-muted transition active:scale-[0.98]"
        >
          <SearchGlyph />
          <span className="truncate">{t("searchPlaceholder")}</span>
        </button>
        <SeasonPill
          season={season}
          onToggle={() => setSeason(season === "summer" ? "winter" : "summer")}
          labels={seasonLabels}
        />
      </div>

      {open && wrapOverlay(
        portal,
        <>
          {/* Ab md: durchsichtiger Fänger hinter dem Feld, ein Klick daneben schliesst. Kein Dokument-Hörer: Der
              würde auch den Tipp im Pro-Hinweis (eigenes Portal) als „daneben" werten. */}
          <button
            type="button"
            aria-label={t("searchCancel")}
            tabIndex={-1}
            onClick={closeSearch}
            className="fixed inset-0 z-[5] hidden cursor-default md:block"
          />
          <div
            role="dialog"
            aria-label={t("searchPlaceholder")}
            className="fixed inset-0 z-[60] flex flex-col bg-cream pt-safe md:absolute md:inset-x-6 md:bottom-auto md:top-0 md:z-[6] md:max-h-[min(72vh,640px)] md:rounded-[22px] md:bg-white md:pt-0 md:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.4)] md:ring-1 md:ring-black/[0.06]"
          >
            <div className="flex items-center gap-2 px-4 pb-2 pt-3 md:px-3 md:pt-3">
              <label className="sg-glass flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-4">
                <SearchGlyph />
                <input
                  ref={inputRef}
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  maxLength={60}
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setEnterFor(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submit();
                  }}
                  placeholder={t("searchPlaceholder")}
                  aria-controls={listId}
                  className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none"
                />
              </label>
              <button
                type="button"
                onClick={closeSearch}
                className="sg-hit shrink-0 cursor-pointer px-1 text-[16px] font-medium text-accent"
              >
                {t("searchCancel")}
              </button>
            </div>

            <div id={listId} className="flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(var(--sg-sab)+24px)] md:pb-3">
              {/* Leere Suche wie Apple Karten (Anton 14.12.2026, App und Web gleich): oben EINE wischbare Reihe
                  gleich grosser runder Kategorie-Symbole, darunter die letzten drei Suchen. Keine Ideen hier, die stehen
                  schon auf der Seite darunter. */}
              {state.status === "idle" && (
                <div className="space-y-5 px-2 pt-2">
                  {seasonCats.length > 0 && (
                    <div>
                      <p className="mb-2 text-[13px] font-semibold text-muted">{t("searchCategories")}</p>
                      <ScrollStrip>
                        <div className="flex w-max gap-1">
                          {seasonCats.map((c) => (
                            <button
                              key={c.key}
                              type="button"
                              title={c.title}
                              onClick={() => {
                                select({ kind: "category", key: c.key, season: c.season as Season });
                                closeSearch();
                              }}
                              className="sg-native-tap flex w-[76px] shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-[14px] py-1 transition-transform active:scale-95"
                            >
                              <span
                                aria-hidden
                                className="flex h-14 w-14 items-center justify-center rounded-full bg-black/[0.05] text-[26px] leading-none md:bg-black/[0.04]"
                              >
                                {c.emoji ?? "📍"}
                              </span>
                              <span className="w-full text-center text-[12px] font-medium leading-tight text-ink [overflow-wrap:break-word]">{shortTitle(c)}</span>
                            </button>
                          ))}
                        </div>
                      </ScrollStrip>
                    </div>
                  )}
                  {recent.length > 0 && (
                    <div>
                      <p className="mb-2 text-[13px] font-semibold text-muted">{t("searchRecent")}</p>
                      <div className="flex flex-wrap gap-2">
                        {recent.slice(0, 3).map((r) => (
                          <button key={r} type="button" onClick={() => setQ(r)} className="cursor-pointer rounded-full bg-black/[0.05] px-3 py-1.5 text-[14px] text-ink">
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {startSpots.length > 0 && (
                    <div>
                      <p className="mb-2 text-[13px] font-semibold text-muted">{t("searchStart")}</p>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
                        {startSpots.map((s, i) => (
                          <FeedSpotCard key={s.slug} spot={s} grid eager={i < 2} from="explore_search" />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {state.status === "loading" && (
                <div className="space-y-2 px-2 pt-2" aria-busy>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-3 py-2">
                      <div className="h-11 w-11 rounded-[10px] bg-black/[0.06]" />
                      <div className="h-3.5 w-1/2 rounded-full bg-black/[0.06]" />
                    </div>
                  ))}
                </div>
              )}

              {(state.status === "done" || state.status === "offline") && (
                <div className="space-y-4 pt-1">
                  {state.status === "offline" && (
                    <p className="px-2 text-[13px] text-muted">{t("searchUnavailable")}</p>
                  )}
                  {shownSpots.length > 0 && (
                    <Group title={t("searchSpots")}>
                      {shownSpots.map((slug) => {
                        const s = bySlug.get(slug)!;
                        const hit = done?.spots.find((h) => h.slug === slug);
                        return (
                          <Link key={slug} href={`/spot/${slug}`} onClick={remember} className={row}>
                            <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[10px] bg-black/[0.06]">
                              {s.imageUrl ? (
                                <SmoothImage src={s.imageUrl} alt="" sizes="44px" className="h-full w-full" />
                              ) : (
                                <span className="flex h-full items-center justify-center text-xl">{s.emoji}</span>
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block hyphens-auto text-[15px] font-medium leading-snug text-ink [overflow-wrap:break-word]">{s.title}</span>
                              {hit?.snippet && <span className="mt-0.5 block text-[13px] leading-snug text-muted [overflow-wrap:break-word]">{hit.snippet}</span>}
                            </span>
                          </Link>
                        );
                      })}
                      {spotSlugs.length > shownSpots.length && (
                        <button type="button" onClick={showAll} className={`${row} text-[15px] font-semibold text-accent`}>
                          {t("searchAll", { count: spotSlugs.length })}
                        </button>
                      )}
                    </Group>
                  )}
                  {shownEvents.length > 0 && (
                    <Group title={t("searchEvents")}>
                      {shownEvents.map((e) => (
                        <Link key={e.id} href={`/events?e=${encodeURIComponent(e.id)}`} onClick={remember} className={row}>
                          <RowIcon emoji={e.emoji || "📅"} />
                          <span className="min-w-0 flex-1">
                            <span className="block hyphens-auto text-[15px] font-medium leading-snug text-ink [overflow-wrap:break-word]">{e.title}</span>
                            <span className="mt-0.5 block text-[13px] leading-snug text-muted">
                              {[eventWhen(e, locale), e.locationName].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                        </Link>
                      ))}
                      {/* „heute“, „gratis am Wochenende“ …: alle passenden auf /events, mit demselben Filter. */}
                      {done?.eventsPage && done.eventsPage.count > shownEvents.length && (
                        <Link href={eventsPageHref(done.eventsPage)} onClick={remember} className={`${row} text-[15px] font-semibold text-accent`}>
                          {t("searchAll", { count: done.eventsPage.count })}
                        </Link>
                      )}
                    </Group>
                  )}
                  {shownRegions.length > 0 && (
                    <Group title={t("searchRegions")}>
                      {shownRegions.map((r) => (
                        <Link key={r.key} href={mapHref(r.href)} onClick={remember} className={row}>
                          <RowIcon emoji="📍" />
                          <span className="text-[15px] font-medium text-ink">{r.name}</span>
                        </Link>
                      ))}
                    </Group>
                  )}
                  {shownIdeas.length > 0 && (
                    <Group title={t("feedIdeas")}>
                      {shownIdeas.map((i) => (
                        <Link key={i.key} href={mapHref(i.href)} onClick={remember} className={row}>
                          <RowIcon emoji={i.emoji ?? "✨"} />
                          <span className="text-[15px] font-medium text-ink">{i.name}</span>
                        </Link>
                      ))}
                    </Group>
                  )}
                  {shownCats.length > 0 && (
                    <Group title={t("searchCategories")}>
                      {shownCats.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => {
                            remember();
                            select({ kind: "category", key: c.key, season: c.season as Season });
                            closeSearch();
                          }}
                          className={row}
                        >
                          <RowIcon emoji={c.emoji || "🏷️"} />
                          <span className="text-[15px] font-medium text-ink">{c.title}</span>
                        </button>
                      ))}
                    </Group>
                  )}
                  {lockedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => gate.show({ label: t("lockedLabel"), from: "explore_search" })}
                      className="sg-tap-card mx-2 flex w-[calc(100%-16px)] cursor-pointer items-center gap-3 rounded-[16px] bg-ink px-4 py-3.5 text-left text-white"
                    >
                      <span aria-hidden className="text-xl">
                        🤫
                      </span>
                      <span className="flex-1 text-[15px] font-semibold">{t("searchLocked", { count: lockedCount })}</span>
                      <span aria-hidden className="text-white/50">
                        ›
                      </span>
                    </button>
                  )}
                  {nothing && otherSeason && (
                    // Leer in dieser Saison, aber nicht in der anderen (Anton 18.12.2026): EIN Knopf stellt dieselbe
                    // Saison um wie die Pille oben, die Suche läuft mit demselben Wort neu. Gleich in der App.
                    <div className="px-2 pt-4 text-center">
                      <p className="text-[15px] text-ink">{t("searchOtherSeason", { season: otherSeason })}</p>
                      <button
                        type="button"
                        data-sg="search-other-season"
                        onClick={() => setSeason(otherSeason)}
                        className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[15px] font-semibold text-white"
                      >
                        <span aria-hidden>{otherSeason === "summer" ? "☀️" : "❄️"}</span>
                        {t("searchShowSeason", { season: otherSeason })}
                      </button>
                    </div>
                  )}
                  {nothing && !otherSeason && (
                    <div className="px-2 pt-4 text-center">
                      <p className="text-[15px] text-ink">{t("searchNone")}</p>
                      <button
                        type="button"
                        onClick={() => {
                          closeSearch();
                          ai.open();
                        }}
                        className="mt-3 inline-flex cursor-pointer items-center rounded-full bg-ink px-4 py-2 text-[15px] font-semibold text-white"
                      >
                        {t("searchAskToni")}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>,
      )}
    </div>
  );
}

function limitGroups<A, B, C, D, E>(groups: readonly [A[], B[], C[], D[], E[]]): [A[], B[], C[], D[], E[]] {
  let budget = MAX_ROWS;
  const take = <T,>(xs: T[]): T[] => {
    const n = Math.min(xs.length, PER_GROUP, budget);
    budget -= n;
    return xs.slice(0, n);
  };
  return [take(groups[0]), take(groups[1]), take(groups[2]), take(groups[3]), take(groups[4])];
}

// Wann, kurz: „Sa., 20. Dez.", mehrtägig „12. Dez. – 6. Jan.", in Wiener Zeit. Von Hand zusammengesetzt statt
// Intl.formatRange (das bricht die Hydration, siehe Gedächtnis „intl-datumsspanne").
function eventWhen(e: SearchEventHit, locale: string): string {
  const tag = bcp47(locale);
  const day = new Intl.DateTimeFormat(tag, { timeZone: "Europe/Vienna", weekday: "short", day: "numeric", month: "short" });
  const plain = new Intl.DateTimeFormat(tag, { timeZone: "Europe/Vienna", day: "numeric", month: "short" });
  const span = eventDaySpan({ startsAt: e.startsAt, endsAt: e.endsAt, allDay: e.allDay } as EventItem);
  if (span.first === span.last) return day.format(new Date(e.startsAt));
  const at = (key: string) => new Date(`${key}T12:00:00Z`);
  return `${plain.format(at(span.first))} – ${plain.format(at(span.last))}`;
}

/** /events mit dem Filter der Suche (readEventPageFilter liest ihn dort wieder). */
function eventsPageHref(p: EventsPage): string {
  const q = new URLSearchParams();
  if (p.from) q.set("from", p.from);
  if (p.to && p.to !== p.from) q.set("to", p.to);
  if (p.category) q.set("cat", p.category);
  if (p.free) q.set("free", "1");
  return `/events?${q.toString()}`;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-0.5 px-2 text-[13px] font-semibold text-muted">{title}</p>
      {children}
    </div>
  );
}

function RowIcon({ emoji }: { emoji: string }) {
  return (
    <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-black/[0.05] text-xl">
      {emoji}
    </span>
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

/** Suchfläche an Ort und Stelle, oder (vom Suchfeld der Kartenansicht) direkt am body. */
function wrapOverlay(portal: boolean, node: React.ReactNode) {
  return portal && typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
