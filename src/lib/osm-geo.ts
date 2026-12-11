// Reine Geometrie über den OSM-Auszug (src/data/osm-pois.json, scripts/osm-pois-export.ts):
// Hütten und Trinkwasser an einer Route, See und Stadtteil an einem Punkt. Ohne Daten-Import,
// damit Prüfskripte und Server dieselben Funktionen nutzen; die Daten reicht lib/osm-pois.ts.

/** [lat, lng, Untertyp, Name] */
export type OsmPoint = [number, number, string, string];
/** [Name, Linienzüge aus [lat, lng]] (Uferlinien bzw. Grenzen, je OSM-Weg ein Zug) */
export type OsmShape = [string, [number, number][][]];

export type OsmData = {
  source: string;
  fetched: string;
  huts: OsmPoint[];
  water: OsmPoint[];
  lakes: OsmShape[];
  districts: OsmShape[];
};

export type RoutePoi = {
  kind: "hut" | "water";
  subtype: string;
  name: string;
  lat: number;
  lng: number;
  /** Abstand zur Route in Metern */
  offM: number;
  /** Lage entlang der Route, 0 = Start, 1 = Ziel (für die Reihenfolge in der Liste) */
  at: number;
};

const M_PER_DEG_LAT = 111_320;

/** Lokale Ebene um eine Breite: Grad in Meter. Für Abstände bis wenige km genau genug. */
function scale(lat: number) {
  return { x: M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180), y: M_PER_DEG_LAT };
}

/** Abstand Punkt P zu Strecke AB in Metern, dazu der Anteil t entlang AB. */
function segDist(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
  s: { x: number; y: number },
): { d: number; t: number } {
  const ax = aLng * s.x;
  const ay = aLat * s.y;
  const bx = bLng * s.x;
  const by = bLat * s.y;
  const px = pLng * s.x;
  const py = pLat * s.y;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t };
}

/**
 * Hütten und Wasserstellen höchstens `maxM` neben der Route ([lng, lat] wie überall bei
 * Routen). Sortiert nach der Lage entlang der Route, je Art höchstens `limit`.
 */
export function poisAlongRoute(
  data: Pick<OsmData, "huts" | "water">,
  line: [number, number][],
  maxM = 80,
  limit = 8,
): RoutePoi[] {
  if (!Array.isArray(line) || line.length < 2) return [];
  const lats = line.map((p) => p[1]);
  const lngs = line.map((p) => p[0]);
  const s = scale(lats[0]);
  const padLat = maxM / s.y;
  const padLng = maxM / s.x;
  const box = {
    s: Math.min(...lats) - padLat,
    n: Math.max(...lats) + padLat,
    w: Math.min(...lngs) - padLng,
    e: Math.max(...lngs) + padLng,
  };
  // Kumulierte Länge, damit „at" ein Anteil der ganzen Route ist.
  const cum = [0];
  for (let i = 1; i < line.length; i++) {
    cum.push(cum[i - 1] + Math.hypot((lngs[i] - lngs[i - 1]) * s.x, (lats[i] - lats[i - 1]) * s.y));
  }
  const total = cum[cum.length - 1] || 1;

  const near = (pts: OsmPoint[], kind: RoutePoi["kind"]): RoutePoi[] => {
    const out: RoutePoi[] = [];
    for (const [lat, lng, subtype, name] of pts) {
      if (lat < box.s || lat > box.n || lng < box.w || lng > box.e) continue;
      let best = Infinity;
      let at = 0;
      for (let i = 1; i < line.length; i++) {
        const r = segDist(lat, lng, lats[i - 1], lngs[i - 1], lats[i], lngs[i], s);
        if (r.d < best) {
          best = r.d;
          at = (cum[i - 1] + r.t * (cum[i] - cum[i - 1])) / total;
        }
      }
      if (best <= maxM) out.push({ kind, subtype, name, lat, lng, offM: Math.round(best), at });
    }
    // Hin und retour: Dieselbe Hütte liegt am Hin- und am Rückweg, gezählt wird sie einmal
    // (die Schleife oben nimmt ohnehin den nächsten Abschnitt). Gleiche Stelle doppelt in
    // OSM (Knoten und Gebäude): nach 25 m zusammenfassen.
    const dedup: RoutePoi[] = [];
    for (const p of out.sort((a, b) => a.offM - b.offM)) {
      if (dedup.some((q) => Math.hypot((q.lng - p.lng) * s.x, (q.lat - p.lat) * s.y) < 25)) continue;
      dedup.push(p);
    }
    return dedup.slice(0, limit);
  };
  return [...near(data.huts, "hut"), ...near(data.water, "water")].sort((a, b) => a.at - b.at);
}

/**
 * Liegt der Punkt in der Fläche? Strahl nach Osten über ALLE Strecken der Züge: Die Parität
 * stimmt auch, wenn OSM eine Grenze in mehrere Wege teilt (die Strecken sind dieselben).
 */
function insideShape(lat: number, lng: number, lines: [number, number][][]): boolean {
  let inside = false;
  for (const g of lines) {
    for (let i = 1; i < g.length; i++) {
      const [aLat, aLng] = g[i - 1];
      const [bLat, bLng] = g[i];
      if (aLat > lat !== bLat > lat) {
        const x = aLng + ((lat - aLat) / (bLat - aLat)) * (bLng - aLng);
        if (x > lng) inside = !inside;
      }
    }
  }
  return inside;
}

function shapeDist(lat: number, lng: number, lines: [number, number][][]): number {
  const s = scale(lat);
  let best = Infinity;
  for (const g of lines) {
    for (let i = 1; i < g.length; i++) {
      const r = segDist(lat, lng, g[i - 1][0], g[i - 1][1], g[i][0], g[i][1], s);
      if (r.d < best) best = r.d;
    }
  }
  return best;
}

/**
 * Seename für einen Spot: der See, in dem oder bis `maxM` neben dem einer der Punkte liegt
 * (Pin, oder Start, Wendepunkt und Ziel einer Route). Ohne See in der Nähe: "".
 * 500 m, weil Aussichtspunkte über dem Ufer liegen (Fuschlsee Steg: rund 400 m vom Wasser).
 */
export function lakeNear(
  lakes: OsmShape[],
  points: { lat: number; lng: number }[],
  maxM = 500,
): string {
  let bestName = "";
  let best = Infinity;
  for (const [name, lines] of lakes) {
    for (const p of points) {
      // Grob vorsortieren: Liegt der Punkt weit vom ersten Uferpunkt, lohnt die Rechnung nicht
      // (der größte See im Gebiet, der Chiemsee, ist rund 15 km lang).
      const f = lines[0]?.[0];
      if (!f || Math.abs(f[0] - p.lat) > 0.2 || Math.abs(f[1] - p.lng) > 0.3) continue;
      const d = insideShape(p.lat, p.lng, lines) ? 0 : shapeDist(p.lat, p.lng, lines);
      if (d < best) {
        best = d;
        bestName = name;
      }
    }
  }
  return best <= maxM ? bestName : "";
}

/** Stadtteil der Stadt Salzburg, in dem der Punkt liegt, sonst "". */
export function districtAt(districts: OsmShape[], lat: number, lng: number): string {
  for (const [name, lines] of districts) if (insideShape(lat, lng, lines)) return name;
  return "";
}
