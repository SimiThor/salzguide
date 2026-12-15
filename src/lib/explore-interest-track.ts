import { isOperatorClient } from "@/lib/analytics-operator";
import { searchWordKey, type Season } from "@/lib/explore-home-shape";

// Was Gäste in Entdecken interessiert (Migration 0088, docs/34 §H, Datenschutzerklärung c und h).
//
// Gezählt wird NUR eine Tageszahl je Art und Schlüssel, mit Plattform, Sprache und Saison. Kein Hashwert, keine IP,
// kein Gerät; am Gerät wird dafür nichts abgelegt (mitgeschickt wird nur die Handlung und die eingestellte Saison,
// rechtliche Einordnung docs/34 §H2). Web und App zählen nach denselben Regeln:
//
//   search        ein fertiges Suchwort (siehe SEARCH_SETTLE_MS), höchstens einmal je geöffneter Suche
//   search_empty  dasselbe, wenn die Suche gar nichts gefunden hat (zählt zusätzlich zu search)
//   category      eine Kategorie angetippt
//   season        auf Sommer oder Winter umgeschaltet (Schlüssel = die neue Saison)
//   region, idea  eine Regions- oder Ideen-Seite geöffnet
//   spot          eine Spot-Seite geöffnet
//
// Im Web kommen region, idea und spot aus dem Seitenaufruf (/api/track, ohne zweiten Beacon); die App meldet alle
// sieben über /api/app/v1/explore/interest. Bewusst eine Datei ohne Server-Importe: Die Aufrufstellen sind
// Client-Komponenten, die Route prüft gegen dieselben Listen.

export const EXPLORE_INTEREST_DIMS = ["search", "search_empty", "category", "region", "idea", "season", "spot"] as const;
export type ExploreInterestDim = (typeof EXPLORE_INTEREST_DIMS)[number];

/** Was der Web-Client selbst melden darf. region, idea und spot zählt der Seitenaufruf, sonst zählten sie doppelt. */
export const WEB_INTEREST_DIMS = ["search", "search_empty", "category", "season"] as const;

/** So lange muss ein Suchergebnis unverändert stehen, bis das Suchwort zählt. Sonst zählte jeder Tippschritt. */
export const SEARCH_SETTLE_MS = 1500;

export function isExploreInterestDim(v: unknown): v is ExploreInterestDim {
  return typeof v === "string" && (EXPLORE_INTEREST_DIMS as readonly string[]).includes(v);
}

/**
 * Schlüssel für die Zählung, oder null (dann wird nicht gezählt). Suchwörter in der Normalform ohne Ziffern und @,
 * feste Kürzel nur in ihrer Form. Ob es das Kürzel wirklich gibt, prüft die Datenbank (log_explore_interest).
 */
export function exploreInterestKey(dim: ExploreInterestDim, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (dim === "search" || dim === "search_empty") return searchWordKey(raw);
  if (dim === "season") return raw === "summer" || raw === "winter" ? raw : null;
  const key = raw.trim();
  if (dim === "spot") return key.length >= 1 && key.length <= 200 && !/[\s/\\]/.test(key) ? key : null;
  return /^[a-z][a-z0-9_-]{0,40}$/.test(key) ? key : null;
}

/** Höchstens so viele Ereignisse schickt die App in einem Bündel. */
export const MAX_INTEREST_BATCH = 20;
/** Höchstens so viele verschiedene Suchwörter je Bündel. Ein Gast tippt nicht 20 Wörter in einer halben Minute. */
export const MAX_BATCH_WORDS = 3;

export type InterestEvent = { dim: ExploreInterestDim; key: string; season: Season | null };

/**
 * Ein Bündel der App prüfen ({ events: [{ dim, key, season }] }). null, wenn die Form nicht stimmt (leer, zu viele,
 * kein Array). Ungültige Einträge fallen still weg, jede Art mit demselben Schlüssel zählt je Bündel nur einmal (ein
 * Bündel erhöht eine Zahl um höchstens eins), und es zählen höchstens MAX_BATCH_WORDS verschiedene Suchwörter.
 */
export function parseInterestBatch(body: unknown): InterestEvent[] | null {
  const events = body && typeof body === "object" ? (body as { events?: unknown }).events : null;
  if (!Array.isArray(events) || events.length === 0 || events.length > MAX_INTEREST_BATCH) return null;
  const seen = new Set<string>();
  const words = new Set<string>();
  const out: InterestEvent[] = [];
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    const { dim, key, season } = e as Record<string, unknown>;
    if (!isExploreInterestDim(dim)) continue;
    const k = exploreInterestKey(dim, key);
    if (!k || seen.has(`${dim}:${k}`)) continue;
    if (dim === "search" || dim === "search_empty") {
      if (!words.has(k) && words.size >= MAX_BATCH_WORDS) continue;
      words.add(k);
    }
    seen.add(`${dim}:${k}`);
    out.push({ dim, key: k, season: season === "summer" || season === "winter" ? season : null });
  }
  return out;
}

/**
 * Meldet ein Interesse aus dem Web. Feuert und vergisst. Dieselben Riegel wie alle Messpunkte: nur in Produktion,
 * nie für den eingeloggten Betreiber, ohne Cookies.
 */
export function trackExploreInterest(
  dim: (typeof WEB_INTEREST_DIMS)[number],
  key: string,
  locale: string,
  season: Season | null,
): void {
  if (process.env.NODE_ENV !== "production") return;
  const k = exploreInterestKey(dim, key);
  if (!k) return;
  void isOperatorClient().then((operator) => {
    if (operator) return;
    void fetch("/api/track", {
      method: "POST",
      credentials: "omit",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "explore", kind: dim, target: k, locale, season }),
    }).catch(() => {});
  });
}
