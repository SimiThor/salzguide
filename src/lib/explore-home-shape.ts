// Entdecken neu: Formen und reine Hilfsfunktionen (ohne Datenbank, ohne server-only), damit
// scripts/explore-check.ts sie direkt prüfen kann. Gelesen wird in explore-home.ts (nur Server).

import { startOfViennaDayIso } from "./events-format";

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

/** Ein Event-Treffer der Suche. Nur veröffentlichte, noch nicht vorbei; Texte schon in der Sprache des Betrachters. */
export interface SearchEventHit {
  id: string;
  title: string;
  emoji: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  locationName: string | null;
}

export interface ExploreSearchResult {
  spots: SearchSpotHit[];
  /** Kommende Events (Anton 14.12.2026), höchstens 5, die nächsten zuerst unter gleich guten. */
  events: SearchEventHit[];
  /** Gesperrte Geheimtipps, die über Kategorie oder Region passen. Nur eine Zahl, nie Titel. */
  lockedCount: number;
  regions: string[];
  ideas: string[];
  categories: string[];
}

export const EMPTY_SEARCH: ExploreSearchResult = {
  spots: [],
  events: [],
  lockedCount: 0,
  regions: [],
  ideas: [],
  categories: [],
};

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
    // Events sucht nicht die Datenbank-Funktion, sondern runExploreSearch (matchSearchEvents) dazu.
    events: [],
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
 * Darf dieser Suchtext gezählt werden (Tabelle explore_interest, Migration 0088, 90 Tage als Tageszahl)? Gezählt wird
 * nur die Normalform aus searchCacheKey, ohne Person, ohne IP, nur mit Tag, Sprache, Saison und Anzahl. Alles, was
 * nach Telefonnummer, Adresse, Datum oder Mail aussehen könnte, fällt vorher weg: keine Ziffer (auch keine arabische
 * oder asiatische) und kein @. Zu lange Texte sind eher Sätze als Suchwörter und fallen ebenfalls weg. Die Datenbank
 * prüft dasselbe noch einmal (log_explore_interest). Gibt die Fassung zurück, die gezählt werden darf, sonst null.
 */
export function searchWordKey(q: string): string | null {
  if (/[\p{Nd}@＠]/u.test(q)) return null;
  // Unsichtbare Zeichen (Steuer-, Format- und Richtungszeichen wie U+202E) gehören nie zu einem Suchwort. Sie würden
  // gleich aussehende Wörter trennen oder die Anzeige im Dashboard verdrehen.
  const key = searchCacheKey(q.replace(/[\p{C}]+/gu, " "));
  if (!key || key.length < 2 || key.length > 40) return null;
  if (/[\p{Nd}@＠]/u.test(key)) return null;
  return key;
}

/** Hat die Suche gar nichts gefunden (auch keine gesperrten Geheimtipps, keine Region, keine Idee)? */
export function isEmptySearch(r: ExploreSearchResult): boolean {
  return (
    r.spots.length === 0 &&
    r.events.length === 0 &&
    r.lockedCount === 0 &&
    r.regions.length === 0 &&
    r.ideas.length === 0 &&
    r.categories.length === 0
  );
}

// ── Events in der Suche ────────────────────────────────────────────────────────────────────────────────────────
// Es gibt nur wenige kommende Events (Dezember 2026: rund 70). Darum sucht der Server sie selbst, in einer kurz
// gemerkten Liste, statt einer weiteren Datenbank-Funktion. Die Regeln sind die der Spot-Suche (0082_explore_search.sql):
// gleich gefaltet, kurze Wörter nur als Wortanfang, ab 5 Zeichen ein Tippfehler erlaubt, der lange Text nur genau.

/** Text falten wie sg_fold und searchCacheKey: klein, ohne Akzente, ß -> ss, Satzzeichen -> Leerzeichen. */
export function foldSearchText(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .normalize("NFC")
    .replace(/ß/g, "ss")
    .replace(/[\u0001-\u002f\u003a-\u0060\u007b-\u007f]+/g, " ")
    .trim();
}

/** Ein Event, wie die Suche es braucht: Titel und Text in der Sprache des Betrachters, dazu der deutsche Titel. */
export interface SearchableEvent extends SearchEventHit {
  titleDe: string;
  description: string | null;
  isHighlight: boolean;
}

/** Höchstens eine Änderung (Tauschen, Einfügen, Löschen) Abstand? Für Tippfehler, darum mit früher Grenze. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    // vertauschte Nachbarn: "fetsival" -> "festival"
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function hitShort(doc: string, words: string[], tok: string): boolean {
  if (!/^[a-z0-9]+$/.test(tok)) return doc.includes(tok); // Chinesisch, Koreanisch: keine Leerzeichen
  if (tok.length <= 3) return words.some((w) => w.startsWith(tok));
  if (doc.includes(tok)) return true;
  return tok.length >= 5 && words.some((w) => withinOneEdit(w, tok) || (w.length > tok.length && withinOneEdit(w.slice(0, tok.length), tok)));
}

function hitLong(doc: string, words: string[], tok: string): boolean {
  if (!/^[a-z0-9]+$/.test(tok) || tok.length > 3) return doc.includes(tok);
  return words.some((w) => w.startsWith(tok));
}

/**
 * Events zur Suche: Jedes Suchwort muss im Titel, im Ort oder im Text stehen. Im Titel zählt es mehr; unter gleich
 * guten kommt das nächste zuerst, Redaktions-Highlights etwas vor. `now` nur für Prüfungen.
 */
export function matchSearchEvents(events: SearchableEvent[], q: string, limit = 5, now = new Date()): SearchEventHit[] {
  const tokens = (searchCacheKey(q) ?? "").split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const nowMs = now.getTime();
  const todayMs = Date.parse(startOfViennaDayIso(now));
  const scored: { e: SearchableEvent; score: number }[] = [];
  for (const e of events) {
    // Vorbei ist vorbei, auch wenn die gemerkte Liste ein paar Minuten alt ist (Regel wie getUpcomingEvents).
    if (e.endsAt ? Date.parse(e.endsAt) < nowMs : Date.parse(e.startsAt) < todayMs) continue;
    const head = foldSearchText(`${e.title} ${e.titleDe} ${e.locationName ?? ""}`);
    const headWords = head.split(/\s+/);
    const title = foldSearchText(`${e.title} ${e.titleDe}`);
    const titleWords = title.split(/\s+/);
    const body = foldSearchText(e.description ?? "");
    const bodyWords = body.split(/\s+/);
    if (!tokens.every((t) => hitShort(head, headWords, t) || hitLong(body, bodyWords, t))) continue;
    const inTitle = tokens.every((t) => hitShort(title, titleWords, t));
    scored.push({ e, score: (inTitle ? 3 : 2) + (e.isHighlight ? 0.5 : 0) });
  }
  // Ein Markt, der jeden Tag als eigenes Event eingetragen ist, steht nur einmal da: der nächste Termin.
  const seen = new Set<string>();
  return scored
    .sort((a, b) => b.score - a.score || a.e.startsAt.localeCompare(b.e.startsAt))
    .filter(({ e }) => {
      const key = foldSearchText(e.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map(({ e }) => ({
      id: e.id,
      title: e.title,
      emoji: e.emoji,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      allDay: e.allDay,
      locationName: e.locationName,
    }));
}
