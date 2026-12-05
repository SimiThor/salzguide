import "server-only";

import { createHash } from "node:crypto";
import { bearingBetween, haversineMeters, routeCumulativeMeters, toLocalM } from "../geo";
import type { LngLat, NormalizedRoute, RouteSource, RouteStep } from "./types";

// Was jeder Adapter gleich macht: Linie säubern, Strecke aufsummieren, Eingabepunkte auf
// die Linie legen, Kurse rechnen, Schritte abschliessen. Der Adapter liefert nur Linie und
// rohe Manöver (Index + Art + Winkel). Damit gilt für jeden Anbieter dasselbe Verfahren,
// auch wenn er einmal wechselt (docs/42, Abschnitt 2).

/** Ein Manöver, wie es ein Adapter erkennt: an welchem Punkt, welche Art, welcher Winkel. */
export type RawManeuver = {
  index: number;
  type: RouteStep["type"];
  modifier?: RouteStep["modifier"];
  /** Abbiegewinkel in Grad, -180 bis 180, positiv = rechts. */
  angleDeg: number;
  exit?: number;
};

// Obergrenze wie cleanRouteGeo (tour-route.ts): mehr Stützpunkte sind keine Runde mehr.
export const MAX_GEOMETRY_POINTS = 10_000;

// Für den Kurs VOR einem Manöver so weit zurückschauen: Ein einzelnes 2-m-Stück an der
// Kreuzung ist sonst Zufall der Kartierung.
const BEARING_LOOKBACK_M = 12;

/** Ein Eingabepunkt gilt ab diesem Abstand als "auf der Linie". */
const WAYPOINT_SNAP_M = 30;
/** Nach dem ersten Treffer so weit nach dem nächsten Minimum suchen (Kreuzung, Platz). */
const WAYPOINT_SETTLE_M = 150;
/** Ab hier bekommt der Admin eine Warnung: Der Punkt liegt neben jedem Weg. */
const WAYPOINT_WARN_M = 60;

/** Doppelte Punkte hintereinander raus, mit Abbildung alter Index -> neuer Index. */
export function dedupe(points: LngLat[]): { geometry: LngLat[]; indexMap: number[] } {
  const geometry: LngLat[] = [];
  const indexMap: number[] = [];
  for (const p of points) {
    const last = geometry[geometry.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) geometry.push(p);
    indexMap.push(geometry.length - 1);
  }
  return { geometry, indexMap };
}

/** Fingerabdruck der Linie (6 Nachkommastellen ≈ 0,1 m). */
export function lineHashOf(geometry: LngLat[]): string {
  const h = createHash("sha256");
  for (const [lng, lat] of geometry) h.update(`${lng.toFixed(6)},${lat.toFixed(6)};`);
  return h.digest("hex").slice(0, 32);
}

function segmentHit(p: [number, number], a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { t, d: Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)) };
}

/**
 * Jeden Eingabepunkt auf die Linie legen, in Reihenfolge und nie vor dem vorigen. Genommen
 * wird die ERSTE Stelle, an der die Linie dem Punkt nahe kommt (innerhalb 150 m danach das
 * Minimum), nicht die global nächste: Auf einer Rundtour liegt das Ende am Start, und auf
 * einem Stichweg liegen Hin- und Rückweg übereinander. Mapbox lieferte die Stellen als
 * via_waypoints mit; BRouter nicht, deshalb hier.
 */
export function projectWaypoints(
  geometry: LngLat[],
  alongM: number[],
  points: LngLat[],
): { alongM: number[]; offM: number[] } {
  const out: number[] = [];
  const off: number[] = [];
  const total = alongM[alongM.length - 1] ?? 0;
  let seg0 = 0;
  let prevAlong = 0;
  points.forEach((pt, k) => {
    if (k === 0) {
      out.push(0);
      off.push(0);
      return;
    }
    const lat0 = pt[1];
    const p = toLocalM(pt, lat0);
    let best: { seg: number; along: number; d: number } | null = null;
    let firstHitAlong: number | null = null;
    for (let i = seg0; i < geometry.length - 1; i++) {
      const { t, d } = segmentHit(p, toLocalM(geometry[i], lat0), toLocalM(geometry[i + 1], lat0));
      const along = alongM[i] + t * (alongM[i + 1] - alongM[i]);
      if (along < prevAlong - 1e-6) continue;
      if (firstHitAlong != null && along > firstHitAlong + WAYPOINT_SETTLE_M) break;
      if (!best || d < best.d) best = { seg: i, along, d };
      if (firstHitAlong == null && d <= WAYPOINT_SNAP_M) firstHitAlong = along;
    }
    // Der letzte Punkt ist das Ende der Linie, egal wie weit der Weg davor endet.
    const along = k === points.length - 1 ? total : (best?.along ?? prevAlong);
    out.push(along);
    off.push(best?.d ?? Infinity);
    if (best) seg0 = best.seg;
    prevAlong = along;
  });
  return { alongM: out, offM: off };
}

/**
 * Höhen auf die gesäuberte Linie übertragen: Je neuem Punkt die Höhe seines ersten
 * Rohpunkts. Fehlt irgendwo eine Höhe, gibt es keine Reihe (null), denn ein Profil mit
 * Lücken rechnet falsche Höhenmeter.
 */
function elevationFor(indexMap: number[], count: number, raw: (number | null)[] | null | undefined): number[] | null {
  if (!raw || raw.length !== indexMap.length) return null;
  const out: number[] = new Array(count);
  for (let i = 0; i < indexMap.length; i++) {
    const j = indexMap[i];
    if (out[j] !== undefined) continue;
    const v = raw[i];
    if (v == null || !Number.isFinite(v)) return null;
    out[j] = v;
  }
  return out;
}

function bearingBeforeAt(geometry: LngLat[], alongM: number[], index: number): number {
  if (index <= 0) return geometry.length > 1 ? bearingBetween(geometry[0], geometry[1]) : 0;
  let j = index - 1;
  while (j > 0 && alongM[index] - alongM[j] < BEARING_LOOKBACK_M) j--;
  return bearingBetween(geometry[j], geometry[index]);
}

const norm360 = (deg: number) => Math.round(((deg % 360) + 360) % 360) % 360;

/** Winkel in -180 bis 180, positiv = rechts. */
const norm180 = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/**
 * Abbiegewinkel -> Richtung, für alle Anbieter gleich (BRouter-Hinweise ohne eigene Richtung,
 * Kreisverkehre, die Kreuzung nach einem weggelassenen Stich).
 */
export function modifierFromAngle(angle: number): RouteStep["modifier"] {
  const a = Math.abs(angle);
  const side = angle < 0 ? "left" : "right";
  if (a < 20) return "straight";
  if (a < 60) return `slight ${side}`;
  if (a < 135) return side;
  if (a < 170) return `sharp ${side}`;
  return "uturn";
}

/**
 * Linie + rohe Manöver -> NormalizedRoute. Der Kurs danach ist Kurs davor plus Winkel des
 * Dienstes: Der Dienst misst ihn mit Blick auf die Kreuzung, und turnAngle(before, after)
 * ergibt so genau seinen Winkel. Am Ende steht immer ein "arrive" (wie bei Mapbox), denn
 * stepNav und ManeuverBanner rechnen damit.
 */
// ——— Abbiegung auf die Ecke legen, die in diese Richtung knickt ————————————————————————————
//
// BRouter setzt den Hinweis auf den Knoten der Kreuzung. Läuft die Linie dort über ein paar
// Meter erst zur anderen Seite (Treppe, versetzter Platz), hörte der Gast „links“, während
// die Linie vor ihm nach rechts knickt (Hausrunde 5051 m, 05.12.2026: „links“ 11 m vor der
// Ecke, an der es wirklich links geht). Knickt die Linie am Hinweis deutlich zur ANDEREN Seite
// (ab SNAP_MISMATCH_DEG), kommt der Hinweis auf die nächste Ecke innerhalb von SNAP_TURN_M,
// die deutlich (ab SNAP_CORNER_DEG) in seine Richtung knickt. Gibt es keine, bleibt er. Nur
// für `turn` (rechts/links): „Halten“ an einer Gabel meint den Ast, nicht den Knick.
const SNAP_TURN_M = 15;
const SNAP_MISMATCH_DEG = 15;
const SNAP_CORNER_DEG = 30;
const SIDE: Partial<Record<NonNullable<RouteStep["modifier"]>, number>> = {
  left: -1,
  "slight left": -1,
  "sharp left": -1,
  right: 1,
  "slight right": 1,
  "sharp right": 1,
};

/** Knick der Linie an einem Punkt (Grad, negativ = links). */
function cornerAngle(geometry: LngLat[], i: number): number {
  if (i <= 0 || i >= geometry.length - 1) return 0;
  return norm180(bearingBetween(geometry[i], geometry[i + 1]) - bearingBetween(geometry[i - 1], geometry[i]));
}

/** Index der Ecke für einen Abbiege-Hinweis (siehe oben); `taken`: dort steht schon ein Schritt. */
export function snapTurnToCorner(
  geometry: LngLat[],
  alongM: number[],
  index: number,
  modifier: RouteStep["modifier"],
  taken: Set<number> = new Set(),
): number {
  const side = modifier ? SIDE[modifier] : undefined;
  if (!side) return index;
  if (cornerAngle(geometry, index) * side > -SNAP_MISMATCH_DEG) return index;
  let best = -1;
  for (let j = index - 1; j > 0 && alongM[index] - alongM[j] <= SNAP_TURN_M; j--) {
    if (!taken.has(j) && cornerAngle(geometry, j) * side >= SNAP_CORNER_DEG) {
      best = j;
      break;
    }
  }
  for (let j = index + 1; j < geometry.length - 1 && alongM[j] - alongM[index] <= SNAP_TURN_M; j++) {
    if (!taken.has(j) && cornerAngle(geometry, j) * side >= SNAP_CORNER_DEG) {
      if (best < 0 || alongM[j] - alongM[index] < alongM[index] - alongM[best]) best = j;
      break;
    }
  }
  return best < 0 ? index : best;
}

export function finishRoute(input: {
  rawGeometry: LngLat[];
  maneuvers: RawManeuver[];
  points: LngLat[];
  durationS: number | null;
  ascentM: number | null;
  source: RouteSource;
  warnings?: string[];
  /** Name je Eingabepunkt für die Hinweise; ohne: "Punkt N". */
  labels?: string[];
  /** Höhe je Punkt von rawGeometry; fehlt eine, gilt die ganze Reihe als nicht geliefert. */
  rawElevationM?: (number | null)[] | null;
}): NormalizedRoute {
  const { geometry, indexMap } = dedupe(input.rawGeometry);
  const alongM = routeCumulativeMeters(geometry);
  const distanceM = alongM[alongM.length - 1] ?? 0;
  const warnings = [...(input.warnings ?? [])];
  const elevationM = elevationFor(indexMap, geometry.length, input.rawElevationM);

  const nameOf = (k: number) => input.labels?.[k] ?? `Punkt ${k + 1}`;
  const way = projectWaypoints(geometry, alongM, input.points);
  way.offM.forEach((d, k) => {
    if (d > WAYPOINT_WARN_M && Number.isFinite(d))
      warnings.push(`${nameOf(k)} liegt ${Math.round(d)} m neben der berechneten Linie.`);
  });

  const steps: RouteStep[] = [];
  const taken = new Set<number>();
  for (const m of [...input.maneuvers].sort((a, b) => a.index - b.index)) {
    const at = indexMap[m.index];
    if (at == null || at <= 0 || at >= geometry.length - 1) continue;
    const index = m.type === "turn" ? snapTurnToCorner(geometry, alongM, at, m.modifier, taken) : at;
    taken.add(index);
    const before = bearingBeforeAt(geometry, alongM, index);
    steps.push({
      index,
      alongM: alongM[index],
      type: m.type,
      modifier: m.modifier,
      bearingBefore: norm360(before),
      bearingAfter: norm360(before + m.angleDeg),
      distanceM: 0,
      ...(m.exit ? { exit: m.exit } : {}),
    });
  }
  // Eine auf die Ecke gelegte Abbiegung kann hinter dem nächsten Schritt landen.
  steps.sort((a, b) => a.index - b.index);
  const last = geometry.length - 1;
  const finalBearing = norm360(bearingBeforeAt(geometry, alongM, last));
  steps.push({
    index: last,
    alongM: distanceM,
    type: "arrive",
    bearingBefore: finalBearing,
    bearingAfter: finalBearing,
    distanceM: 0,
  });
  for (let i = 0; i < steps.length - 1; i++) steps[i].distanceM = steps[i + 1].alongM - steps[i].alongM;

  // Kehre genau an einem Eingabepunkt: Der Punkt liegt neben dem Weg, den das Profil nimmt,
  // und die Linie macht einen Stich hin und zurück. Mapbox tat an denselben Stellen dasselbe
  // (gemessen 23.10.2026, docs/42 Abschnitt 3); der Admin soll es sehen und den Punkt
  // auf den Weg schieben.
  for (const s of steps) {
    if (s.modifier !== "uturn") continue;
    const k = way.alongM.findIndex((a) => Math.abs(a - s.alongM) < 5);
    if (k > 0) warnings.push(`Kehre bei ${nameOf(k)} (nach ${Math.round(s.alongM)} m): Er liegt neben dem Weg.`);
  }

  return {
    v: 1,
    geometry,
    alongM,
    elevationM,
    distanceM,
    durationS: input.durationS,
    ascentM: input.ascentM,
    steps,
    waypointAlongM: way.alongM,
    lineHash: lineHashOf(geometry),
    source: input.source,
    warnings,
  };
}

// ——— Stiche zu Halten und Wegpunkten ——————————————————————————————————————————————
//
// Liegt ein Halt oder ein Wegpunkt ein Stück neben dem Weg, den das Profil nimmt, fährt der
// Dienst hin und auf DEMSELBEN Weg wieder zurück: ein Stich. Der Gast hörte dort „Links
// abbiegen“, 30 m später „Bitte wenden“ und an der Kreuzung wieder „geradeaus“ (Simons
// Radrunde, Giselakai, 04.12.2026: Die Anzeige wechselte mitten in der Anfahrt von links auf
// rechts). Gemessen am 05.12.2026 auf beiden Runden: 12 Stiche, meist 2 bis 33 m, einer 91 m,
// an jedem kam „Bitte wenden“. Ein Halt wird ohnehin über die Nähe zur Linie erzählt, ein
// Wegpunkt ohne Geschichte soll die Linie nur lenken: Beides braucht den Abstecher nicht.
//
// Weggelassen wird nur, was wirklich hin und zurück auf denselben Punkten läuft und höchstens
// STUB_MAX_M lang ist. Längere Stiche bleiben (ein Halt am Ende einer Sackgasse, den man
// wirklich anfährt), ebenso Start und Ziel. An der Kreuzung, an der der Stich abging, steht
// danach EINE Ansage aus dem Kurs davor und danach. Der Admin bekommt einen Hinweis.

/** Stand der Nachbearbeitung; erhöhen, wenn gespeicherte Routen neu gerechnet werden sollen (2: Stiche, 3: Abbiegung auf die Ecke). */
export const ROUTE_SHAPE = 3;
/**
 * Längster Stich (Kreuzung bis Umkehrpunkt), der weggelassen wird. Am Rad 40 m (gemessen: 2 bis
 * 33 m auf der Radrunde), zu Fuss 20 m (gemessen: 2 bis 19 m auf der Hausrunde): Ein Seitenpfad
 * zu Fuss, der länger ist, wird meist wirklich gegangen (Aussichtspunkt, Hofeinfahrt).
 */
export const STUB_MAX_M = 40;
export const STUB_MAX_WALK_M = 20;
/** Hin- und Rückweg gelten als derselbe Weg, solange ihre Punkte so nah beieinander liegen. */
const STUB_SAME_M = 1;
/** So weit voraus wird der Kurs nach der Kreuzung gemessen (wie BEARING_LOOKBACK_M davor). */
const BEARING_LOOKAHEAD_M = 12;

function bearingAfterAt(geometry: LngLat[], alongM: number[], index: number): number {
  let j = index + 1;
  while (j < geometry.length - 1 && alongM[j] - alongM[index] < BEARING_LOOKAHEAD_M) j++;
  return bearingBetween(geometry[index], geometry[Math.min(j, geometry.length - 1)]);
}

/** Ein gefundener Stich: Kreuzung `from`, Umkehrpunkt `apex`, zurück an der Kreuzung bei `to`. */
export type WaypointStub = { from: number; apex: number; to: number; armM: number; waypoint: number };

/**
 * Stiche an den Eingabepunkten finden (ohne Start und Ziel). Ein Stich ist ein Umkehrpunkt,
 * um den herum die Linie Punkt für Punkt auf sich selbst zurückläuft; seine Kreuzung ist das
 * letzte Paar, das noch übereinanderliegt.
 */
export function findWaypointStubs(
  geometry: LngLat[],
  alongM: number[],
  waypointAlongM: number[],
  maxM: number = STUB_MAX_M,
): WaypointStub[] {
  const out: WaypointStub[] = [];
  const near = (a: LngLat, b: LngLat) => haversineMeters(a, b) <= STUB_SAME_M;
  for (let k = 1; k < waypointAlongM.length - 1; k++) {
    const at = waypointAlongM[k];
    let best: WaypointStub | null = null;
    for (let u = 1; u < geometry.length - 1; u++) {
      if (alongM[u] < at - maxM) continue;
      if (alongM[u] > at + maxM) break;
      if (!near(geometry[u - 1], geometry[u + 1]) || near(geometry[u], geometry[u - 1])) continue;
      let i = u - 1;
      let j = u + 1;
      while (i > 0 && j < geometry.length - 1 && near(geometry[i - 1], geometry[j + 1])) {
        i--;
        j++;
      }
      const armM = alongM[u] - alongM[i];
      if (armM > maxM) continue;
      // Ein Stich, der schon am Start oder erst am Ziel endet, ist keiner (Hin und zurück zum Ziel).
      if (i === 0 || j === geometry.length - 1) continue;
      if (!best || Math.abs(alongM[u] - at) < Math.abs(alongM[best.apex] - at)) best = { from: i, apex: u, to: j, armM, waypoint: k };
    }
    if (best && !out.some((s) => s.apex === best!.apex)) out.push(best);
  }
  // Überlappende Stiche (zwei Halte an Ästen derselben Seitenstraße): nur den ersten nehmen.
  const sorted = out.sort((a, b) => a.from - b.from);
  const kept: WaypointStub[] = [];
  for (const st of sorted) if (!kept.length || st.from > kept[kept.length - 1].to) kept.push(st);
  return kept;
}

/**
 * Stiche (findWaypointStubs) aus Linie, Höhen und Schritten nehmen. `labels` benennen die
 * Eingabepunkte (gleiche Reihenfolge wie waypointAlongM), `maxM` ist der längste Stich
 * (STUB_MAX_M am Rad, STUB_MAX_WALK_M zu Fuss). Ohne Stich kommt die Route unverändert zurück,
 * nur mit `source.shape`.
 *
 * Ein Stich bleibt, wenn die Linie nach dem Weglassen an seiner Kreuzung selbst umkehrt (der
 * Rückweg läuft ein paar Meter daneben, oder zwei Halte an Ästen derselben Seitenstraße): Dort
 * bräuchte es die Wende-Ansage, die mit dem Stich wegfiele.
 */
export function trimWaypointStubs(
  route: NormalizedRoute,
  labels?: string[],
  maxM: number = STUB_MAX_M,
): NormalizedRoute {
  const source = { ...route.source, shape: ROUTE_SHAPE };
  let stubs = findWaypointStubs(route.geometry, route.alongM, route.waypointAlongM, maxM);
  while (stubs.length) {
    const cut = cutStubs(route, stubs);
    if (cut.uturnAt.length) {
      stubs = stubs.filter((_, k) => !cut.uturnAt.includes(k));
      continue;
    }
    const nameOf = (k: number) => labels?.[k] ?? `Punkt ${k + 1}`;
    const oldStubRange = stubs.map((st) => [route.alongM[st.from], route.alongM[st.to]] as const);
    const warnings = [
      // Kehren-Hinweise der weggelassenen Stiche gelten nicht mehr; die der bleibenden schon.
      ...route.warnings.filter((w) => {
        const m = /^Kehre bei .* \(nach (\d+) m\)/.exec(w);
        if (!m) return true;
        const at = Number(m[1]);
        return !oldStubRange.some(([a, b]) => at >= a - 5 && at <= b + 5);
      }),
      ...stubs.map((st) => `${nameOf(st.waypoint)} liegt ${Math.round(st.armM)} m neben dem Weg: Der Abstecher hin und zurück ist weggelassen.`),
    ];
    return {
      ...route,
      ...cut.route,
      // Dauer laut Dienst anteilig (die Anzeige rechnet ihre eigene, docs/42 Abschnitt 4).
      durationS: route.durationS != null && route.distanceM > 0 ? Math.round((route.durationS * cut.route.distanceM) / route.distanceM) : route.durationS,
      source,
      warnings,
    };
  }
  return { ...route, source };
}

/** Die Stiche herausschneiden. `uturnAt`: Stiche, an deren Kreuzung die Linie danach umkehrt. */
function cutStubs(
  route: NormalizedRoute,
  stubs: WaypointStub[],
): {
  route: Pick<NormalizedRoute, "geometry" | "alongM" | "elevationM" | "distanceM" | "steps" | "waypointAlongM" | "lineHash">;
  uturnAt: number[];
} {
  const drop = new Set<number>();
  for (const st of stubs) for (let x = st.from + 1; x <= st.to; x++) drop.add(x);
  const keep: number[] = [];
  const newIndex = new Map<number, number>();
  route.geometry.forEach((_, i) => {
    if (drop.has(i)) return;
    newIndex.set(i, keep.length);
    keep.push(i);
  });
  const geometry = keep.map((i) => route.geometry[i]);
  const alongM = routeCumulativeMeters(geometry);
  const elevationM = route.elevationM ? keep.map((i) => route.elevationM![i]) : null;
  const distanceM = alongM[alongM.length - 1] ?? 0;

  // Schritte im Stich und an seiner Kreuzung fallen weg; an der Kreuzung entsteht eine neue
  // Ansage aus dem Kurs davor und danach (unter 20 Grad: keine, man fährt geradeaus weiter).
  const junctions = new Set(stubs.map((st) => st.from));
  const steps: RouteStep[] = [];
  for (const st of route.steps) {
    if (drop.has(st.index) || junctions.has(st.index)) continue;
    const index = newIndex.get(st.index);
    if (index == null) continue;
    steps.push({ ...st, index, alongM: alongM[index] });
  }
  const uturnAt: number[] = [];
  stubs.forEach((st, k) => {
    const index = newIndex.get(st.from);
    // Kreuzung selbst weggeschnitten (darf nach findWaypointStubs nicht sein): nicht kürzen.
    if (index == null || index <= 0 || index >= geometry.length - 1) return void uturnAt.push(k);
    const before = bearingBeforeAt(geometry, alongM, index);
    const after = bearingAfterAt(geometry, alongM, index);
    const angle = norm180(after - before);
    const modifier = modifierFromAngle(angle);
    if (modifier === "uturn") uturnAt.push(k);
    if (modifier === "straight" || modifier === "uturn") return;
    steps.push({ index, alongM: alongM[index], type: "turn", modifier, bearingBefore: norm360(before), bearingAfter: norm360(after), distanceM: 0 });
  });
  steps.sort((a, b) => a.index - b.index);
  for (let i = 0; i < steps.length - 1; i++) steps[i].distanceM = steps[i + 1].alongM - steps[i].alongM;
  if (steps.length) steps[steps.length - 1].distanceM = 0;

  // Stellen der Eingabepunkte MITNEHMEN statt neu zu projizieren: Ein Halt liegt nach dem
  // Weglassen bis maxM neben der Linie, und eine neue Projektion fände dann womöglich ein
  // näheres Stück später auf der Runde (und zöge alle folgenden Halte mit). Ein Punkt im Stich
  // kommt an dessen Kreuzung, alle anderen rücken um die weggelassenen Längen davor nach vorn.
  const oldTotal = route.alongM[route.alongM.length - 1] ?? 0;
  const waypointAlongM = route.waypointAlongM.map((a, k) => {
    if (k === route.waypointAlongM.length - 1 && a >= oldTotal - 1e-6) return distanceM;
    for (const st of stubs) {
      if (a > route.alongM[st.from] && a < route.alongM[st.to]) return alongM[newIndex.get(st.from) ?? 0];
    }
    let removed = 0;
    for (const st of stubs) if (route.alongM[st.to] <= a) removed += route.alongM[st.to] - route.alongM[st.from];
    return Math.min(distanceM, Math.max(0, a - removed));
  });

  return { route: { geometry, alongM, elevationM, distanceM, steps, waypointAlongM, lineHash: lineHashOf(geometry) }, uturnAt };
}
