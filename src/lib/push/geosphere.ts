import "server-only";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Wettervorhersage für die Mitteilungen: GeoSphere Austria, Modell nwp-v2-1h-1km.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// WARUM GEOSPHERE: Kommerzielle Nutzung ist erlaubt (CC BY 4.0, Quellenhinweis „Wetterdaten:
// GeoSphere Austria"), das Raster hat 1 km und ist für die Alpen gerechnet. Open-Meteo ist im
// Gratis-Tarif nur nichtkommerziell (Entscheidung Anton 05.12.2026, doku/MITTEILUNGEN.md).
//
// GRENZEN: 5 Abrufe pro Sekunde, 240 pro Stunde. Ein Abruf nimmt viele Punkte auf einmal
// (lat_lon mehrfach), darum braucht ein Planungslauf nur eine Handvoll Abrufe. Wir rufen
// nacheinander mit Pause ab und wiederholen zweimal bei 429, 5xx oder Zeitüberschreitung. An schlechten
// Tagen braucht GeoSphere 30 bis 40 Sekunden für eine Antwort (29.12.2026), darum die lange Geduld.
//
// WAS DIE API LIEFERT: Werte je Stunde, jeweils für die abgelaufene Stunde (sund = Sekunden
// Sonne in dieser Stunde, tp/sf = Niederschlag/Schnee in kg/m² = mm Wasser). Vergangene Stunden
// gibt es NICHT: Die Reihe beginnt bei der aktuellen Stunde (geprüft 05.12.2026). Darum rechnen
// die Bedingungen „Neuschnee" und „frisch gewaschene Luft" ab jetzt bis morgen früh.

const BASE = "https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/nwp-v2-1h-1km";
const PARAMS = ["sund", "tcc", "2t", "2r", "tp", "sf"] as const;
/** Punkte je Abruf. Hält die URL kurz (rund 30 Zeichen je Punkt). */
export const POINTS_PER_REQUEST = 40;
const TIMEOUT_MS = 45_000;
/** Pausen vor dem zweiten und dritten Versuch. */
const RETRY_PAUSES_MS = [2_000, 5_000];
/** Alle Abrufe eines Laufs zusammen: Der Planer braucht danach noch Zeit (maxDuration der Route ist 300 s). */
export const FORECAST_BUDGET_MS = 180_000;
const PAUSE_MS = 400;

export type GeoPoint = { key: string; lat: number; lng: number };

/** Stundenreihe an einem Punkt. `t` = Ende der Stunde (ms seit 1970, UTC). */
export type HourSeries = {
  t: number[];
  /** Sonnenschein in Sekunden je Stunde (0 bis 3600). */
  sund: number[];
  /** Bewölkung in Prozent. */
  tcc: number[];
  /** Temperatur 2 m in °C. */
  t2: number[];
  /** Relative Luftfeuchte 2 m in Prozent. */
  rh: number[];
  /** Niederschlag gesamt in mm je Stunde. */
  tp: number[];
  /** Schneefall in mm Wasser je Stunde (≈ cm Neuschnee). */
  sf: number[];
};

export type ForecastResult = {
  /** Modelllauf, aus dem die Werte stammen (ISO). */
  referenceTime: string | null;
  series: Map<string, HourSeries>;
  /** Punkte, für die nichts kam (Abruf fehlgeschlagen). Der Planer lässt sie aus. */
  missing: string[];
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Sonne, Regen, Schnee: null/NaN wird 0 (eine fehlende Stunde zählt nicht als Sonne oder Regen). */
function num(v: unknown): number {
  return isNum(v) ? v : 0;
}

/**
 * Antwort von GeoSphere in Reihen je Punkt zerlegen. Die Reihenfolge der Features entspricht
 * der Reihenfolge der lat_lon-Parameter; die Koordinaten der Antwort sind auf das Raster
 * gerundet und taugen darum nicht zum Zuordnen. Passt die Anzahl nicht, gilt der Abruf als kaputt.
 */
export function parseGeoJson(body: unknown, points: GeoPoint[]): { referenceTime: string | null; series: Map<string, HourSeries> } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { reference_time?: unknown; timestamps?: unknown; features?: unknown };
  if (!Array.isArray(b.timestamps) || !Array.isArray(b.features)) return null;
  if (b.features.length !== points.length) return null;
  const t = b.timestamps.map((s) => Date.parse(String(s)));
  if (t.some((x) => !Number.isFinite(x))) return null;
  const series = new Map<string, HourSeries>();
  b.features.forEach((f, i) => {
    const p = (f as { properties?: { parameters?: Record<string, { data?: unknown[] }> } }).properties?.parameters ?? {};
    const raw = (name: string, k: number) => p[name]?.data?.[k];
    // Fehlen Wolken, Temperatur oder Feuchte, fällt die ganze Stunde weg: Als 0 gelesen wären das
    // wolkenlos, 0 Grad und trocken, und „klare Sicht" oder „Nebel" träfe zu, ohne dass jemand es
    // gemessen hat. Lieber keine Mitteilung als eine falsche (windowStats zählt die Stunden).
    const keep = t.map((_, k) => k).filter((k) => isNum(raw("tcc", k)) && isNum(raw("2t", k)) && isNum(raw("2r", k)));
    const col = (name: string) => keep.map((k) => num(raw(name, k)));
    series.set(points[i].key, {
      t: keep.map((k) => t[k]),
      sund: col("sund").map((v) => Math.min(3600, Math.max(0, v))),
      tcc: col("tcc"),
      t2: col("2t"),
      rh: col("2r"),
      tp: col("tp").map((v) => Math.max(0, v)),
      sf: col("sf").map((v) => Math.max(0, v)),
    });
  });
  return { referenceTime: typeof b.reference_time === "string" ? b.reference_time : null, series };
}

export function forecastUrl(points: GeoPoint[]): string {
  const q = new URLSearchParams();
  q.set("parameters", PARAMS.join(","));
  for (const p of points) q.append("lat_lon", `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`);
  q.set("output_format", "geojson");
  return `${BASE}?${q.toString()}`;
}

async function fetchChunk(points: GeoPoint[], fetchImpl: FetchLike, deadline: number): Promise<ReturnType<typeof parseGeoJson>> {
  for (let attempt = 0; attempt <= RETRY_PAUSES_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_PAUSES_MS[attempt - 1]);
    const left = deadline - Date.now();
    if (left <= 0) return null;
    try {
      const res = await fetchImpl(forecastUrl(points), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, left)),
        cache: "no-store",
      });
      if (res.ok) return parseGeoJson(await res.json(), points);
      // 429/5xx: mit Pause wiederholen. 4xx sonst: Anfrage ist falsch, Wiederholen hilft nicht.
      if (res.status !== 429 && res.status < 500) return null;
    } catch {
      /* Zeitüberschreitung oder Netz: wiederholen */
    }
  }
  return null;
}

/**
 * Vorhersage für viele Punkte. Wirft nie: Was nicht kam, steht in `missing`, und der Planer
 * schickt für diese Punkte nichts. Lieber keine Mitteilung als eine falsche.
 */
export async function fetchForecast(points: GeoPoint[], fetchImpl: FetchLike = fetch, budgetMs = FORECAST_BUDGET_MS): Promise<ForecastResult> {
  const deadline = Date.now() + budgetMs;
  const valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const series = new Map<string, HourSeries>();
  const missing = points.filter((p) => !valid.includes(p)).map((p) => p.key);
  let referenceTime: string | null = null;
  for (let i = 0; i < valid.length; i += POINTS_PER_REQUEST) {
    const chunk = valid.slice(i, i + POINTS_PER_REQUEST);
    if (i > 0) await sleep(PAUSE_MS);
    const r = await fetchChunk(chunk, fetchImpl, deadline);
    if (!r) {
      missing.push(...chunk.map((p) => p.key));
      continue;
    }
    referenceTime ??= r.referenceTime;
    for (const [k, v] of r.series) series.set(k, v);
  }
  return { referenceTime, series, missing };
}
