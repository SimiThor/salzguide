// Entdecken neu: Formen und reine Hilfsfunktionen (ohne Datenbank, ohne server-only), damit
// scripts/explore-check.ts sie direkt prüfen kann. Gelesen wird in explore-home.ts (nur Server).

export type Season = "summer" | "winter";

// Texte je Sprache aus explore_regions.texts / explore_ideas.texts. Deutsch ist in der Datenbank Pflicht.
type TextMap = Record<string, Record<string, unknown> | undefined>;

/** Feld in der Sprache des Betrachters, sonst Englisch, sonst Deutsch. Leere Texte zählen als fehlend. */
export function pickText(texts: unknown, lang: string, field: string): string | null {
  if (!texts || typeof texts !== "object") return null;
  const map = texts as TextMap;
  for (const l of [lang, "en", "de"]) {
    const v = map[l]?.[field];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

export interface ExploreRegion {
  key: string;
  name: string;
  line: string | null;
  driveMinutes: number | null;
  minSpots: number;
  coverSummer: string | null;
  coverWinter: string | null;
}

export interface ExploreIdea {
  key: string;
  placement: "ideas" | "first_visit";
  kind: "spots" | "tours" | "events";
  seasons: Season[];
  title: string;
  line: string | null;
  coverSpot: string | null;
  matchCategories: string[];
  /** IDs freier, veröffentlichter Spots in Reihenfolge. Pro-Spots fallen schon beim Lesen weg. */
  spotIds: string[];
}

export interface ExploreHomeConfig {
  regions: ExploreRegion[];
  /** Ort (spots.area) -> Region. Orte ohne Eintrag gehören zu keiner Region. */
  areaRegion: Record<string, string>;
  ideas: ExploreIdea[];
}

export type SearchMatch = "title" | "text" | "category" | "region";

export interface SearchSpotHit {
  slug: string;
  match: SearchMatch;
  /** Ausschnitt um die Fundstelle, nur bei match "text". */
  snippet: string | null;
}

export interface ExploreSearchResult {
  spots: SearchSpotHit[];
  /** Gesperrte Geheimtipps, die über Kategorie oder Region passen. Nur eine Zahl, nie Titel. */
  lockedCount: number;
  regions: string[];
  ideas: string[];
  categories: string[];
}

export const EMPTY_SEARCH: ExploreSearchResult = { spots: [], lockedCount: 0, regions: [], ideas: [], categories: [] };

const KEY = /^[a-z][a-z0-9-]{0,39}$/;
const MATCHES: readonly SearchMatch[] = ["title", "text", "category", "region"];

const keys = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && KEY.test(k)).slice(0, max) : [];

/**
 * Antwort von search_explore prüfen, bevor sie an Browser oder App geht. Alles Unerwartete fällt weg:
 * Eine kaputte oder geänderte Funktion soll nie mehr ausliefern als vorgesehen.
 */
export function parseSearchResult(raw: unknown): ExploreSearchResult {
  if (!raw || typeof raw !== "object") return EMPTY_SEARCH;
  const r = raw as Record<string, unknown>;
  const spots: SearchSpotHit[] = [];
  if (Array.isArray(r.spots)) {
    for (const s of r.spots.slice(0, 20)) {
      if (!s || typeof s !== "object") continue;
      const o = s as Record<string, unknown>;
      // Gesperrte Spots tragen öffentlich "locked-N" und dürfen hier nie auftauchen.
      if (typeof o.slug !== "string" || !/^[a-z0-9-]{1,120}$/.test(o.slug) || o.slug.startsWith("locked-")) continue;
      const match = MATCHES.includes(o.match as SearchMatch) ? (o.match as SearchMatch) : "text";
      const snippet = match === "text" && typeof o.snippet === "string" ? o.snippet.slice(0, 160) : null;
      spots.push({ slug: o.slug, match, snippet });
    }
  }
  const n = Number(r.locked_count);
  return {
    spots,
    lockedCount: Number.isInteger(n) && n > 0 ? Math.min(n, 999) : 0,
    regions: keys(r.regions, 6),
    ideas: keys(r.ideas, 6),
    categories: keys(r.categories, 8),
  };
}

/** Suchtext so kürzen, wie die Datenbank ihn ohnehin nimmt. Unter 2 Zeichen wird nicht gesucht. */
export function normalizeQuery(q: unknown): string | null {
  if (typeof q !== "string") return null;
  const t = q.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 60);
  return t.length >= 2 ? t : null;
}

/**
 * Cache-Schlüssel in derselben Normalform, in der die Datenbank sucht (klein, ohne Akzente, ß -> ss, Satzzeichen
 * als Leerzeichen, Wörter unter 2 Zeichen weg, höchstens 6 Wörter). "Bad-Gastein!" und "bad gastein" teilen sich so
 * einen Eintrag. null, wenn kein Suchwort übrig bleibt.
 */
export function searchCacheKey(q: string): string | null {
  const words = q
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    // Wieder zusammensetzen: NFKD zerlegt koreanische Silben in Einzelzeichen, die Texte in der Datenbank nicht.
    .normalize("NFC")
    .replace(/ß/g, "ss")
    .replace(/[\u0001-\u002f\u003a-\u0060\u007b-\u007f]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 6);
  return words.length ? words.join(" ") : null;
}

/**
 * Suchen ohne Treffer: Darf dieser Suchtext ins Protokoll (Tabelle explore_search_misses, 90 Tage)? Gespeichert wird
 * nur die Normalform aus searchCacheKey, ohne Person, ohne IP, nur mit Tag, Sprache und Anzahl. Alles, was nach
 * Telefonnummer, Adresse, Datum oder Mail aussehen könnte, fällt vorher weg: keine Ziffer (auch keine arabische oder
 * asiatische) und kein @. Zu lange Texte sind eher Sätze als Suchwörter und fallen ebenfalls weg.
 * Gibt die Fassung zurück, die gespeichert werden darf, sonst null.
 */
export function searchMissKey(q: string): string | null {
  if (/[\p{Nd}@＠]/u.test(q)) return null;
  const key = searchCacheKey(q);
  if (!key || key.length < 2 || key.length > 40) return null;
  if (/[\p{Nd}@＠]/u.test(key)) return null;
  return key;
}

/** Hat die Suche gar nichts gefunden (auch keine gesperrten Geheimtipps, keine Region, keine Idee)? */
export function isEmptySearch(r: ExploreSearchResult): boolean {
  return (
    r.spots.length === 0 &&
    r.lockedCount === 0 &&
    r.regions.length === 0 &&
    r.ideas.length === 0 &&
    r.categories.length === 0
  );
}
