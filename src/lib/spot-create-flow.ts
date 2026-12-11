// Der Schritt-Ablauf von „Neuer Spot" (components/admin/SpotCreateFlow.tsx) als reine
// Funktionen, damit scripts/spot-create-check.ts ihn prüfen kann: welche Fragen in welcher
// Reihenfolge kommen, wann eine beantwortet ist, und wohin „Weiter" und „Zurück" führen.
import type { GeneratedTexts, SpotTexts } from "./admin-actions";
import type { ElevationProfile } from "./elevation";
import { isClosedRoute, type MapPoi } from "./geo";
import { hoursMakeSense, type SpotKind } from "./spot-create";
import type { Draft, PlaceFacts } from "./spot-create-actions";
import { routePointsFor, type RouteShape, type Season } from "./spot-create-rules";

export type Step =
  | "kind"
  | "name"
  | "mode"
  | "place"
  | "shape"
  | "pois"
  | "subtype"
  | "season"
  | "time"
  | "fame"
  | "access"
  | "price"
  | "hours"
  | "parking"
  | "parkmap"
  | "photos"
  | "video"
  | "pro"
  | "check"
  | "done";

export type Pt = { lat: number; lng: number };
export type LngLat = [number, number];
export type Shape = RouteShape;

export type Snap = {
  key: string;
  ok: boolean;
  coords: LngLat[];
  profile: ElevationProfile | null;
  km: number | null;
  min: number | null;
};

export type Overrides = Partial<{
  area: string;
  emoji: string;
  difficulty: string;
  duration: string;
  bestSeason: string;
  lakeName: string;
  pushTraits: string[];
  categoryIds: string[];
}>;

export type W = {
  v: 3;
  step: Step;
  /** Vom Prüf-Bildschirm aus geöffnet: nach der Antwort dorthin zurück. */
  editing: boolean;
  kind: SpotKind | null;
  query: string;
  /** Wohin die Karte schaut: nur aus OpenStreetMap oder vom Admin, nie Koordinaten der Suchdienste. */
  focus: Pt | null;
  /** Was nach der Wahl eines Treffers in OpenStreetMap gesucht wird (Text, keine Koordinaten). */
  seek: { name: string; address: string; locality: string; wide: boolean } | null;
  /** Gefundene genaue Stelle; „Wo genau?" setzt sie als Pin, solange der Admin keinen gesetzt hat. */
  found: Pt | null;
  draft: Draft | null;
  title: string;
  subtype: string;
  mode: "route" | "point" | null;
  pin: Pt | null;
  /** Gezeichnete Punkte (Start → Ziel), ohne den Rückweg. */
  outPoints: LngLat[];
  shape: Shape | null;
  snap: Snap | null;
  facts: { key: string; f: PlaceFacts } | null;
  waterStops: MapPoi[];
  huts: MapPoi[];
  seasons: Season[] | null;
  /** Verweildauer bei Punkt-Aktivitäten. */
  stay: string;
  fame: string;
  access: string;
  /** null = noch nicht gefragt, "" = keine Angabe */
  price: string | null;
  hours: boolean | null;
  parking: "spot" | "own" | null;
  parkingPt: Pt | null;
  images: string[];
  videoUrl: string | null;
  posterUrl: string | null;
  isPro: boolean | null;
  over: Overrides;
  texts: { key: string; t: GeneratedTexts } | null;
  tr: { key: string; translations: Record<string, SpotTexts>; sourceHash: string; failed: string[] } | null;
  saved: { id: string; slug: string; published: boolean } | null;
};

// v3 (11.12.2026): Kartenmitte nur noch aus OSM. Ältere Stände (v2) können Koordinaten der
// Suchdienste enthalten und werden verworfen.
export const STORE = "sg:spot-create:v3";
export const OLD_STORES = ["sg:spot-create:v2"];

export function blank(): W {
  return {
    v: 3,
    step: "kind",
    editing: false,
    kind: null,
    query: "",
    focus: null,
    seek: null,
    found: null,
    draft: null,
    title: "",
    subtype: "",
    mode: null,
    pin: null,
    outPoints: [],
    shape: null,
    snap: null,
    facts: null,
    waterStops: [],
    huts: [],
    seasons: null,
    stay: "",
    fame: "",
    access: "",
    price: null,
    hours: null,
    parking: null,
    parkingPt: null,
    images: [],
    videoUrl: null,
    posterUrl: null,
    isPro: null,
    over: {},
    texts: null,
    tr: null,
    saved: null,
  };
}

// ── Ablauf ─────────────────────────────────────────────────────────────────────────────────

export const typeOf = (w: W) => (w.kind === "food" ? "food" : "activity") as "activity" | "food";
export const isRoute = (w: W) => w.kind !== "food" && w.mode === "route";

/** Eine gezeichnete Runde braucht keine Frage nach dem Rückweg. */
export function shapeOf(outPoints: LngLat[], shape: Shape | null): Shape | null {
  return isClosedRoute(outPoints) ? "loop" : shape;
}

export function routePointsOf(out: LngLat[], shape: Shape | null): LngLat[] {
  return routePointsFor(out, shape, isClosedRoute(out));
}

export function hoursAsked(w: W): boolean {
  return !!w.draft?.googleHours && !!w.draft.googlePlaceId && hoursMakeSense(typeOf(w), w.subtype);
}

export function sequence(w: W): Step[] {
  const food = w.kind === "food";
  const route = isRoute(w);
  const s: Step[] = ["kind", "name"];
  if (!food) s.push("mode");
  s.push("place");
  if (route) {
    if (!isClosedRoute(w.outPoints)) s.push("shape");
    s.push("pois");
  }
  s.push("subtype", "season");
  if (!food && !route) s.push("time");
  s.push("fame");
  if (!food) s.push("access");
  s.push("price");
  if (hoursAsked(w)) s.push("hours");
  s.push("parking");
  if (w.parking === "own") s.push("parkmap");
  s.push("photos", "video", "pro", "check");
  return s;
}

export function answered(step: Step, w: W): boolean {
  switch (step) {
    case "kind":
      return !!w.kind;
    case "name":
      return !!w.draft && w.title.trim().length >= 2;
    case "mode":
      return !!w.mode;
    case "place":
      return isRoute(w) ? w.outPoints.length >= 2 : !!w.pin;
    case "shape":
      return !!shapeOf(w.outPoints, w.shape);
    case "subtype":
      return !!w.subtype;
    case "season":
      return !!w.seasons?.length;
    case "time":
      return !!w.stay;
    case "fame":
      return !!w.fame;
    case "access":
      return !!w.access;
    case "price":
      return w.price !== null;
    case "hours":
      return w.hours !== null;
    case "parking":
      return w.parking !== null;
    case "parkmap":
      return !!w.parkingPt;
    case "photos":
      return w.images.length > 0;
    case "pro":
      return w.isPro !== null;
    default:
      return true;
  }
}

/** Erster Schritt vor dem Prüfen, der noch offen ist (oder null). */
export function firstOpen(w: W): Step | null {
  for (const s of sequence(w)) {
    if (s === "check") return null;
    if (!answered(s, w)) return s;
  }
  return null;
}

/** Nächster Schritt: beim Bearbeiten zurück zum Prüfen, sobald nichts mehr offen ist. */
export function nextStep(w: W): W {
  const seq = sequence(w);
  if (w.editing) {
    const open = firstOpen(w);
    if (!open) return { ...w, step: "check", editing: false };
    if (seq.indexOf(open) > seq.indexOf(w.step)) return { ...w, step: open };
  }
  const i = seq.indexOf(w.step);
  return { ...w, step: seq[Math.min(i + 1, seq.length - 1)] ?? "check" };
}

export function prevStep(w: W): W {
  if (w.editing) return { ...w, step: "check", editing: false };
  const seq = sequence(w);
  const i = seq.indexOf(w.step);
  return { ...w, step: i > 0 ? seq[i - 1] : "kind" };
}
