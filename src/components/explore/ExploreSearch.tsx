"use client";

// Kopf der Entdecken-Seite: Suchfeld und Saison. Die Suche öffnet am Handy als ganze Fläche (wie in der App), ab md
// als Feld mit Ergebnissen direkt darunter in der Listen-Spalte.
//
// Start (noch nichts getippt): Kategorien als Pillen, bis zu drei Ideen, die letzten Suchen (nur in diesem Browser,
// localStorage, nie am Server). Ab zwei Zeichen fragt sie nach einer kurzen Tipp-Pause /api/explore/search (eigene
// Grenze je IP). Ergebnisse in Gruppen, je höchstens 3, zusammen höchstens 8 Zeilen; „Alle zeigen" legt alle Spots
// als Liste (und auf die Karte). Gesperrte Treffer kommen nur als Zahl und führen zum Pro-Hinweis.

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { ExploreCategory, ExploreSpot } from "@/lib/spots";
import { searchCacheKey, type ExploreSearchResult } from "@/lib/explore-home-shape";
import { useProGate } from "@/components/ProGate";
import { useAi } from "@/components/ai/AiProvider";
import SeasonPill from "@/components/SeasonPill";
import SmoothImage from "@/components/SmoothImage";
import { useExploreShell } from "./ExploreShell";
import type { Season } from "@/lib/season";

export type SearchLink = { key: string; name: string; href: string; emoji?: string };

const RECENT_KEY = "sg-explore-recent";
const MAX_ROWS = 8;
const PER_GROUP = 3;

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
}: {
  spots: ExploreSpot[];
  categories: ExploreCategory[];
  /** Regionen und Ideen der Startseite dieses Betrachters, je Saison (nur die mit Kachel). */
  regions: Record<"summer" | "winter", SearchLink[]>;
  ideas: Record<"summer" | "winter", SearchLink[]>;
}) {
  const t = useTranslations("Explore");
  const locale = useLocale();
  const { season, setSeason, select } = useExploreShell();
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

  const openSearch = useCallback(() => {
    setRecent(readRecent());
    setOpen(true);
  }, []);
  const closeSearch = useCallback(() => {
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

  // Gruppen kürzen: je höchstens 3, zusammen höchstens 8 Zeilen, Spots zuerst.
  const [shownSpots, shownRegions, shownIdeas, shownCats] = limitGroups(
    [spotSlugs, regionHits, ideaHits, catHits] as const,
  );
  const lockedCount = done?.lockedCount ?? 0;
  const nothing =
    (state.status === "done" || state.status === "offline") &&
    !spotSlugs.length &&
    !regionHits.length &&
    !ideaHits.length &&
    !catHits.length &&
    !lockedCount;

  const remember = () => {
    const query = q.trim();
    if (query.length >= 2) pushRecent(query);
  };
  const showAll = () => {
    remember();
    select({ kind: "search", q: q.trim(), slugs: spotSlugs, lockedCount });
    closeSearch();
  };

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
          className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full bg-white px-4 text-left text-[15px] text-muted shadow-[0_2px_12px_-6px_rgba(0,0,0,0.25)] ring-1 ring-black/[0.06]"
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

      {open && (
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
              <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-black/[0.05] px-4">
                <SearchGlyph />
                <input
                  ref={inputRef}
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  maxLength={60}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && spotSlugs.length) showAll();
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
              {state.status === "idle" && (
                <div className="space-y-6 px-2 pt-2">
                  {recent.length > 0 && (
                    <div>
                      <p className="mb-2 text-[13px] font-semibold text-muted">{t("searchRecent")}</p>
                      <div className="flex flex-wrap gap-2">
                        {recent.map((r) => (
                          <button key={r} type="button" onClick={() => setQ(r)} className="cursor-pointer rounded-full bg-black/[0.05] px-3 py-1.5 text-[14px] text-ink">
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {seasonCats.length > 0 && (
                    <div>
                      <p className="mb-2 text-[13px] font-semibold text-muted">{t("searchCategories")}</p>
                      <div className="flex flex-wrap gap-2">
                        {seasonCats.map((c) => (
                          <button
                            key={c.key}
                            type="button"
                            onClick={() => {
                              select({ kind: "category", key: c.key, season: c.season as Season });
                              closeSearch();
                            }}
                            className="cursor-pointer rounded-full bg-white px-3 py-1.5 text-[14px] font-medium text-ink ring-1 ring-black/[0.08]"
                          >
                            {c.emoji ? `${c.emoji} ` : ""}
                            {c.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {ideas[season].length > 0 && (
                    <div>
                      <p className="mb-1 text-[13px] font-semibold text-muted">{t("feedIdeas")}</p>
                      {ideas[season].slice(0, 3).map((i) => (
                        <Link key={i.key} href={i.href} onClick={closeSearch} className={`${row} -mx-2`}>
                          <RowIcon emoji={i.emoji ?? "✨"} />
                          <span className="text-[15px] font-medium text-ink">{i.name}</span>
                        </Link>
                      ))}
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
                              <span className="block truncate text-[15px] font-medium text-ink">{s.title}</span>
                              {hit?.snippet && <span className="block truncate text-[13px] text-muted">{hit.snippet}</span>}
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
                  {shownRegions.length > 0 && (
                    <Group title={t("searchRegions")}>
                      {shownRegions.map((r) => (
                        <Link key={r.key} href={r.href} onClick={remember} className={row}>
                          <RowIcon emoji="📍" />
                          <span className="text-[15px] font-medium text-ink">{r.name}</span>
                        </Link>
                      ))}
                    </Group>
                  )}
                  {shownIdeas.length > 0 && (
                    <Group title={t("feedIdeas")}>
                      {shownIdeas.map((i) => (
                        <Link key={i.key} href={i.href} onClick={remember} className={row}>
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
                  {nothing && (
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
        </>
      )}
    </div>
  );
}

function limitGroups<A, B, C, D>(groups: readonly [A[], B[], C[], D[]]): [A[], B[], C[], D[]] {
  let budget = MAX_ROWS;
  const take = <T,>(xs: T[]): T[] => {
    const n = Math.min(xs.length, PER_GROUP, budget);
    budget -= n;
    return xs.slice(0, n);
  };
  return [take(groups[0]), take(groups[1]), take(groups[2]), take(groups[3])];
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
