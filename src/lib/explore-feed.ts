// Entdecken neu: die Startseite (Feed) als reine Rechnung, ohne Datenbank und ohne server-only, damit
// scripts/explore-check.ts sie mit erfundenen Daten prüfen kann. Gelesen wird in explore-home.ts.
//
// Der Feed nennt Spots nur über ihren Slug. App und Web haben die Karten (Bild, Titel, Kurztext) schon aus
// dem Katalog (/api/app/v1/explore bzw. loadExploreData) und setzen sie über den Slug zusammen. So gibt es
// eine einzige Stelle, die Geheimtipps schwärzt, und der Feed bleibt ein paar KB klein.
//
// GEHEIMTIPPS: Für Betrachter ohne Pro steht in keiner Liste ein Pro-Slug, nur Zahlen (lockedCount,
// secrets.count). Wer Pro sehen darf, bekommt die Pro-Slugs in den Regionen und in secrets.slugs.
//
// GERÄTEGRÖSSEN: Die Listen kommen vollständig. Wie viele Karten eine Reihe zeigt, entscheidet das Gerät nach
// seiner Breite (iPhone klein bis iPad, Mac, Web am Computer). Die Reihenfolge ist die des Servers.

import type { ExploreHomeConfig, Season } from "./explore-home-shape";

export const FEED_SEASONS: readonly Season[] = ["summer", "winter"];
/** Höchstens so viele Ideen je Saison auf der Startseite (Regel gegen Overload). */
export const MAX_IDEAS = 4;
/** "Für deinen ersten Besuch" erscheint erst ab so vielen Spots der Saison. */
export const MIN_FIRST_VISIT = 3;

/** Was der Server über jeden veröffentlichten Spot weiß. Enthält Pro-Spots: verlässt den Server nie roh. */
export interface FeedSpotFact {
  id: string;
  slug: string;
  isPro: boolean;
  area: string | null;
  seasons: string[];
  categories: { key: string; season: string }[];
}

/** Regal-Reihenfolge des Katalogs (loadExploreData.categories) für die Rangfolge im Feed. */
export interface FeedShelf {
  key: string;
  season: string;
  sortOrder: number;
  slugs: string[];
}

export interface HomeRegion {
  key: string;
  name: string;
  line: string | null;
  /** Fahrzeit ab Salzburg Stadt, null für die Stadt selbst. */
  driveMinutes: number | null;
  coverSlug: string | null;
  /** Alle Spots der Region in dieser Saison, die der Betrachter öffnen darf, beste zuerst. */
  slugs: string[];
  /** Geheimtipps der Region in dieser Saison, die der Betrachter nicht öffnen darf. */
  lockedCount: number;
}

export interface HomeIdea {
  key: string;
  kind: "spots" | "tours" | "events";
  title: string;
  line: string | null;
  coverSlug: string | null;
  /** Nur bei kind "spots": die Spots der Idee in dieser Saison. */
  slugs: string[];
  lockedCount: number;
}

export interface HomeSeason {
  firstVisit: { title: string; slugs: string[] } | null;
  regions: HomeRegion[];
  ideas: HomeIdea[];
  /** Ohne Pro: nur die Anzahl, slugs leer. Mit Pro: die Geheimtipps der Saison, beste zuerst. */
  secrets: { count: number; slugs: string[] };
}

export type ExploreHome = Record<Season, HomeSeason>;

/**
 * Rang je Slug: zuerst die Favoriten, dann nach der besten Position in irgendeinem Regal der Saison (die Regale
 * sind schon nach Stufe sortiert, explore-ranking.ts). Kleinere Zahl = weiter vorn.
 */
function rankOf(shelves: FeedShelf[], season: Season): Map<string, number> {
  const best = new Map<string, number>();
  const favs = new Set<string>();
  for (const shelf of shelves) {
    if (shelf.season !== season) continue;
    shelf.slugs.forEach((slug, i) => {
      if (shelf.key === "favs") favs.add(slug);
      best.set(slug, Math.min(best.get(slug) ?? i, i));
    });
  }
  const rank = new Map<string, number>();
  for (const [slug, pos] of best) rank.set(slug, (favs.has(slug) ? 0 : 1_000_000) + pos);
  return rank;
}

export function buildExploreHome(input: {
  config: ExploreHomeConfig;
  facts: FeedSpotFact[];
  shelves: FeedShelf[];
  /** Slugs der offenen Karten im Katalog (/explore). Nur sie dürfen im Feed stehen, sonst fehlt der App die Karte. */
  cards: Set<string>;
  canSeePro: boolean;
}): ExploreHome {
  const { config, facts, shelves, cards, canSeePro } = input;
  const byId = new Map(facts.map((f) => [f.id, f]));
  const out = {} as ExploreHome;

  for (const season of FEED_SEASONS) {
    const rank = rankOf(shelves, season);
    const ordered = (list: FeedSpotFact[]) =>
      [...list].sort((a, b) => {
        const ra = rank.get(a.slug) ?? Number.MAX_SAFE_INTEGER;
        const rb = rank.get(b.slug) ?? Number.MAX_SAFE_INTEGER;
        return ra !== rb ? ra - rb : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
      });
    const inSeason = facts.filter((f) => f.seasons.includes(season));
    // Offen = der Betrachter darf ihn öffnen UND der Katalog hat seine Karte (z. B. fehlt ein Spot ohne Übersetzung
    // in der Sprache und auf Deutsch dort). Gesperrte zählen nur, für sie braucht es keine Karte.
    const open = (f: FeedSpotFact) => (!f.isPro || canSeePro) && cards.has(f.slug);
    // Nur freie Spots dürfen aus der Config kommen (Titelbilder, Ideen). Die Config filtert schon; hier noch
    // einmal, damit ein Fehler dort nie einen Pro-Slug in den Feed eines Gastes trägt.
    const freeSlug = (id: string | null) => {
      const f = id ? byId.get(id) : undefined;
      return f && !f.isPro && f.seasons.includes(season) && cards.has(f.slug) ? f.slug : null;
    };

    const regions: HomeRegion[] = [];
    for (const r of config.regions) {
      const members = inSeason.filter((f) => f.area && config.areaRegion[f.area] === r.key);
      const visible = ordered(members.filter(open));
      const lockedCount = canSeePro ? 0 : members.filter((f) => f.isPro).length;
      // Eine Region ohne einen einzigen offenen Spot wäre für Gäste eine Seite nur aus Schlössern.
      if (visible.length === 0 || members.length < r.minSpots) continue;
      const slugs = visible.map((f) => f.slug);
      const cover = freeSlug(season === "winter" ? r.coverWinter : r.coverSummer)
        ?? visible.find((f) => !f.isPro)?.slug ?? null;
      regions.push({ key: r.key, name: r.name, line: r.line, driveMinutes: r.driveMinutes, coverSlug: cover, slugs, lockedCount });
    }

    const ideas: HomeIdea[] = [];
    let firstVisit: HomeSeason["firstVisit"] = null;
    for (const idea of config.ideas) {
      if (!idea.seasons.includes(season)) continue;
      const slugs = idea.spotIds.map(freeSlug).filter((s): s is string => s !== null);
      if (idea.placement === "first_visit") {
        if (!firstVisit && slugs.length >= MIN_FIRST_VISIT) firstVisit = { title: idea.title, slugs };
        continue;
      }
      if (idea.kind === "spots" && slugs.length === 0) continue;
      if (ideas.length >= MAX_IDEAS) continue;
      // Geheimtipps einer Idee = Pro-Spots ihrer Kategorien. Gäste sehen die Zahl, Pro sieht genau diese Spots
      // hinter der Handauswahl: Was die Zahl verspricht, steht nach dem Kauf auch da.
      const cats = new Set(idea.matchCategories);
      const proOfIdea = cats.size === 0 ? [] : inSeason.filter(
        (f) => f.isPro && f.categories.some((c) => c.season === season && cats.has(c.key)),
      );
      const lockedCount = canSeePro ? 0 : proOfIdea.length;
      if (canSeePro) for (const f of ordered(proOfIdea.filter(open))) if (!slugs.includes(f.slug)) slugs.push(f.slug);
      ideas.push({
        key: idea.key,
        kind: idea.kind,
        title: idea.title,
        line: idea.line,
        coverSlug: freeSlug(idea.coverSpot) ?? slugs[0] ?? null,
        slugs: idea.kind === "spots" ? slugs : [],
        lockedCount,
      });
    }

    const pro = inSeason.filter((f) => f.isPro);
    out[season] = {
      firstVisit,
      regions,
      ideas,
      secrets: { count: pro.length, slugs: canSeePro ? ordered(pro.filter(open)).map((f) => f.slug) : [] },
    };
  }
  return out;
}
