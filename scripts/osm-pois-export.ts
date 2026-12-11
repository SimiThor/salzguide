// Einmaliger Auszug aus OpenStreetMap für den Spot-Ablauf im Admin:
// Hütten und Trinkwasser (Vorschläge „Am Weg"), benannte Seen (Seename am Spot) und die
// Stadtteile der Stadt Salzburg (Gegend).
//
//   npm run osm:export
//
// Schreibt src/data/osm-pois.json. Die App fragt OSM nie zur Laufzeit ab: Der öffentliche
// Overpass-Dienst war beim Bau mehrmals überlastet (11.12.2026). Neu ziehen, wenn sich in
// der Gegend viel getan hat (selten). Daten © OpenStreetMap-Mitwirkende, ODbL.

import fs from "node:fs";
import facts from "@/lib/facts-i18n.json";
import { SEARCH_BOX, inSearchArea } from "@/lib/spot-create";

const SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
const BOX = `${SEARCH_BOX.south},${SEARCH_BOX.west},${SEARCH_BOX.north},${SEARCH_BOX.east}`;
const OUT = "src/data/osm-pois.json";

type El = {
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  members?: { role: string; geometry?: { lat: number; lon: number }[] }[];
};

async function overpass(query: string): Promise<El[]> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = SERVERS[attempt % SERVERS.length];
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "salzguide-admin-export" },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout(240_000),
      });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith("{")) return (JSON.parse(text) as { elements: El[] }).elements;
      console.warn(`  ${url}: HTTP ${res.status}, neuer Versuch`);
    } catch (e) {
      console.warn(`  ${url}: ${(e as Error).message}, neuer Versuch`);
    }
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  throw new Error("Overpass nicht erreichbar");
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

// Douglas-Peucker in Grad (für Uferlinien reicht das; ~0,0002° ≈ 15–20 m).
function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ay, ax] = pts[a];
    const [by, bx] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let best = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      // Geschlossener Ring: Anfang = Ende, dann zählt der Abstand zum Anfangspunkt.
      const d = len < 1e-12
        ? Math.hypot(pts[i][1] - ax, pts[i][0] - ay)
        : Math.abs(dy * (pts[i][1] - ax) - dx * (pts[i][0] - ay)) / len;
      if (d > best) { best = d; idx = i; }
    }
    if (best > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function pos(e: El): [number, number] | null {
  const lat = e.lat ?? e.center?.lat;
  const lon = e.lon ?? e.center?.lon;
  return lat == null || lon == null ? null : [r5(lat), r5(lon)];
}

async function main() {
  console.log("Hütten …");
  const hutsRaw = await overpass(`[out:json][timeout:200];(
    nwr["tourism"~"^(alpine_hut|wilderness_hut)$"](${BOX});
    nwr["amenity"="shelter"]["shelter_type"="basic_hut"](${BOX});
    nwr["amenity"~"^(restaurant|cafe|biergarten)$"]["name"~"(^|[ -])alm|alm($|[ -])|h(ü|ue)tt",i](${BOX});
  );out center tags;`);
  const huts: [number, number, string, string][] = [];
  for (const e of hutsRaw) {
    const p = pos(e);
    const t = e.tags ?? {};
    if (!p || !inSearchArea(p[0], p[1])) continue;
    const sub =
      t.tourism === "wilderness_hut" ? "self"
      : t.amenity === "shelter" ? "shelter"
      : t.tourism === "alpine_hut" && t.amenity == null && /self|selbst/i.test(t.self_catering ?? "") ? "self"
      : "staffed";
    huts.push([p[0], p[1], sub, (t.name ?? "").trim()]);
  }

  console.log("Wasser …");
  const waterRaw = await overpass(`[out:json][timeout:200];(
    node["amenity"="drinking_water"](${BOX});
    node["man_made"="water_tap"]["drinking_water"!="no"](${BOX});
    node["amenity"="fountain"]["drinking_water"="yes"](${BOX});
    node["natural"="spring"]["drinking_water"="yes"](${BOX});
  );out body;`);
  const water: [number, number, string, string][] = [];
  for (const e of waterRaw) {
    const p = pos(e);
    const t = e.tags ?? {};
    if (!p || !inSearchArea(p[0], p[1]) || t.drinking_water === "no") continue;
    water.push([p[0], p[1], t.natural === "spring" ? "spring" : "fountain", (t.name ?? "").trim()]);
  }

  console.log("Seen …");
  const lakeRaw = await overpass(`[out:json][timeout:220];(
    way["natural"="water"]["name"]["water"!~"^(river|stream|canal|ditch|drain|wastewater|basin|fishpass)$"](${BOX});
    relation["natural"="water"]["name"]["water"!~"^(river|stream|canal|ditch|drain|wastewater|basin|fishpass)$"](${BOX});
  );out geom;`);
  const lakes: [string, [number, number][][]][] = [];
  for (const e of lakeRaw) {
    const name = (e.tags?.name ?? "").trim();
    if (!name) continue;
    const rings =
      e.type === "way"
        ? [e.geometry ?? []]
        : (e.members ?? []).filter((m) => m.role !== "inner").map((m) => m.geometry ?? []);
    const lines = rings
      .map((g) => simplify(g.map((q) => [r5(q.lat), r5(q.lon)] as [number, number]), 0.0002))
      .filter((g) => g.length >= 2);
    if (!lines.some((g) => g.some(([la, lo]) => inSearchArea(la, lo)))) continue;
    lakes.push([name, lines]);
  }

  // Stadtteile der Stadt Salzburg (Verwaltungsgrenzen Stufe 10): Die Kartendienste nennen
  // dort nur „Salzburg", die Spots tragen aber Altstadt, Neustadt, Hellbrunn …
  console.log("Stadtteile …");
  const cityNames = new Set((facts.AREA_GROUPS as Record<string, string[]>)["Stadt Salzburg"]);
  const alias: Record<string, string> = { "Salzburg Süd": "Salzburg-Süd" };
  const distRaw = await overpass(`[out:json][timeout:120];
    relation["boundary"="administrative"]["admin_level"="10"](47.75,12.97,47.87,13.13);out geom;`);
  const districts: [string, [number, number][][]][] = [];
  for (const e of distRaw) {
    const raw = (e.tags?.name ?? "").trim();
    const name = alias[raw] ?? raw;
    if (!cityNames.has(name)) continue;
    const rings = (e.members ?? [])
      .filter((m) => m.role === "outer")
      .map((m) => simplify((m.geometry ?? []).map((q) => [r5(q.lat), r5(q.lon)] as [number, number]), 0.0001))
      .filter((g) => g.length >= 2);
    if (rings.length) districts.push([name, rings]);
  }

  fs.mkdirSync("src/data", { recursive: true });
  const data = {
    source: "© OpenStreetMap-Mitwirkende, ODbL 1.0",
    fetched: new Date().toISOString().slice(0, 10),
    huts,
    water,
    lakes,
    districts,
  };
  fs.writeFileSync(OUT, JSON.stringify(data));
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`${OUT}: ${huts.length} Hütten, ${water.length} Wasserstellen, ${lakes.length} Seen, ${districts.length} Stadtteile, ${kb} KB`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
