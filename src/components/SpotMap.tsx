"use client";

import mapboxgl from "mapbox-gl";

import "mapbox-gl/dist/mapbox-gl.css";
import { useEffect, useRef, useState } from "react";
import { MapLoadingScreen, useMapLoading } from "./MapLoading";
import { MapUnavailableScreen, tryCreateMap } from "./MapUnavailable";
import { RecenterControl } from "./mapControls";
import { useLatestRef } from "@/lib/use-latest-ref";
import { bindMapViewMemory, readMapView } from "@/lib/map-view-memory";
import { declutterBasemap } from "@/lib/map-declutter";
import { poiEmoji, type PoiKind } from "@/lib/poi";
import { isClosedRoute } from "@/lib/geo";
import {
  routeFC,
  ROUTE_DRAW_MS,
  ROUTE_FADE_MS,
  easeOut,
  progress,
  setTrim,
  setRouteOpacity,
  addRouteSourceAndLayers,
  reducedMotion,
} from "@/lib/route-anim";

export type MapMarker = {
  slug: string;
  lat: number;
  lng: number;
  emoji?: string | null;
  locked?: boolean;
  title?: string;
  // Zweite Zeile der Vorschau-Karte (z.B. der Kurztext des Spots). Nur Anzeige.
  subtitle?: string | null;
  imageUrl?: string | null; // nur für die Vorschau-Karte (MapCard), Pin nutzt Emoji
};

// Zusatzpunkt auf der Karte (Wasserstelle / Hütte / Parkplatz): Koordinaten, Art,
// optionaler Untertyp-Code, optionaler (einsprachiger) Name und das bereits in der
// Sprache des Nutzers berechnete Gattungs-Label (z.B. "Trinkbrunnen"). Das Label wird
// vom Aufrufer (Spot-Seite, per next-intl) angehängt, damit SpotMap reine Darstellung
// bleibt.
export type SpotPoi = {
  lng: number;
  lat: number;
  kind: PoiKind;
  subtype?: string;
  name?: string;
  label?: string;
  // Eigenes Symbol statt des Gattungs-Emojis. Der Spot selbst (kind "spot") bringt
  // damit sein Emoji mit, statt auf 📍 zurückzufallen.
  emoji?: string | null;
};

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

// Wiederverwendbare, vollflächige Mapbox-Karte (docs/02 §8, docs/10).
// Emoji-Kreis-Marker (🤫 wenn locked), fitBounds, Navigation + Geolocate.
type Padding = { top?: number; right?: number; bottom?: number; left?: number };

// Die Route-Zeichnung (routeFC, Konstanten, setTrim/setRouteOpacity, Layer-Aufbau)
// liegt jetzt in src/lib/route-anim.ts, damit Live-Karte und Intro-Video-Renderer
// exakt denselben Look teilen. Hier bleibt nur, was rein zur Live-Karte gehört.

export default function SpotMap({
  markers,
  onMarkerClick,
  selectedSlug,
  center = [13.05, 47.6],
  zoom = 8,
  padding,
  focus,
  onMapClick,
  route,
  showRouteEnds = true,
  fitRoute = true,
  highlight,
  poi,
  onPoiSelect,
  selectedPoiKey,
  startLabel,
  finishLabel,
  onFullscreen,
  openMapLabel,
  mapClass,
  viewKey,
  attributionLeft = false,
  clusterLocked = false,
  clusterLabel,
  fitWithin,
}: {
  markers: MapMarker[];
  onMarkerClick?: (slug: string) => void;
  // Slug des ausgewählten Spots -> Pin wird hervorgehoben (Scale + Pulse-Ring)
  selectedSlug?: string | null;
  onMapClick?: () => void;
  route?: [number, number][] | null;
  // Route-Zeichnung: Start/Ziel-Marker anzeigen? Auf die Route einpassen?
  // Explore (Übersichtskarte) setzt beide auf false -> nur die Linie.
  showRouteEnds?: boolean;
  fitRoute?: boolean;
  center?: [number, number];
  zoom?: number;
  // Asymmetrisches Padding für fitBounds, damit z.B. das Bottom-Sheet (Mobile)
  // oder die Sidebar (Desktop) die Marker nicht verdeckt.
  padding?: Padding;
  // Sanft auf einen Punkt fliegen; padBottom hält unten Platz frei,
  // damit der Spot ÜBER der Vorschau-Karte/dem Sheet sitzt.
  // bounds = Routen-Bounding-Box [minLng,minLat,maxLng,maxLat]: liegt sofort vor,
  // daher EIN Zoom auf den End-Ausschnitt ohne aufs Nachladen der Linie zu warten.
  focus?: {
    lng: number;
    lat: number;
    padTop?: number;
    padBottom?: number;
    route?: [number, number][];
    bounds?: [number, number, number, number];
  } | null;
  // Dezenter Punkt entlang der Route (Sync mit dem Höhenprofil)
  highlight?: [number, number] | null;
  // Zusatzpunkte (Wasserstellen, Hütten, Parkplatz) als Pins. Ohne onPoiSelect nur Anzeige.
  poi?: SpotPoi[];
  // Antippen eines Punkts (POI ODER Routen-Start/-Ziel): der Punkt zentriert sich und
  // der Aufrufer zeigt unten das iOS-Kärtchen. null = geschlossen. Bekommt onPoiSelect
  // KEINEN Wert, bleibt alles wie gehabt (kein Kärtchen).
  onPoiSelect?: (poi: SpotPoi | null) => void;
  // Schlüssel des gewählten Punkts ("kind:lng,lat") -> hebt den Pin hervor.
  selectedPoiKey?: string | null;
  // Lokalisierte Beschriftungen der Routen-Enden (nur wenn onPoiSelect gesetzt ist).
  startLabel?: string;
  finishLabel?: string;
  // Wenn gesetzt, ist diese Karte eine VORSCHAU: keine Gesten, keine Knöpfe, die ganze
  // Fläche ruft beim Antippen diesen Callback (siehe `preview` weiter unten).
  onFullscreen?: () => void;
  // Beschriftung dieser Fläche für Screenreader ("Karte öffnen"). Kommt wie start-/
  // finishLabel vom Aufrufer per next-intl, damit SpotMap reine Darstellung bleibt.
  openMapLabel?: string;
  // Zusätzliche CSS-Klasse am Karten-Container (steuert u.a. Control-Position mobil)
  mapClass?: string;
  // Kamera-Gedächtnis (lib/map-view-memory.ts): Unter diesem Schlüssel merkt sich die
  // Karte ihren Ausschnitt pro Tab und startet beim nächsten Aufbau wieder dort, statt
  // auf die Übersicht zurückzufallen (der "zurück von der Spot-Seite"-Fall). Nur für
  // die Vollbild-Arbeits-Karten gedacht; ohne Schlüssel ändert sich nichts. Muss über
  // die Lebenszeit der Karte stabil sein (wird nur beim Aufbau gelesen).
  viewKey?: string;
  /** Quellen-Knopf („i") unten links neben das Mapbox-Logo statt unten rechts: wo rechts unten etwas über der
   *  Karte schwebt (Entdecken am Desktop: Toni), stünde er sonst darunter. Nur beim Aufbau gelesen. */
  attributionLeft?: boolean;
  /** Gesperrte (🤫) Pins, die auf dem Bildschirm eng beieinander liegen, werden zu EINEM 🤫-Pin (ohne Zahl). Freie Pins
   *  bleiben immer einzeln. Nur Entdecken schaltet das ein; alle anderen Karten bleiben wie sie waren. */
  clusterLocked?: boolean;
  /** Beschriftung der Blase für Screenreader (kommt vom Aufrufer per next-intl). */
  clusterLabel?: (n: number) => string;
  /** [minLng, minLat, maxLng, maxLat]: Nur Marker darin bestimmen den Ausschnitt beim Einpassen. Die übrigen
   *  werden trotzdem gezeichnet. Liegt keiner darin, zählen alle. */
  fitWithin?: [number, number, number, number];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Ladeschirm über der Karte, bis das erste fertige Kartenbild steht (siehe unten).
  const { bindMap, loading } = useMapLoading();
  // Kein WebGL auf diesem Gerät -> Hinweis statt Karte (siehe MapUnavailable.tsx).
  const [mapDead, setMapDead] = useState(false);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  // Gesetzte Marker je Slug, mit ihrer Signatur (Lage + Zustand): Bleibt ein Pin, bleibt sein Element stehen.
  const markerObjs = useRef<Map<string, { marker: mapboxgl.Marker; sig: string }>>(new Map());
  // Wurde schon einmal eingepasst? Das erste Einpassen springt (die Karte ist da noch unter dem Ladebild),
  // jedes spätere gleitet.
  const fittedOnce = useRef(false);
  // Die zuletzt AUTOMATISCH eingepassten Pins. Ändert sich danach der Rand (das Sheet am Handy misst seine Höhe erst
  // nach dem ersten Bild), wird mit dem richtigen Rand nachgepasst, sonst hing ein Pin halb unter dem Sheet
  // (15.12.2026). Sobald jemand die Karte selbst bewegt oder ein Spot angeflogen wird, gilt das nicht mehr.
  const lastAutoFit = useRef<mapboxgl.LngLatBounds | null>(null);
  // Läuft gerade eine dieser automatischen Einpassungen? Jede ANDERE Bewegung (Hand, Sammel-Pin, Standort, Route)
  // beendet das Nachpassen.
  const autoFitting = useRef(false);
  const hlMarker = useRef<mapboxgl.Marker | null>(null);
  const poiMarkers = useRef<mapboxgl.Marker[]>([]);
  // DOM-Elemente der Routen-Enden (🥾/🏁) pro Schlüssel -> Hervorhebung + Antippen.
  const routeEndEls = useRef<Map<string, HTMLElement>>(new Map());
  // Alle Props, die die langlebigen Karten-Handler brauchen, liegen in Refs -> sie lesen
  // immer den neuesten Stand statt der Props vom ersten Render. Siehe use-latest-ref.ts.
  // BEWUSST alle zusammen ganz oben: die Callback-Refs weiter unten (recenterRef,
  // syncRouteRef) greifen darauf zu und dürfen nicht auf später Deklariertes zeigen.
  const onPoiSelectRef = useLatestRef(onPoiSelect);
  const startLabelRef = useLatestRef(startLabel);
  const finishLabelRef = useLatestRef(finishLabel);
  const routeRef = useLatestRef(route);
  const showRouteEndsRef = useLatestRef(showRouteEnds);
  const fitRouteRef = useLatestRef(fitRoute);
  // Einen Punkt zentrieren (sanft), wenn er angetippt wird.
  const selectPoi = (p: SpotPoi) => {
    onPoiSelectRef.current?.(p);
    mapRef.current?.easeTo({ center: [p.lng, p.lat], duration: 420, essential: true });
  };

  // Aktuelle Marker/Padding für den Zentrieren-Button (liest immer den neuesten Stand)
  const markersRef = useLatestRef(markers);
  // Marker-DOM-Elemente pro Slug + ausgewählter Spot (für die Hervorhebung)
  const markerEls = useRef<Map<string, HTMLElement>>(new Map());
  const selectedRef = useLatestRef(selectedSlug);
  const paddingRef = useLatestRef(padding);
  const onMapClickRef = useLatestRef(onMapClick);
  const onMarkerClickRef = useLatestRef(onMarkerClick);
  const clusterLockedRef = useLatestRef(clusterLocked);
  const clusterLabelRef = useLatestRef(clusterLabel);
  const fitWithinRef = useLatestRef(fitWithin);
  // Sammel-Pins für gesperrte Pins (Pool: Elemente bleiben beim Neuberechnen stehen, nichts flackert).
  const clusterPool = useRef<{ marker: mapboxgl.Marker; el: HTMLElement; inner: HTMLElement; slugs: string[] }[]>([]);
  // Für den Ausschnitt: nur Marker im Land-Kasten (siehe fitWithin), sonst alle.
  const fitSubset = <T extends { lat: number; lng: number }>(list: T[]): T[] => {
    const box = fitWithinRef.current;
    if (!box) return list;
    const inside = list.filter((m) => m.lng >= box[0] && m.lng <= box[2] && m.lat >= box[1] && m.lat <= box[3]);
    return inside.length > 0 ? inside : list;
  };
  const recenterRef = useLatestRef(() => {
    const map = mapRef.current;
    if (!map) return;
    // Wanderung: auf die Route zoomen
    const r = routeRef.current ?? [];
    if (r.length >= 2) {
      const rb = new mapboxgl.LngLatBounds();
      r.forEach((c) => rb.extend(c));
      const pad = paddingRef.current;
      map.fitBounds(rb, {
        padding: {
          top: pad?.top ?? 60,
          right: pad?.right ?? 60,
          bottom: pad?.bottom ?? 60,
          left: pad?.left ?? 60,
        },
        maxZoom: 15,
        duration: 600,
      });
      return;
    }
    const valid = fitSubset(markersRef.current.filter((m) => m.lat != null && m.lng != null));
    if (valid.length === 0) return;
    if (valid.length === 1) {
      map.flyTo({
        center: [valid[0].lng, valid[0].lat],
        zoom: Math.max(map.getZoom(), 13),
        duration: 600,
      });
      return;
    }
    const b = new mapboxgl.LngLatBounds();
    for (const m of valid) b.extend([m.lng, m.lat]);
    const p = paddingRef.current;
    map.fitBounds(b, {
      padding: {
        top: p?.top ?? 90,
        right: p?.right ?? 90,
        bottom: p?.bottom ?? 90,
        left: p?.left ?? 90,
      },
      maxZoom: 13,
      duration: 600,
    });
  });

  // Gesperrte Pins nach Bildschirm-Nähe zusammenfassen (nur mit clusterLocked), im Pixelraum, nach Slug sortiert
  // (also stabil). Gruppen mit einem Pin bleiben normale Pins. Der gewählte Spot bleibt immer einzeln. Elemente werden nur umgehängt, nie neu
  // gebaut: kein Drop-in, kein Flackern.
  const CLUSTER_PX = 56;
  const CLUSTER_MAX_ZOOM = 14.4;
  const reclusterRef = useLatestRef(() => {
    const map = mapRef.current;
    if (!map) return;
    const pool = clusterPool.current;
    const groups: { slugs: string[]; lng: number; lat: number }[] = [];
    if (clusterLockedRef.current && map.getZoom() < CLUSTER_MAX_ZOOM) {
      const sel = selectedRef.current;
      const locked = markersRef.current
        .filter((m) => m.locked && m.lat != null && m.lng != null && m.slug !== sel && markerEls.current.has(m.slug))
        .sort((a, b) => (a.slug < b.slug ? -1 : 1))
        .map((m) => ({ m, p: map.project([m.lng, m.lat]) }));
      // Zusammenfassen, bis kein Paar mehr zu nah steht: immer das nächste Paar (Mittelpunkte in Pixeln). So bleibt
      // nie ein einzelner 🤫 halb unter einem Sammel-Pin liegen (ein Durchgang um je einen Startpin ließ das zu).
      type Group = { items: typeof locked; x: number; y: number };
      const gs: Group[] = locked.map((o) => ({ items: [o], x: o.p.x, y: o.p.y }));
      for (;;) {
        let bi = -1;
        let bj = -1;
        let best = CLUSTER_PX;
        for (let i = 0; i < gs.length; i++)
          for (let j = i + 1; j < gs.length; j++) {
            const d = Math.hypot(gs[i].x - gs[j].x, gs[i].y - gs[j].y);
            if (d <= best) {
              best = d;
              bi = i;
              bj = j;
            }
          }
        if (bi < 0) break;
        const items = [...gs[bi].items, ...gs[bj].items];
        gs[bi] = {
          items,
          x: items.reduce((acc, o) => acc + o.p.x, 0) / items.length,
          y: items.reduce((acc, o) => acc + o.p.y, 0) / items.length,
        };
        gs.splice(bj, 1);
      }
      for (const g of gs) {
        if (g.items.length < 2) continue;
        groups.push({
          slugs: g.items.map((o) => o.m.slug),
          lng: g.items.reduce((acc, o) => acc + o.m.lng, 0) / g.items.length,
          lat: g.items.reduce((acc, o) => acc + o.m.lat, 0) / g.items.length,
        });
      }
    }
    const clustered = new Set(groups.flatMap((g) => g.slugs));
    markerEls.current.forEach((el, slug) => el.classList.toggle("sg-pin--clustered", clustered.has(slug)));
    groups.forEach((g, i) => {
      let c = pool[i];
      if (!c) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "sg-pin";
        const inner = document.createElement("span");
        inner.className = "sg-marker sg-marker--group";
        el.appendChild(inner);
        const entry = { marker: new mapboxgl.Marker({ element: el }).setLngLat([g.lng, g.lat]).addTo(map), el, inner, slugs: g.slugs };
        // Unter die übrigen Pins legen (Reihenfolge im DOM entscheidet): Ein freier Spot daneben bleibt antippbar.
        const canvas = map.getCanvas();
        if (el.parentElement === canvas.parentElement) canvas.after(el);
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const m = mapRef.current;
          if (!m) return;
          const b = new mapboxgl.LngLatBounds();
          for (const sl of entry.slugs) {
            const mk = markersRef.current.find((x) => x.slug === sl);
            if (mk) b.extend([mk.lng, mk.lat]);
          }
          const pad = paddingRef.current;
          m.fitBounds(b, {
            padding: { top: (pad?.top ?? 60) + 20, right: (pad?.right ?? 60) + 20, bottom: (pad?.bottom ?? 60) + 20, left: (pad?.left ?? 60) + 20 },
            maxZoom: 14.4,
            duration: 600,
          });
        });
        pool[i] = c = entry;
      }
      c.slugs = g.slugs;
      c.marker.setLngLat([g.lng, g.lat]);
      c.el.style.display = "";
      const n = g.slugs.length;
      // Ohne Zahl (Anton 15.12.2026: „🤫 12" wirkte unruhig, Apple Karten und Airbnb zeigen bei Überlappung einfach
      // EINEN Pin). Die Gruppe sieht aus wie ein einzelner 🤫; ein Tipp zoomt hinein, dann stehen sie einzeln da.
      c.inner.textContent = "🤫";
      c.el.setAttribute("aria-label", clusterLabelRef.current?.(n) ?? `🤫 ${n}`);
    });
    // Überzählige Blasen verstecken statt abbauen (werden beim nächsten Mal wieder gebraucht).
    for (let i = groups.length; i < pool.length; i++) pool[i].el.style.display = "none";
  });

  // Route (Wanderweg) zeichnen
  const routeMarkers = useRef<mapboxgl.Marker[]>([]);
  const routeSig = (route ?? []).map((c) => c.join(",")).join("|");
  // Was gerade auf der Karte liegt ("" = nichts). Trennt „hat sich wirklich geändert"
  // von „React hat neu gerendert" — sonst startete die Zeichen-Animation von vorn.
  const shownSig = useRef("");
  const rafRef = useRef<number | null>(null);
  const stopRouteAnim = () => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  };
  const syncRouteRef = useLatestRef(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("sg-route") as mapboxgl.GeoJSONSource | undefined;
    if (!src) return;
    const r = routeRef.current ?? [];
    const next = r.length >= 2 ? routeSig : "";
    if (next === shownSig.current) return;
    stopRouteAnim();
    shownSig.current = next;

    // Keine Route mehr -> ausblenden, DANN leeren. Vorher verschwand die Linie in
    // dem Moment hart, in dem das Sheet schon unten war.
    if (!next) {
      const clear = () => {
        src.setData(routeFC([]));
        routeMarkers.current.forEach((m) => m.remove());
        routeMarkers.current = [];
        setRouteOpacity(map, 1); // für das nächste Zeichnen zurückstellen
      };
      if (reducedMotion()) {
        clear();
        return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
        const t = progress(now, t0, ROUTE_FADE_MS);
        setRouteOpacity(map, 1 - t); // linear: bei reiner Deckkraft am ruhigsten
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }
        rafRef.current = null;
        clear();
      };
      rafRef.current = requestAnimationFrame(step);
      return;
    }

    // Neue Route -> zeichnen. Kopf VOR setData setzen, sonst blitzt die fertige
    // Linie ein Bild lang auf.
    const animated = !reducedMotion();
    setRouteOpacity(map, 1);
    setTrim(map, animated ? 0 : 1);
    src.setData(routeFC(r));
    routeMarkers.current.forEach((m) => m.remove());
    routeMarkers.current = [];
    routeEndEls.current.clear();
    // Start/Ziel-Marker (auf der Übersichtskarte aus -> nur die Linie)
    if (showRouteEndsRef.current) {
      // Bei geschlossenen Routen (Rundweg / hin+retour) liegen Start und Ziel auf derselben
      // Stelle -> nur EIN Pin (🥾 Start), kein doppelter 🏁-Ziel-Pin. Sonst Ziel zuerst
      // (darunter), Start zuletzt + höherer z-index, damit Start über dem Ziel liegt. Das Ziel
      // wartet, bis die Linie dort angekommen ist (sg-pin-in füllt „backwards").
      const closed = isClosedRoute(r);
      const ends: [[number, number], "start" | "finish", string, number, number][] = closed
        ? [[r[0], "start", "🥾", 4, 0]]
        : [
            [r[r.length - 1], "finish", "🏁", 2, animated ? ROUTE_DRAW_MS : 0],
            [r[0], "start", "🥾", 4, 0],
          ];
      for (const [c, kind, emoji, z, delay] of ends) {
        // Antippbar, wenn der Aufrufer onPoiSelect setzt (Detailkarte). Sonst reiner
        // Anzeige-Marker wie bisher (Tour-Übersicht etc.).
        const clickable = !!onPoiSelectRef.current;
        const wrap = document.createElement(clickable ? "button" : "div");
        if (clickable) (wrap as HTMLButtonElement).type = "button";
        wrap.className = "sg-pin";
        wrap.style.zIndex = String(z);
        wrap.dataset.baseZ = String(z);
        const inner = document.createElement("span");
        inner.className = "sg-marker";
        inner.textContent = emoji;
        inner.style.animationDelay = `${delay}ms`;
        wrap.appendChild(inner);
        if (clickable) {
          const label = kind === "start" ? startLabelRef.current : finishLabelRef.current;
          wrap.setAttribute("aria-label", label ?? emoji);
          wrap.addEventListener("click", (ev) => {
            ev.stopPropagation();
            selectPoi({ lng: c[0], lat: c[1], kind, label });
          });
          routeEndEls.current.set(`${kind}:${c[0]},${c[1]}`, wrap);
        }
        routeMarkers.current.push(
          new mapboxgl.Marker({ element: wrap }).setLngLat(c).addTo(map),
        );
      }
    }
    // Auf die Route einpassen (auf der Übersichtskarte aus -> focus übernimmt das)
    if (fitRouteRef.current) {
      const b = new mapboxgl.LngLatBounds();
      r.forEach((c) => b.extend(c));
      const p = paddingRef.current;
      map.fitBounds(b, {
        padding: {
          top: p?.top ?? 60,
          right: p?.right ?? 60,
          bottom: p?.bottom ?? 60,
          left: p?.left ?? 60,
        },
        maxZoom: 15,
        duration: 0,
      });
    }
    if (!animated) return;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = progress(now, t0, ROUTE_DRAW_MS);
      setTrim(map, easeOut(t));
      rafRef.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    rafRef.current = requestAnimationFrame(step);
  });

  // ZWEI ARTEN VON KARTE, EINE UNTERSCHEIDUNG.
  //
  // `onFullscreen` ist genau dann gesetzt, wenn diese Karte eine grosse Fassung hat —
  // also auf den EINGEBETTETEN Karten (Spot-Seite, Gespeichert). Das ist keine Karte,
  // auf der man arbeitet, sondern eine Vorschau: Sie beantwortet „wo ungefähr ist das",
  // und wer mehr will, macht sie gross.
  //
  // Eine Vorschau ist deshalb ein BILD MIT EINEM TAP, nicht eine kleine Karte:
  //   - Sie lässt sich nicht verschieben und nicht zoomen. Damit kann sie nie verrutscht
  //     zurückbleiben und sieht bei jedem Besuch aus wie gedacht.
  //   - Sie trägt keinen einzigen Knopf. Zoom konnten die Finger ohnehin, „Standort"
  //     zeigt bei einem Spot 40km entfernt entweder nichts oder springt vom Thema weg,
  //     und „Zentrieren" nützt erst, wenn man verschoben hat.
  //   - Die ganze Fläche ist die Schaltfläche. Grösser als „alles" wird ein Tap-Ziel
  //     nicht, und es gibt nur noch eine Sache, die man tun kann.
  //
  // Alles, was man vorher hier tun konnte, tut man eine Ebene weiter im Vollbild — dort
  // ist Platz dafür. Arbeits-Karten (Explore, Wasser, Touren, alle Vollbild-Fassungen)
  // bleiben unverändert.
  const preview = Boolean(onFullscreen);

  // Der Aufbau hat einen gemerkten Ausschnitt wiederhergestellt -> das ERSTE
  // automatische Einpassen auf die Marker (Effekt unten) einmal überspringen,
  // sonst wäre die Wiederherstellung sofort wieder überschrieben. Spätere
  // Marker-Wechsel (z.B. Saison-Umschalter) passen wieder normal ein.
  const skipFirstFit = useRef(false);

  // Karte einmalig initialisieren
  useEffect(() => {
    if (!TOKEN || !containerRef.current || mapRef.current) return;
    mapboxgl.accessToken = TOKEN;
    // Gemerkter Ausschnitt (falls viewKey gesetzt und noch frisch): Die Karte startet
    // direkt dort, wo sie zuletzt stand — kein Flug, kein Umspringen.
    const savedView = viewKey ? readMapView(viewKey) : null;
    // Dieselben Maps über die ganze Lebenszeit (nie neu zugewiesen), hier für das Aufräumen festgehalten.
    const placed = markerObjs.current;
    const placedEls = markerEls.current;
    if (savedView) skipFirstFit.current = true;
    // Über tryCreateMap statt `new mapboxgl.Map`: Ohne WebGL gibt es `null` und einen
    // Hinweis statt der Karte — vorher warf der Konstruktor bis in die Fehlergrenze
    // und riss die ganze Seite mit (Begründung in MapUnavailable.tsx).
    const map = tryCreateMap({
      container: containerRef.current,
      style: "mapbox://styles/mapbox/outdoors-v12",
      center: savedView?.center ?? center,
      zoom: savedView?.zoom ?? zoom,
      bearing: savedView?.bearing ?? 0,
      // Vorschau-Karten reagieren auf GAR keine Geste (siehe Kommentar unten): kein
      // Ziehen, kein Zoomen, kein Drehen. Deshalb braucht es hier auch keine
      // Zwei-Finger-Sperre mehr — der Hinweis „Use two fingers to move the map" war
      // einer der deutlichsten Verräter „Webseite", und ohne Gesten will ihn niemand.
      interactive: !preview,
      // Attribution IMMER kompakt, auf jeder Karte.
      //
      // Mapbox entscheidet das sonst selbst — nach der BREITE der jeweiligen Karte
      // (bis 640px das „i", darüber der ausgeschriebene Text). Unsere Karten sind
      // verschieden breit, also stand bei 1024px Fensterbreite gemessen: Explore 544px
      // -> „i", Spot-Seite 728px -> Text, Gespeichert 992px -> Text. Drei Karten, drei
      // Antworten, auf demselben Bildschirm.
      //
      // Erlaubt ist beides: Mapbox verlangt das LOGO dauerhaft sichtbar („we require
      // the Mapbox logo to appear on our maps"), die Text-Attribution darf hinter einer
      // Schaltfläche liegen — ihre eigenen mobilen SDKs liefern genau so einen
      // Info-Knopf mit. Das Logo bleibt unangetastet, nur der Text wandert einen Tap
      // weiter. Kompakt passt ausserdem zu Karten, die bei uns oft klein sind.
      attributionControl: false,
      // Immer flache 2D-Ansicht — keine 3D-Neigung (Pitch)
      pitch: 0,
      maxPitch: 0,
      pitchWithRotate: false,
      touchPitch: false,
    });
    if (!map) {
      setMapDead(true);
      return;
    }
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), attributionLeft ? "bottom-left" : "bottom-right");
    // Fremde POIs, Gipfel- und Seenamen raus (Begründung in map-declutter.ts):
    // Auf einer Spot-Karte soll unser Marker der einzige Punkt sein — und der Name des
    // Sees daneben löst sonst jeden gesperrten Geheimtipp.
    declutterBasemap(map);

    // Bedienung gibt es nur auf Arbeits-Karten. Vorschauen tragen keinen einzigen
    // Knopf — dort ist die ganze Fläche der Knopf (siehe `preview` weiter oben).
    if (!preview) {
      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new RecenterControl(() => recenterRef.current()), "top-right");
      map.addControl(
        new mapboxgl.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: true,
          showUserHeading: true,
        }),
        "top-right",
      );
    }
    // Route-Layer anlegen, sobald der Style geladen ist (gemeinsamer Aufbau, siehe route-anim.ts)
    map.on("load", () => {
      addRouteSourceAndLayers(map, routeRef.current ?? []);
      syncRouteRef.current();
    });
    // Ladeschirm an die Karte hängen: Er zeigt den Fortschritt und geht weg, sobald
    // das erste fertige Kartenbild steht (Meilensteine + Sicherheitsnetz in MapLoading).
    const unbindLoading = bindMap(map);
    // Kamera-Gedächtnis: jeden fertigen Ausschnitt merken (siehe viewKey oben).
    const unbindView = viewKey ? bindMapViewMemory(map, viewKey) : null;
    // Klick auf die leere Karte schließt die Vorschau (Marker stoppen das Event)
    map.on("click", () => onMapClickRef.current?.());
    // Blasen neu rechnen, wenn Zoom oder Größe sich geändert haben (Verschieben ändert nichts, moveend deckt das Ende ab).
    const recluster = () => reclusterRef.current();
    map.on("zoomend", recluster);
    map.on("moveend", recluster);
    map.on("resize", recluster);
    mapRef.current = map;
    // Die eigene Einpassung „verbraucht" die Markierung in ihrem movestart. Nicht erst bei moveend löschen: Bricht
    // fitBounds eine laufende Bewegung ab, kommt deren moveend VOR dem neuen movestart (15.12.2026 gemessen).
    map.on("movestart", (e) => {
      const byHand = Boolean((e as { originalEvent?: unknown }).originalEvent);
      if (autoFitting.current && !byHand) autoFitting.current = false;
      else lastAutoFit.current = null;
    });
    return () => {
      clusterPool.current = [];
      unbindView?.();
      unbindLoading();
      stopRouteAnim();
      poiMarkers.current.forEach((m) => m.remove());
      poiMarkers.current = [];
      // Die Marker gehören zu dieser Karte: Eine neue (Strict Mode, Neuaufbau) fängt leer an.
      placed.clear();
      placedEls.clear();
      fittedOnce.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signatur der Marker (Slug+Koordinaten+Zustand) — Basis für den Effekt
  const markersSig = markers
    .map((m) => `${m.slug}:${m.lat},${m.lng}:${m.locked ? 1 : 0}:${m.emoji ?? ""}:${m.title ?? ""}`)
    .join("|");

  // Marker bei Änderung abgleichen + fitBounds.
  //
  // ABGLEICHEN, NICHT NEU AUFBAUEN: Vorher flogen bei jeder Änderung alle Pins raus und fielen neu herein
  // (Drop-in). Auf Entdecken am Desktop ändern sich die Pins mit jedem Scrollen der Liste, und jedes Mal
  // hüpfte die ganze Karte. Jetzt bleibt ein Pin, der bleibt, still stehen; nur neue fallen herein, wegfallende
  // blenden kurz aus (.sg-pin--out).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Genau EINMAL lesen und sofort zurücksetzen: Nur der Lauf direkt nach dem Aufbau
    // darf das Einpassen auslassen (wiederhergestellter Ausschnitt), jeder spätere
    // (Saison-Wechsel) passt wieder normal ein.
    const skipFit = skipFirstFit.current;
    skipFirstFit.current = false;

    const valid = markers.filter((m) => m.lat != null && m.lng != null);
    const next = new Map(valid.map((m) => [m.slug, m] as const));
    const sigOf = (m: MapMarker) => `${m.lat},${m.lng}:${m.locked ? 1 : 0}:${m.emoji ?? ""}:${m.title ?? ""}`;

    // Weg damit: was nicht mehr dabei ist oder sich geändert hat.
    for (const [slug, cur] of markerObjs.current) {
      const want = next.get(slug);
      if (want && sigOf(want) === cur.sig) continue;
      markerObjs.current.delete(slug);
      markerEls.current.delete(slug);
      const el = cur.marker.getElement();
      if (want || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        cur.marker.remove();
      } else {
        el.classList.add("sg-pin--out");
        el.style.pointerEvents = "none";
        window.setTimeout(() => cur.marker.remove(), 180);
      }
    }

    // Dazu: was neu ist, mit gestaffeltem Drop-in (nur die Neuen staffeln, gedeckelt).
    let fresh = 0;
    for (const mk of valid) {
      if (markerObjs.current.has(mk.slug)) continue;
      // Wrapper (von Mapbox positioniert) + inneres, animiertes .sg-marker
      const wrap = document.createElement("button");
      wrap.type = "button";
      wrap.className = "sg-pin" + (mk.slug === selectedRef.current ? " sg-pin--active" : "");
      wrap.setAttribute("aria-label", mk.title ?? mk.slug);
      const inner = document.createElement("span");
      const label = mk.locked ? "🤫" : (mk.emoji ?? "📍");
      // Nummerierte Tour-Stopps bekommen eine eigene Typo-Klasse (iOS-fett).
      inner.className = "sg-marker" + (!mk.locked && /^\d+$/.test(label) ? " sg-marker--num" : "");
      inner.textContent = label;
      inner.style.animationDelay = `${Math.min(fresh++, 16) * 28}ms`;
      wrap.appendChild(inner);
      const slug = mk.slug;
      wrap.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onMarkerClickRef.current?.(slug);
      });
      const marker = new mapboxgl.Marker({ element: wrap }).setLngLat([mk.lng, mk.lat]).addTo(map);
      markerObjs.current.set(slug, { marker, sig: sigOf(mk) });
      markerEls.current.set(slug, wrap);
    }

    reclusterRef.current();
    if (valid.length === 0 || skipFit) {
      if (valid.length) fittedOnce.current = true;
      // Nur leere Pins beenden das Nachpassen. Der wiederhergestellte Ausschnitt (skipFit) folgt direkt auf einen
      // neuen Aufbau, dort ist lastAutoFit ohnehin leer; im Strict Mode (Doppel-Aufbau) stammt er von unserer eigenen
      // Einpassung und soll mit dem gemessenen Rand nachgepasst werden.
      if (valid.length === 0) lastAutoFit.current = null;
      return;
    }
    autoFitting.current = true;
    const bounds = new mapboxgl.LngLatBounds();
    for (const mk of fitSubset(valid)) bounds.extend([mk.lng, mk.lat]);
    map.fitBounds(bounds, {
      padding: {
        top: padding?.top ?? 90,
        right: padding?.right ?? 90,
        bottom: padding?.bottom ?? 90,
        left: padding?.left ?? 90,
      },
      maxZoom: 13,
      // Ohne essential: Mit „Bewegung reduzieren" springt Mapbox, statt bei jedem Pin-Wechsel zu fliegen.
      duration: fittedOnce.current ? 600 : 0,
    });
    fittedOnce.current = true;
    lastAutoFit.current = bounds;
    reclusterRef.current();
    // Nur abgleichen/einpassen, wenn sich die Marker WIRKLICH ändern (nicht bei
    // jedem Re-Render durch neue Array-Referenz) -> Karte springt nicht mehr.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markersSig]);

  // Ausgewählten Pin hervorheben (nur Klasse umschalten, keine Neu-Erstellung)
  useEffect(() => {
    markerEls.current.forEach((el, slug) => {
      el.classList.toggle("sg-pin--active", slug === selectedSlug);
    });
    reclusterRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSlug]);

  // Sanft auf den ausgewählten Spot fliegen (Airbnb-Stil). Bei einer Wanderung
  // (focus.route) auf die ganze Route einpassen – über dem Sheet (padBottom).
  const focusRouteLen = focus?.route?.length ?? 0;
  const focusBoundsKey = focus?.bounds ? focus.bounds.join(",") : "";
  // Rand geändert (siehe lastAutoFit): dieselben Pins mit dem neuen Rand einpassen.
  const padKey = `${padding?.top ?? ""}|${padding?.right ?? ""}|${padding?.bottom ?? ""}|${padding?.left ?? ""}`;
  useEffect(() => {
    const map = mapRef.current;
    const bounds = lastAutoFit.current;
    if (!map || !bounds) return;
    autoFitting.current = true;
    map.fitBounds(bounds, {
      padding: { top: padding?.top ?? 90, right: padding?.right ?? 90, bottom: padding?.bottom ?? 90, left: padding?.left ?? 90 },
      maxZoom: 13,
      duration: 300,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur der Rand löst aus
  }, [padKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    lastAutoFit.current = null;
    const pad = { top: focus.padTop ?? 60, right: 60, left: 60, bottom: focus.padBottom ?? 0 };
    // Bevorzugt die sofort vorhandene Routen-Bounding-Box -> genau EIN Zoom auf den
    // finalen Ausschnitt (identisch zum fitBounds der Route), ohne aufs Nachladen der
    // Linie zu warten. Die Linie zeichnet sich später in den bereits richtigen
    // Ausschnitt -> kein Umspringen mehr.
    if (focus.bounds) {
      map.fitBounds(
        [
          [focus.bounds[0], focus.bounds[1]],
          [focus.bounds[2], focus.bounds[3]],
        ],
        { padding: pad, maxZoom: 15, duration: 600, essential: true },
      );
    } else if (focus.route && focus.route.length >= 2) {
      const b = new mapboxgl.LngLatBounds();
      focus.route.forEach((c) => b.extend(c));
      map.fitBounds(b, { padding: pad, maxZoom: 15, duration: 600, essential: true });
    } else {
      map.flyTo({
        center: [focus.lng, focus.lat],
        padding: pad,
        zoom: Math.max(map.getZoom(), 14),
        duration: 600,
        essential: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.lng, focus?.lat, focus?.padBottom, focusBoundsKey, focusRouteLen]);

  // Route neu zeichnen, wenn sie sich ändert
  useEffect(() => {
    syncRouteRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSig]);

  // Dezenter Highlight-Punkt (Sync mit dem Höhenprofil).
  // Auf die beiden Zahlen heruntergebrochen: `highlight` ist bei jedem Render ein neues
  // Array und würde den Effekt sonst dauernd neu auslösen, obwohl der Punkt gleich blieb.
  const hlLng = highlight?.[0];
  const hlLat = highlight?.[1];
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (hlLng != null && hlLat != null) {
      if (!hlMarker.current) {
        const el = document.createElement("div");
        el.className = "sg-hl-dot";
        hlMarker.current = new mapboxgl.Marker({ element: el })
          .setLngLat([hlLng, hlLat])
          .addTo(map);
      } else {
        hlMarker.current.setLngLat([hlLng, hlLat]);
      }
    } else {
      hlMarker.current?.remove();
      hlMarker.current = null;
    }
  }, [hlLng, hlLat]);

  // Zusatzpunkte (Wasserstellen, Hütten, Parkplatz) als Emoji-Pins wie 🥾/🏁.
  // Antippen zentriert den Punkt und meldet ihn nach oben (onPoiSelect) -> das
  // Kärtchen erscheint unten. Kein Mapbox-Popup mehr.
  const poiSig = (poi ?? [])
    .map(
      (p) =>
        `${p.kind}:${p.subtype ?? ""}:${p.lng},${p.lat}:${p.name ?? ""}:${p.label ?? ""}:${p.emoji ?? ""}`,
    )
    .join("|");
  // DOM-Elemente der POI-Pins pro Schlüssel -> Hervorhebung des gewählten Punkts.
  const poiEls = useRef<Map<string, HTMLElement>>(new Map());
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    poiMarkers.current.forEach((m) => m.remove());
    poiMarkers.current = [];
    poiEls.current.clear();
    for (const p of poi ?? []) {
      const emoji = p.emoji ?? poiEmoji(p.kind, p.subtype);
      const key = `${p.kind}:${p.lng},${p.lat}`;
      const wrap = document.createElement("button");
      wrap.type = "button";
      wrap.className = "sg-pin sg-pin--poi";
      // Ruhe-Ebene über den Routen-Enden. baseZ = wohin der Pin zurückfällt, wenn er
      // nicht mehr gewählt ist (der Hervorhebungs-Effekt hebt den gewählten kurz an).
      wrap.style.zIndex = "5";
      wrap.dataset.baseZ = "5";
      wrap.setAttribute("aria-label", p.name ? `${p.name} (${p.label ?? ""})`.trim() : p.label ?? emoji);
      const inner = document.createElement("span");
      inner.className = "sg-marker";
      inner.textContent = emoji;
      wrap.appendChild(inner);
      const marker = new mapboxgl.Marker({ element: wrap }).setLngLat([p.lng, p.lat]).addTo(map);
      wrap.addEventListener("click", (ev) => {
        // Nicht bis zur Karte durchreichen (sonst schlösse ein Klick z.B. Sheets).
        ev.stopPropagation();
        if (!onPoiSelectRef.current) return;
        selectPoi(p);
      });
      poiEls.current.set(key, wrap);
      poiMarkers.current.push(marker);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poiSig]);

  // Gewählten Punkt hervorheben (Pin wächst leicht) UND nach vorn holen, damit er nicht
  // hinter einem Nachbar-Pin liegt. z=6 ist über allen Pins (max Basis 5), aber weiter im
  // Marker-Layer der Karte -> die Karten-UI (Kärtchen, Controls) liegt ohnehin darüber.
  // Abgewählt fällt der Pin auf seine Basis-Ebene zurück (dataset.baseZ).
  useEffect(() => {
    const apply = (el: HTMLElement, key: string) => {
      const active = key === selectedPoiKey;
      el.classList.toggle("sg-pin--active", active);
      el.style.zIndex = active ? "6" : (el.dataset.baseZ ?? "");
    };
    poiEls.current.forEach(apply);
    routeEndEls.current.forEach(apply);
  }, [selectedPoiKey, poiSig]);

  if (!TOKEN) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-cream p-6 text-center text-sm text-muted">
        Karte nicht verfügbar — <code>NEXT_PUBLIC_MAPBOX_TOKEN</code> fehlt in
        .env.local.
      </div>
    );
  }

  // Der Ladeschirm liegt deckend VOR der Karte und blendet weg — die Karte selbst
  // braucht deshalb keine eigene Blende mehr (zwei überlagerte Blenden ergäben in der
  // Mitte einen sichtbaren Helligkeits-Einbruch).
  //
  // Die Klasse am Container darf sich NIE ändern: Mapbox hängt `mapboxgl-map` per
  // classList.add daran; React fasst className zwar nur an, wenn sich der String
  // ändert, schreibt dann aber das ganze Attribut neu und wirft Mapbox' Klasse raus.
  // Die Karte verlöre ihr eigenes CSS. Alles Wechselnde gehört darum nach außen.
  return (
    <div className="relative isolate h-full w-full">
      <div ref={containerRef} className={`h-full w-full ${mapClass ?? ""}`} />

      {/* Die Vorschau als EIN Bedienelement. Ein echter <button>, kein div mit onClick:
          So kommt man auch mit Tastatur und Screenreader hin, und die Beschriftung sagt,
          was passiert. Er liegt nach der Karte im DOM und damit über den Markern — die
          sollen hier bewusst nicht einzeln antippbar sein, dafür ist das Vollbild da. */}
      {preview && (
        <button
          type="button"
          onClick={onFullscreen}
          aria-label={openMapLabel}
          // Ebene 9, mit Absicht knapp UNTER 10. Die Ebenen-Leiter der Karten steht in
          // globals.css: Marker (bis 6) < Standort (8) < Bedienung und Attribution (10)
          // < Schutzfläche (20). Auf 10 lag die Fläche gleichauf mit der Attribution und
          // gewann als spätere Zeile — das Mapbox-Logo und der „i"-Knopf waren nicht mehr
          // antippbar. Das ist nicht nur unschön, sondern verstösst gegen Mapbox' Regeln
          // zur Namensnennung. Auf 9 deckt sie alles ab, worauf hier niemand tippen soll
          // (Karte, Pins), und lässt genau das durch, was durchmuss.
          className="sg-native-tap absolute inset-0 z-[9] cursor-pointer"
        >
          {/* Der Hinweis, dass hier etwas passiert. Rein dekorativ (der Knopf ist die
              ganze Fläche), deshalb pointer-events-none und aria-hidden. Ohne ihn sieht
              die Karte aus wie ein Bild, und niemand käme auf die Idee zu tippen. */}
          <span
            aria-hidden
            className="pointer-events-none absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-[var(--sg-map-tile-r)] border border-black/5 bg-white/80 text-ink shadow-[var(--sg-map-tile-shadow)] backdrop-blur-md"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 3 21 3 21 9" />
              <polyline points="9 21 3 21 3 15" />
              <line x1="21" y1="3" x2="14" y2="10" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </svg>
          </span>
        </button>
      )}

      {/* Ohne WebGL ersetzt der Hinweis den Ladeschirm — der würde ohne Karte für
          immer schimmern (sein Sicherheitsnetz hängt an bindMap, das nie lief). */}
      {mapDead ? <MapUnavailableScreen /> : <MapLoadingScreen {...loading} />}
    </div>
  );
}
