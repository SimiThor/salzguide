// Auswertung "Was suchen die Leute in Entdecken?" fürs Admin-Dashboard und die KI-Auswertung (Migration 0088).
//
// Nur zusammengefasste Zahlen. Suchwörter erscheinen erst ab K_WORDS Suchen; seltenere Wörter nur als Anzahl
// "verborgen", damit ein einzelner eingetippter Name oder Satz nie in der Auswertung steht. Die Datenbank-Funktion
// explore_interest_summary rechnet alles in EINER Abfrage; hier kommen nur die deutschen Namen und die Lücken dazu.
import "server-only";
import { getAdminUserId } from "./admin-guard";
import { createServiceClient } from "./supabase/service";

/** Ab so vielen Suchen erscheint ein Suchwort in der Auswertung (Datenschutzerklärung § 3c). */
export const K_WORDS = 3;

type Row = { key: string; opens: number; spotViews: number; spots: number };
type WordRow = { key: string; searches: number; empty: number };

export type InterestRow = Row & {
  label: string;
  /** Interesse = Öffnungen der Kachel + Aufrufe ihrer Spots. */
  demand: number;
  /** Interesse je vorhandenem Spot. Hoch heißt: viel gefragt, wenig da. */
  perSpot: number;
};

export type ExploreInterest = {
  from: string;
  to: string;
  /** Gesetzter Sprachfilter (zweistellig) oder null. Andere Filter kennt diese Zählung nicht. */
  lang: string | null;
  totals: {
    searches: number;
    empty: number;
    category: number;
    region: number;
    idea: number;
    spot: number;
    /** Suchen je Plattform (nur Tageszahlen; Monatszahlen kennen keine Plattform). */
    searchesWeb: number;
    searchesApp: number;
  };
  searches: WordRow[];
  empty: WordRow[];
  hiddenWords: number;
  /**
   * Vor diesem Tag gibt es Suchwörter nur noch als ganze Monate (Frist 90 Tage): je Wort ab 5 Suchen, die Summen
   * vollständig. Mit Sprachfilter fehlt dieser Teil ganz. null = der Zeitraum liegt ganz in den Tageszahlen.
   */
  wordsDailyFrom: string | null;
  categories: InterestRow[];
  regions: InterestRow[];
  ideas: { key: string; label: string; opens: number }[];
  seasons: { summer: number; winter: number; switchSummer: number; switchWinter: number };
  /** Kategorien und Regionen mit dem meisten Interesse je Spot (die Lücken), höchstens 5. */
  gaps: InterestRow[];
};

function withDemand(rows: Row[], labels: Map<string, string>): InterestRow[] {
  return rows.map((r) => {
    const demand = r.opens + r.spotViews;
    return { ...r, label: labels.get(r.key) ?? r.key, demand, perSpot: r.spots > 0 ? demand / r.spots : demand };
  });
}

/**
 * Lücken: Kachel mit genug Interesse (mindestens 10, sonst ist es Rauschen), sortiert nach Interesse je Spot. Ohne
 * Spot steht sie ganz oben. So zeigt die Liste, wo neue Spots am meisten bringen.
 */
export function pickGaps(rows: InterestRow[], max = 5): InterestRow[] {
  return rows
    .filter((r) => r.demand >= 10)
    .sort((a, b) => (a.spots === 0) !== (b.spots === 0) ? (a.spots === 0 ? -1 : 1) : b.perSpot - a.perSpot)
    .slice(0, max);
}

async function labels(): Promise<{ cats: Map<string, string>; regions: Map<string, string>; ideas: Map<string, string> }> {
  const svc = createServiceClient();
  const [c, r, i] = await Promise.all([
    svc.from("categories").select("key, title_translations"),
    svc.from("explore_regions").select("key, texts"),
    svc.from("explore_ideas").select("key, texts"),
  ]);
  const de = (v: unknown, field: string): string | null => {
    const t = (v as Record<string, Record<string, unknown>> | null)?.de?.[field];
    return typeof t === "string" && t ? t : null;
  };
  const cats = new Map<string, string>();
  for (const row of (c.data ?? []) as { key: string; title_translations: Record<string, string> | null }[]) {
    const title = row.title_translations?.de;
    if (title && !cats.has(row.key)) cats.set(row.key, title);
  }
  const regions = new Map<string, string>();
  for (const row of (r.data ?? []) as { key: string; texts: unknown }[]) {
    regions.set(row.key, de(row.texts, "name") ?? row.key);
  }
  const ideas = new Map<string, string>();
  for (const row of (i.data ?? []) as { key: string; texts: unknown }[]) {
    ideas.set(row.key, de(row.texts, "title") ?? row.key);
  }
  return { cats, regions, ideas };
}

/** Auswertung für einen Zeitraum (YYYY-MM-DD, beide eingeschlossen). null = kein Admin oder noch keine Migration. */
export async function getExploreInterest(
  from: string,
  to: string,
  opts: { lang?: string | null; platform?: "web" | "app" | null } = {},
): Promise<ExploreInterest | null> {
  if (!(await getAdminUserId())) return null;
  const [{ data, error }, names] = await Promise.all([
    createServiceClient().rpc("explore_interest_summary", {
      p_from: from,
      p_to: to,
      p_lang: opts.lang ?? null,
      p_platform: opts.platform ?? null,
      p_k: K_WORDS,
    }),
    labels(),
  ]);
  if (error || !data) return null;
  const d = data as {
    totals: ExploreInterest["totals"];
    searches: WordRow[];
    empty: WordRow[];
    hiddenWords: number;
    wordsDailyFrom: string | null;
    categories: Row[];
    regions: Row[];
    ideas: { key: string; opens: number }[];
    seasons: ExploreInterest["seasons"];
  };
  const categories = withDemand(d.categories, names.cats).filter((r) => r.demand > 0 || r.spots > 0);
  const regions = withDemand(d.regions, names.regions);
  return {
    from,
    to,
    lang: opts.lang ?? null,
    totals: d.totals,
    searches: d.searches,
    empty: d.empty,
    hiddenWords: d.hiddenWords,
    wordsDailyFrom: d.wordsDailyFrom ?? null,
    categories,
    regions,
    ideas: d.ideas.map((i) => ({ ...i, label: names.ideas.get(i.key) ?? i.key })),
    seasons: d.seasons,
    gaps: pickGaps([...categories, ...regions]),
  };
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/**
 * Dieselben Zahlen als kurzer Text, für die KI-Auswertung und zum Kopieren in eine andere KI. Feste Reihenfolge und
 * feste Bezeichnungen, damit Menschen und Modelle es gleich lesen. Enthält nur, was das Dashboard auch zeigt.
 */
export function exploreInterestText(x: ExploreInterest): string {
  const t = x.totals;
  const words = (rows: WordRow[], field: "searches" | "empty") =>
    rows.slice(0, 15).map((r) => `${r.key} ${r[field]}`).join(", ") || "—";
  const rows = (list: InterestRow[]) =>
    list
      .filter((r) => r.demand > 0)
      .slice(0, 12)
      .map((r) => `${r.label} ${r.demand} (Spots ${r.spots})`)
      .join(", ") || "—";
  const seasonTotal = x.seasons.summer + x.seasons.winter;
  return [
    `ENTDECKEN (${x.from} bis ${x.to}, nur Zahlen ohne Personenbezug; Suchen im Web ${t.searchesWeb}, in der App ${t.searchesApp})`,
    `Suchen ${t.searches}, davon ohne Treffer ${t.empty} (${pct(t.empty, t.searches)} %)`,
    `Häufigste Suchwörter (ab ${K_WORDS} Suchen): ${words(x.searches, "searches")}`,
    `Suchwörter ohne Treffer (ab ${K_WORDS}): ${words(x.empty, "empty")}`,
    x.hiddenWords > 0 ? `Seltene Suchwörter verborgen: ${x.hiddenWords}` : "",
    x.lang ? `Nur Sprache ${x.lang}` : "",
    x.wordsDailyFrom
      ? x.lang
        ? `Achtung: Suchwörter erst ab ${x.wordsDailyFrom} (davor gibt es keine Sprache mehr)`
        : `Achtung: Vor ${x.wordsDailyFrom} zählen Suchwörter als ganze Kalendermonate, einzeln nur ab 5 Suchen im Monat`
      : "",
    `Interesse je Kategorie (Kachel + Spot-Aufrufe): ${rows(x.categories)}`,
    `Interesse je Region (Kachel + Spot-Aufrufe): ${rows(x.regions)}`,
    `Ideen geöffnet: ${x.ideas.slice(0, 10).map((i) => `${i.label} ${i.opens}`).join(", ") || "—"}`,
    `Saison: Sommer ${pct(x.seasons.summer, seasonTotal)} %, Winter ${pct(x.seasons.winter, seasonTotal)} % (Umschalten auf Sommer ${x.seasons.switchSummer}, auf Winter ${x.seasons.switchWinter})`,
    `Lücken (viel Interesse je Spot): ${x.gaps.map((g) => `${g.label} ${g.demand} bei ${g.spots} Spots`).join("; ") || "—"}`,
  ]
    .filter(Boolean)
    .join("\n");
}
