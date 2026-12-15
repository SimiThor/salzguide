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

import type { AiOrigin } from "./ai-origin";
import type { ExploreHomeConfig, Season } from "./explore-home-shape";

export const FEED_SEASONS: readonly Season[] = ["summer", "winter"];
/** Höchstens so viele Ideen je Saison auf der Startseite (Regel gegen Overload). */
export const MAX_IDEAS = 4;
/** "Für deinen ersten Besuch" erscheint erst ab so vielen Spots der Saison. */
export const MIN_FIRST_VISIT = 3;
/** Höchstens so viele Geheimtipps stehen verschwommen in einer Region- oder Ideen-Liste, der Rest steckt in der
 *  Kachel am Ende (Prüfung 15.12.2026: alle 23 hintereinander wirkten wie eine Wand aus Schlössern). */
export const MAX_TEASERS = 3;

/** Was der Server über jeden veröffentlichten Spot weiß. Enthält Pro-Spots: verlässt den Server nie roh. */
export interface FeedSpotFact {
  id: string;
  slug: string;
  isPro: boolean;
  area: string | null;
  seasons: string[];
  categories: { key: string; season: string }[];
  /** Weitere Fotos nach dem Titelbild, in Galerie-Reihenfolge. Nur bei freien Spots, bei Pro immer leer. */
  morePhotos?: CoverPhoto[];
}

/** Ein anderes Foto als das Titelbild des Spots, mit seiner KI-Herkunft (Art. 50 KI-VO: das Label reist mit dem Bild). */
export interface CoverPhoto {
  url: string;
  aiOrigin: AiOrigin | null;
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
  /** Steht der Spot von coverSlug schon weiter oben (z. B. in „Für deinen ersten Besuch") und gibt es keinen anderen,
   *  zeigt die Kachel dieses andere Foto desselben Spots statt seines Titelbilds. null = Titelbild. Neu am 15.12.2026. */
  coverPhoto: CoverPhoto | null;
  /** Alle Spots der Region in dieser Saison, die der Betrachter öffnen darf, beste zuerst. */
  slugs: string[];
  /** Geheimtipps der Region in dieser Saison, die der Betrachter nicht öffnen darf. */
  lockedCount: number;
  /** Dieselben Geheimtipps als getarnte Katalog-Einträge (`locked-N`), beste zuerst: unscharfe Vorschau, öffnen
   *  den Pro-Hinweis. Nie Slug, Titel oder Foto. Mit Pro leer (dann stehen sie in `slugs`). Neu am 15.12.2026,
   *  darum ein eigenes Feld: Ältere App-Fassungen lesen `slugs` und bekommen dort weiterhin nur offene Spots. */
  teaserSlugs: string[];
  /** Vorschau für die Kachel „+N weitere" am Ende: ein getarnter Eintrag, der NICHT im Raster steht, damit dasselbe
   *  verschwommene Bild nicht zweimal auf der Seite steht. null, wenn es keinen gibt (dann ohne Bild). */
  tileSlug: string | null;
}

export interface HomeIdea {
  key: string;
  kind: "spots" | "tours" | "events";
  title: string;
  line: string | null;
  coverSlug: string | null;
  /** Wie HomeRegion.coverPhoto. */
  coverPhoto: CoverPhoto | null;
  /** Nur bei kind "spots": die Spots der Idee in dieser Saison. */
  slugs: string[];
  lockedCount: number;
  /** Wie HomeRegion.teaserSlugs. */
  teaserSlugs: string[];
  /** Wie HomeRegion.tileSlug. */
  tileSlug: string | null;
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

/** Die Spots einer Region (über area -> Region), aus einer schon nach Saison gefilterten Liste. Eine Quelle für den Feed
 *  und für /pro?von=region:<key> (lib/pro-showcase.ts). */
export function regionMembers(config: ExploreHomeConfig, list: FeedSpotFact[], key: string): FeedSpotFact[] {
  return list.filter((f) => f.area && config.areaRegion[f.area] === key);
}

/** Die Pro-Spots einer Idee: Pro-Spots ihrer Kategorien in dieser Saison. Ohne Kategorien keine. */
export function ideaProMembers(idea: { matchCategories: string[] }, list: FeedSpotFact[], season: Season): FeedSpotFact[] {
  const cats = new Set(idea.matchCategories);
  return cats.size === 0 ? [] : list.filter((f) => f.isPro && f.categories.some((c) => c.season === season && cats.has(c.key)));
}

export function buildExploreHome(input: {
  config: ExploreHomeConfig;
  facts: FeedSpotFact[];
  shelves: FeedShelf[];
  /** Slugs der offenen Karten im Katalog (/explore). Nur sie dürfen im Feed stehen, sonst fehlt der App die Karte. */
  cards: Set<string>;
  canSeePro: boolean;
  /** Ohne Pro: Spot-ID -> getarnter Katalog-Eintrag (`locked-N`) aus derselben Katalog-Fassung. */
  lockedTokens?: Map<string, string>;
}): ExploreHome {
  const { config, facts, shelves, cards, canSeePro, lockedTokens } = input;
  const byId = new Map(facts.map((f) => [f.id, f]));
  const bySlug = new Map(facts.map((f) => [f.slug, f]));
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

    // „Für deinen ersten Besuch" zuerst: Seine Spots stehen als eigene Karten im Feed. Kein Titelbild einer Region
    // oder Idee darf denselben Spot zeigen, und keine zwei Kacheln dasselbe (Anton 15.12.2026: Flachgau und gleich
    // darunter der Fuschlsee, zweimal dasselbe Foto). Wer zuerst kommt, behält sein Bild; die anderen nehmen den
    // nächsten eigenen Spot. Gibt es keinen freien mehr, bleibt das gewählte Bild (lieber doppelt als keines).
    let firstVisit: HomeSeason["firstVisit"] = null;
    for (const idea of config.ideas) {
      if (idea.placement !== "first_visit" || firstVisit || !idea.seasons.includes(season)) continue;
      const slugs = idea.spotIds.map(freeSlug).filter((s): s is string => s !== null);
      if (slugs.length >= MIN_FIRST_VISIT) firstVisit = { title: idea.title, slugs };
    }
    const taken = new Set<string>(firstVisit?.slugs ?? []);
    // Ist jeder passende Spot schon vergeben (Flachgau im Winter: ein einziger freier Spot, und der steht in „Für
    // deinen ersten Besuch"), zeigt die Kachel ein ANDERES Foto desselben Spots: gleicher Ort, aber nie zweimal
    // dasselbe Bild untereinander (Anton 15.12.2026: „schaut eintönig und langweilig aus"). Jedes Ersatzfoto nur einmal.
    const usedPhotos = new Set<string>();
    const coverOf = (preferred: string | null, pool: string[]): { coverSlug: string | null; coverPhoto: CoverPhoto | null } => {
      const fresh = preferred && !taken.has(preferred) ? preferred : pool.find((s) => !taken.has(s));
      if (fresh) {
        taken.add(fresh);
        return { coverSlug: fresh, coverPhoto: null };
      }
      // Alle vergeben: der erste Spot (eingetragener zuerst), der noch ein unbenutztes anderes Foto hat.
      const photoOf = (slug: string) => {
        const fact = bySlug.get(slug);
        return (fact && !fact.isPro ? fact.morePhotos ?? [] : []).find((p) => !usedPhotos.has(p.url)) ?? null;
      };
      const candidates = [...(preferred ? [preferred] : []), ...pool];
      const withPhoto = candidates.find((slug) => photoOf(slug) !== null);
      const pick = withPhoto ?? candidates[0] ?? null;
      if (!pick) return { coverSlug: null, coverPhoto: null };
      const coverPhoto = withPhoto ? photoOf(withPhoto) : null;
      if (coverPhoto) usedPhotos.add(coverPhoto.url);
      return { coverSlug: pick, coverPhoto };
    };

    // Geheimtipps als getarnte Einträge, in der Rangfolge des Katalogs (er rankt sie unter ihrer Tarnung). Höchstens
    // MAX_TEASERS und nie mehr als offene Spots daneben stehen: Bei einem offenen Spot (Tennengau im Winter) wären
    // es sonst drei Schlösser neben einem Bild. Die übrigen zählt die Kachel am Ende.
    const teasers = (list: FeedSpotFact[], openCount: number): { teaserSlugs: string[]; tileSlug: string | null } => {
      if (canSeePro || !lockedTokens) return { teaserSlugs: [], tileSlug: null };
      const tokens = ordered(list.filter((f) => f.isPro).flatMap((f) => {
        const token = lockedTokens.get(f.id);
        return token ? [{ ...f, slug: token }] : [];
      })).map((f) => f.slug);
      const n = Math.min(MAX_TEASERS, openCount);
      return { teaserSlugs: tokens.slice(0, n), tileSlug: tokens[n] ?? null };
    };
    const sameRegion = (id: string | null): string[] => {
      const area = id ? byId.get(id)?.area : null;
      const key = area ? config.areaRegion[area] : undefined;
      if (!key) return [];
      return ordered(inSeason.filter((f) => !f.isPro && f.area && config.areaRegion[f.area] === key && open(f))).map((f) => f.slug);
    };

    const regions: HomeRegion[] = [];
    for (const r of config.regions) {
      const members = regionMembers(config, inSeason, r.key);
      const visible = ordered(members.filter(open));
      const lockedCount = canSeePro ? 0 : members.filter((f) => f.isPro).length;
      // Eine Region ohne einen einzigen offenen Spot wäre für Gäste eine Seite nur aus Schlössern.
      if (visible.length === 0 || members.length < r.minSpots) continue;
      const slugs = visible.map((f) => f.slug);
      const { coverSlug, coverPhoto } = coverOf(
        freeSlug(season === "winter" ? r.coverWinter : r.coverSummer),
        visible.filter((f) => !f.isPro).map((f) => f.slug),
      );
      regions.push({
        key: r.key, name: r.name, line: r.line, driveMinutes: r.driveMinutes, coverSlug, coverPhoto, slugs, lockedCount,
        ...teasers(members, slugs.length),
      });
    }

    const ideas: HomeIdea[] = [];
    for (const idea of config.ideas) {
      if (!idea.seasons.includes(season) || idea.placement === "first_visit") continue;
      const slugs = idea.spotIds.map(freeSlug).filter((s): s is string => s !== null);
      if (idea.kind === "spots" && slugs.length === 0) continue;
      if (ideas.length >= MAX_IDEAS) continue;
      // Geheimtipps einer Idee = Pro-Spots ihrer Kategorien. Gäste sehen die Zahl, Pro sieht genau diese Spots
      // hinter der Handauswahl: Was die Zahl verspricht, steht nach dem Kauf auch da.
      const proOfIdea = ideaProMembers(idea, inSeason, season);
      const lockedCount = canSeePro ? 0 : proOfIdea.length;
      if (canSeePro) for (const f of ordered(proOfIdea.filter(open))) if (!slugs.includes(f.slug)) slugs.push(f.slug);
      ideas.push({
        key: idea.key,
        kind: idea.kind,
        title: idea.title,
        line: idea.line,
        // Touren und Events haben keine eigenen Spots: Ist ihr Bild schon vergeben, nehmen sie einen anderen offenen
        // Spot aus derselben Region wie ihr eingetragenes Bild (Dom vergeben -> ein anderer Ort in der Stadt).
        ...coverOf(freeSlug(idea.coverSpot), idea.kind === "spots" ? slugs : sameRegion(idea.coverSpot)),
        slugs: idea.kind === "spots" ? slugs : [],
        lockedCount,
        ...(idea.kind === "spots" ? teasers(proOfIdea, slugs.length) : { teaserSlugs: [], tileSlug: null }),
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

/**
 * Offene Spots und Geheimtipps in einem Raster (Anton 15.12.2026: „sonst wirkt die Seite leer"): die ersten zwei
 * offen, dann nach je zwei offenen ein Geheimtipp, übrige am Ende. Der Server gibt höchstens MAX_TEASERS mit, der
 * Rest steht als Zahl in der Kachel am Ende. So zeigt die Seite, wie viel es hier gibt, ohne Wand aus Schlössern.
 */
export function mixTeasers<T>(open: T[], teasers: T[]): T[] {
  const out: T[] = [];
  let t = 0;
  open.forEach((s, i) => {
    out.push(s);
    if (i % 2 === 1 && t < teasers.length) out.push(teasers[t++]);
  });
  while (t < teasers.length) out.push(teasers[t++]);
  return out;
}
