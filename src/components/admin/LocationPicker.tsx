"use client";

import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { SEARCH_BOX, SEARCH_CENTER, SEARCH_COUNTRIES } from "@/lib/spot-create";
import { useEffect, useRef, useState } from "react";
import { MapLoadingScreen, useMapLoading } from "../MapLoading";
import { MapUnavailableScreen, tryCreateMap } from "../MapUnavailable";
import { RecenterControl } from "../mapControls";
import { useLatestRef } from "@/lib/use-latest-ref";
import { declutterBasemap } from "@/lib/map-declutter";
import type { MapPoi } from "@/lib/geo";
import { poiEmoji, poiDeLabel } from "@/lib/poi";
import { locatePlace } from "@/lib/spot-create-actions";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
type Pt = { lat: number; lng: number } | null;

// Welcher Punkt wird gerade auf der Karte gesetzt? null = normaler Modus (Spot/Route).
// Parkplatz ist einmalig (ein Klick, dann fertig), Wasser/Hütte sammeln (Modus bleibt).
export type PlacingKind = "parking" | "water" | "hut" | null;

// Darstellung der Zusatzpunkt-Typen an EINER Stelle -> Admin und (analog) User-Karte
// bleiben einheitlich, Farbe/Symbol nie doppelt gepflegt.
export const POI_STYLE: Record<"water" | "hut", { emoji: string; color: string; label: string }> = {
  water: { emoji: "💧", color: "#0ea5e9", label: "Wasserstelle" },
  hut: { emoji: "🛖", color: "#b45309", label: "Hütte" },
};

function fc(coords: [number, number][]) {
  return {
    type: "FeatureCollection" as const,
    features:
      coords.length >= 2
        ? [
            {
              type: "Feature" as const,
              geometry: { type: "LineString" as const, coordinates: coords },
              properties: {},
            },
          ]
        : [],
  };
}

// Eine Karte mit EINEM klaren Standardzweck:
//  - mode "route": Klick setzt Wegpunkte (Start → Ziel)
//  - mode "point": Klick setzt den Spot-Punkt
// Der Parkplatz wird NUR gesetzt, wenn placingParking=true (eigener Schritt im Formular)
// -> ein Klick setzt ihn, danach meldet onParkingPlaced() das Ende des Schritts.
export default function LocationPicker({
  mode,
  spot,
  parking,
  route,
  line,
  placing,
  waterStops,
  huts,
  pins = [],
  vias = [],
  selectedVia = null,
  onViaMove,
  onViaSelect,
  onLineTap,
  onSet,
  onRouteChange,
  onPoiChange,
  onExitPlacing,
  focus = null,
  searchMovesPin = false,
}: {
  mode: "point" | "route";
  spot: Pt;
  parking: Pt;
  route: [number, number][];
  line: [number, number][];
  placing: PlacingKind;
  waterStops: MapPoi[];
  huts: MapPoi[];
  // Feste Punkte, die die Karte nur ANZEIGT (nicht ziehbar, kein Klick-Ziel): die
  // Stationen einer kuratierten Runde. Sie gehören dem Stationen-Abschnitt des
  // Formulars, nicht der Karte – hier sollen sie nur sichtbar sein.
  pins?: { lat: number; lng: number; label: string; title?: string }[];
  // Wegpunkte ohne Geschichte einer Runde (TourForm, Migration 0071): kleine ziehbare
  // Punkte; Tippen auf die LINIE setzt einen neuen (onLineTap). Alles optional: Der
  // Wander-Editor übergibt nichts davon und behält sein Verhalten (Klick hängt an).
  vias?: { id: string; lng: number; lat: number }[];
  selectedVia?: string | null;
  onViaMove?: (id: string, lng: number, lat: number) => void;
  onViaSelect?: (id: string | null) => void;
  onLineTap?: (lng: number, lat: number) => void;
  onSet: (which: "spot" | "parking", lat: number | null, lng: number | null) => void;
  onRouteChange: (coords: [number, number][]) => void;
  onPoiChange: (kind: "water" | "hut", pois: MapPoi[]) => void;
  // Beendet den (einmaligen) Setz-Schritt, z.B. nach dem Parkplatz-Klick.
  onExitPlacing: () => void;
  /** Wo die Karte startet, solange noch nichts gesetzt ist (Neuer Spot: der gefundene Ort). */
  focus?: Pt;
  /**
   * Darf ein Suchtreffer einen schon gesetzten Spot-Punkt versetzen? Nur beim Anlegen (Neuer
   * Spot). Beim Bearbeiten setzt die Suche den Punkt nur, solange noch keiner da ist: Wer zur
   * Orientierung „Parkplatz Gaisberg" sucht, soll den Spot nicht verschieben (Review 11.12.2026).
   */
  searchMovesPin?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const { bindMap, loading } = useMapLoading();
  // Kein WebGL auf diesem Gerät -> Hinweis statt Karte (siehe MapUnavailable.tsx).
  const [mapDead, setMapDead] = useState(false);
  const pointMarkers = useRef<Record<"spot" | "parking", mapboxgl.Marker | null>>({
    spot: null,
    parking: null,
  });
  const routeMarkers = useRef<mapboxgl.Marker[]>([]);
  const poiMarkers = useRef<mapboxgl.Marker[]>([]);
  const pinMarkers = useRef<mapboxgl.Marker[]>([]);
  // Wegpunkt-Marker nach Kennung, damit ein Neu-Render sie NICHT neu baut: Ein Marker, der
  // mitten im Ziehen entfernt und neu angelegt wird, verliert seinen Zug (kein dragend,
  // springt zurück). Genau das passierte, wenn die Antwort der Neuberechnung während des
  // Ziehens eintraf.
  const viaMarkers = useRef<Map<string, { marker: mapboxgl.Marker; el: HTMLDivElement; dragging: boolean }>>(
    new Map(),
  );
  // Wann zuletzt ein Wegpunkt losgelassen wurde: Der Klick, der dem Loslassen folgt, darf
  // auf der Karte nichts auslösen (er träfe sonst die Karte statt des inzwischen neu
  // gesetzten Markers und hübe die Auswahl auf).
  const lastViaDragEndRef = useRef(0);

  // Die Karte wird einmal aufgebaut, ihre Handler leben danach weiter. Alles, was sie
  // brauchen, liegt in Refs -> sie lesen immer den neuesten Stand statt der Props vom
  // ersten Render. Siehe use-latest-ref.ts.
  const onSetRef = useLatestRef(onSet);
  const onViaMoveRef = useLatestRef(onViaMove);
  const onViaSelectRef = useLatestRef(onViaSelect);
  const onLineTapRef = useLatestRef(onLineTap);
  const selectedViaRef = useLatestRef(selectedVia);
  const onRouteRef = useLatestRef(onRouteChange);
  const onPoiRef = useLatestRef(onPoiChange);
  const onExitPlacingRef = useLatestRef(onExitPlacing);
  const modeRef = useLatestRef(mode);
  const placingRef = useLatestRef(placing);
  const waterRef = useLatestRef(waterStops);
  const hutRef = useLatestRef(huts);
  const routeRef = useLatestRef(route);
  const lineRef = useLatestRef(line);
  const spotRef = useLatestRef(spot);
  const searchMovesPinRef = useLatestRef(searchMovesPin);
  const focusRef = useLatestRef(focus);
  const parkingRef = useLatestRef(parking);

  // Kommt die Kartenmitte erst nach dem Laden (Neuer Spot: Lage aus OSM), fliegt die Karte hin,
  // solange der Admin noch nichts gesetzt oder gezeichnet hat.
  const focusLat = focus?.lat;
  const focusLng = focus?.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || focusLat == null || focusLng == null) return;
    if (routeRef.current.length) return;
    if (spotRef.current && (spotRef.current.lat !== focusLat || spotRef.current.lng !== focusLng)) return;
    map.flyTo({ center: [focusLng, focusLat], zoom: Math.max(map.getZoom(), 16), duration: 700 });
  }, [focusLat, focusLng, routeRef, spotRef]);

  // "Zentrieren": auf alle relevanten Punkte/die Route zoomen
  const recenterRef = useLatestRef(() => {
    const map = mapRef.current;
    if (!map) return;
    const coords: [number, number][] = [];
    if (lineRef.current.length >= 2) coords.push(...lineRef.current);
    else if (routeRef.current.length) coords.push(...routeRef.current);
    if (spotRef.current) coords.push([spotRef.current.lng, spotRef.current.lat]);
    if (parkingRef.current) coords.push([parkingRef.current.lng, parkingRef.current.lat]);
    for (const p of waterRef.current) coords.push([p.lng, p.lat]);
    for (const p of hutRef.current) coords.push([p.lng, p.lat]);
    if (coords.length === 0) {
      if (focusRef.current) map.jumpTo({ center: [focusRef.current.lng, focusRef.current.lat], zoom: 16 });
      return;
    }
    if (coords.length === 1) {
      map.flyTo({ center: coords[0], zoom: Math.max(map.getZoom(), 14), duration: 500 });
      return;
    }
    const b = new mapboxgl.LngLatBounds();
    coords.forEach((c) => b.extend(c));
    map.fitBounds(b, { padding: 60, maxZoom: 15, duration: 500 });
  });

  // Orts-/POI-Suche (Mapbox Search Box API): Land Salzburg samt Grenzgebiet (Bayern, Tirol,
  // Oberösterreich, Steiermark, Kärnten), dasselbe Gebiet wie „Neuer Spot“ (lib/spot-create.ts).
  type Hit = { name: string; detail: string; address: string; center: [number, number]; poi: boolean };
  const [q, setQ] = useState("");
  const [fetched, setFetched] = useState<Hit[]>([]);
  // Gesucht wird erst bei Enter oder „Suchen“: eine Mapbox-Anfrage je Suche statt je Tipp-Pause.
  // Die Liste gehört zu genau diesem Suchtext; tippt der Admin weiter, verschwindet sie.
  const [searched, setSearched] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const listOpen = searched !== null && searched === q.trim();
  const results = listOpen ? fetched : [];
  const reqRef = useRef(0);
  function submitSearch() {
    if (listOpen && results[0]) goTo(results[0]);
    else void runSearch();
  }
  async function runSearch() {
    const query = q.trim();
    if (query.length < 2 || searching) return;
    const id = ++reqRef.current;
    setSearching(true);
    try {
      const url = `https://api.mapbox.com/search/searchbox/v1/forward?q=${encodeURIComponent(
        query,
      )}&access_token=${TOKEN}&language=de&country=${SEARCH_COUNTRIES.join(",")}&bbox=${[
        SEARCH_BOX.west,
        SEARCH_BOX.south,
        SEARCH_BOX.east,
        SEARCH_BOX.north,
      ].join(",")}&proximity=${SEARCH_CENTER.lng},${SEARCH_CENTER.lat}&limit=6`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const data = res.ok ? await res.json() : {};
      if (id !== reqRef.current) return;
      const feats = (data.features ?? []) as {
        properties?: { name?: string; full_address?: string; place_formatted?: string; feature_type?: string };
        geometry?: { coordinates?: [number, number] };
      }[];
      setFetched(
        feats
          .filter((f) => f.geometry?.coordinates)
          .map((f) => ({
            name: f.properties?.name ?? "",
            detail: f.properties?.place_formatted ?? "",
            address: f.properties?.full_address ?? "",
            center: f.geometry!.coordinates!,
            poi: f.properties?.feature_type === "poi",
          })),
      );
      setSearched(query);
    } catch {
      if (id === reqRef.current) {
        setFetched([]);
        setSearched(query);
      }
    } finally {
      if (id === reqRef.current) setSearching(false);
    }
  }

  // Ein Treffer aus der Suche setzt den Punkt gleich selbst (Anton 11.12.2026: „hat nur
  // hingezoomt, aber nicht die Stelle markiert"). Die Lage kommt aus OpenStreetMap, nicht aus
  // Mapbox' Suche: deren Koordinaten dürfen nicht gespeichert werden (lib/osm-nominatim.ts). Findet OpenStreetMap den Ort nicht, steht die Karte nah dran und der Admin tippt.
  const [locating, setLocating] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const locateSeq = useRef(0);
  function goTo(hit: Hit) {
    const map = mapRef.current;
    setFetched([]);
    setSearched(null);
    setQ("");
    setNotFound(false);
    // Jede neue Suche beendet eine laufende (sonst flöge die Karte später zurück).
    const my = ++locateSeq.current;
    setLocating(false);
    const p = placingRef.current;
    const spotTarget = modeRef.current === "point" && (searchMovesPinRef.current || !spotRef.current);
    const target: "spot" | "parking" | "water" | "hut" | null = p ?? (spotTarget ? "spot" : null);
    if (!hit.poi || !target) {
      map?.flyTo({ center: hit.center, zoom: hit.poi ? 16 : 14, duration: 800 });
      return;
    }
    map?.flyTo({ center: hit.center, zoom: 17, duration: 800 });
    setLocating(true);
    // Mapbox-Mitte nur als Suchmitte (die Karte ist Mapbox); gespeichert wird nur, was OSM liefert.
    locatePlace({ name: hit.name, address: hit.address, center: { lat: hit.center[1], lng: hit.center[0] } })
      .then((r) => {
        if (my !== locateSeq.current) return;
        const pt = r.ok ? r.place.pin : null;
        if (!pt) {
          setNotFound(true);
          return;
        }
        mapRef.current?.flyTo({ center: [pt.lng, pt.lat], zoom: 17, duration: 600 });
        // Wasser oder Hütte: das, was JETZT gewählt ist (der Admin kann inzwischen umgeschaltet haben).
        const now = placingRef.current;
        const kind = now === "water" || now === "hut" ? now : target === "water" || target === "hut" ? target : null;
        if (kind) {
          const list = kind === "water" ? waterRef.current : hutRef.current;
          onPoiRef.current(kind, [...list, { lng: pt.lng, lat: pt.lat, ...(hit.name ? { name: hit.name } : {}) }]);
        } else if (target === "spot" || target === "parking") {
          onSetRef.current(target, pt.lat, pt.lng);
          if (target === "parking") onExitPlacingRef.current();
        }
      })
      .catch(() => {
        if (my === locateSeq.current) setNotFound(true);
      })
      .finally(() => {
        if (my === locateSeq.current) setLocating(false);
      });
  }
  // Tippt der Admin selbst, solange noch gesucht wird, gilt sein Tipp.
  const cancelLocateRef = useLatestRef(() => {
    locateSeq.current++;
    setLocating(false);
    setNotFound(false);
  });

  useEffect(() => {
    if (!TOKEN || !ref.current || mapRef.current) return;
    // Für den Abbau unten: die Map der Wegpunkt-Marker, wie sie zu DIESER Karte gehört.
    const viaMap = viaMarkers.current;
    mapboxgl.accessToken = TOKEN;
    // Über tryCreateMap statt `new mapboxgl.Map`: Ohne WebGL gibt es `null` und einen
    // Hinweis statt der Karte (Begründung in MapUnavailable.tsx) — auch im Admin, sonst
    // sähe ausgerechnet der Admin die einzige andersartige Fehlerseite.
    const map = tryCreateMap({
      container: ref.current,
      style: "mapbox://styles/mapbox/outdoors-v12",
      center: [13.05, 47.6],
      zoom: 9,
      cooperativeGestures: true,
      // Gleiche Regel wie auf den öffentlichen Karten (SpotMap): Attribution kompakt,
      // Logo bleibt. Sonst sähe ausgerechnet der Admin eine vierte Variante.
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
    map.addControl(new mapboxgl.AttributionControl({ compact: true }));
    // Auch hier aufgeräumt (Begründung in map-declutter.ts): Der Admin soll den Punkt auf
    // derselben Karte setzen, die der Gast später sieht — sonst sitzt der Marker an einem
    // fremden POI-Symbol, das es öffentlich gar nicht gibt. Zum Wiederfinden einer Adresse
    // ist die Suche oben da.
    declutterBasemap(map);
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new RecenterControl(() => recenterRef.current()), "top-right");
    map.on("load", () => {
      map.addSource("sg-route", { type: "geojson", data: fc(lineRef.current) });
      // Unsichtbare, breite Trefferlinie für „auf die Linie tippen" (Wegpunkte einer
      // Runde). Liegt unter den sichtbaren Linien und tut ohne onLineTap nichts.
      map.addLayer({
        id: "sg-route-hit",
        type: "line",
        source: "sg-route",
        paint: { "line-color": "#000000", "line-width": 24, "line-opacity": 0 },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      map.on("mouseenter", "sg-route-hit", () => {
        if (onLineTapRef.current) map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "sg-route-hit", () => {
        map.getCanvas().style.cursor = "";
      });
      map.addLayer({
        id: "sg-route-out",
        type: "line",
        source: "sg-route",
        paint: { "line-color": "#ffffff", "line-width": 6.5 },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      map.addLayer({
        id: "sg-route-line",
        type: "line",
        source: "sg-route",
        paint: { "line-color": "#e04848", "line-width": 3.5 },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      // Beim Öffnen (v.a. Bearbeiten) automatisch auf alle gesetzten Punkte/Route einpassen
      recenterRef.current();
    });
    map.on("click", (ev) => {
      const { lng, lat } = ev.lngLat;
      cancelLocateRef.current();
      // Wegpunkte (nur mit onLineTap): Ein Tipp auf die Linie setzt einen neuen, auch wenn
      // gerade einer ausgewählt ist (mehrere hintereinander setzen, ohne jedes Mal erst
      // abzuwählen). Ein Tipp daneben hebt nur die Auswahl auf; sonst läuft alles wie bisher.
      if (onLineTapRef.current) {
        if (Date.now() - lastViaDragEndRef.current < 400) return;
        if (
          map.getLayer("sg-route-hit") &&
          map.queryRenderedFeatures(ev.point, { layers: ["sg-route-hit"] }).length > 0
        ) {
          onLineTapRef.current(lng, lat);
          return;
        }
        if (selectedViaRef.current) {
          onViaSelectRef.current?.(null);
          return;
        }
      }
      const p = placingRef.current;
      if (p === "parking") {
        // Einmaliger Schritt: ein Klick setzt den Parkplatz, dann fertig.
        onSetRef.current("parking", lat, lng);
        onExitPlacingRef.current();
      } else if (p === "water") {
        // Sammeln: jeder Klick hängt eine Wasserstelle an, Modus bleibt aktiv.
        onPoiRef.current("water", [...waterRef.current, { lng, lat }]);
      } else if (p === "hut") {
        onPoiRef.current("hut", [...hutRef.current, { lng, lat }]);
      } else if (modeRef.current === "route") {
        onRouteRef.current([...routeRef.current, [lng, lat]]);
      } else {
        onSetRef.current("spot", lat, lng);
      }
    });
    // Ladeschirm über der Karte, bis das erste fertige Kartenbild steht (siehe MapLoading).
    const unbindLoading = bindMap(map);
    mapRef.current = map;
    return () => {
      unbindLoading();
      // Marker gehören zur zerstörten Karte. Refs leeren (und Marker entfernen),
      // damit sie beim Neu-Mounten (z. B. Client-Navigation aus dem Menü) auf der
      // NEUEN Karte frisch erstellt werden statt auf der toten hängen zu bleiben.
      pointMarkers.current.spot?.remove();
      pointMarkers.current.parking?.remove();
      pointMarkers.current = { spot: null, parking: null };
      routeMarkers.current.forEach((m) => m.remove());
      routeMarkers.current = [];
      poiMarkers.current.forEach((m) => m.remove());
      poiMarkers.current = [];
      viaMap.forEach((v) => v.marker.remove());
      viaMap.clear();
      map.remove();
      mapRef.current = null;
    };
    // Die Karte soll GENAU EINMAL aufgebaut werden. Alles hier Gelistete ist
    // identitätsstabil (Refs bzw. bindMap aus useCallback([])) -> der Effekt läuft
    // trotz der langen Liste weiterhin nur beim Einhängen.
  }, [
    bindMap,
    cancelLocateRef,
    hutRef,
    lineRef,
    modeRef,
    onExitPlacingRef,
    onLineTapRef,
    onPoiRef,
    onRouteRef,
    onSetRef,
    onViaSelectRef,
    placingRef,
    recenterRef,
    routeRef,
    selectedViaRef,
    waterRef,
  ]);

  // Einzelpunkte (Spot/Parkplatz) — immer über den Routen-Markern (z-index)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pts: Record<"spot" | "parking", Pt> = { spot, parking };
    (Object.keys(pts) as ("spot" | "parking")[]).forEach((w) => {
      const p = pts[w];
      if (p) {
        if (!pointMarkers.current[w]) {
          const el = document.createElement("div");
          if (w === "parking") {
            el.style.cssText =
              "display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45);background:#2563eb;color:#fff;font-size:12px;font-weight:700;cursor:grab";
            el.textContent = "P";
          } else {
            el.style.cssText =
              "width:20px;height:20px;border-radius:9999px;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45);background:#cc2924;cursor:grab";
          }
          // Einheitliche Höhen-Ordnung (oben = wichtiger): Wegpunkte 2 < Ziel 3 <
          // Start 4 < POIs 5 < Parkplatz 6 < Spot 7. So verdeckt nichts das Wichtigere.
          el.style.zIndex = w === "parking" ? "6" : "7";
          const m = new mapboxgl.Marker({ element: el, draggable: true })
            .setLngLat([p.lng, p.lat])
            .addTo(map);
          m.on("dragend", () => {
            cancelLocateRef.current();
            const ll = m.getLngLat();
            onSetRef.current(w, ll.lat, ll.lng);
          });
          pointMarkers.current[w] = m;
        } else {
          pointMarkers.current[w]!.setLngLat([p.lng, p.lat]);
        }
      } else {
        pointMarkers.current[w]?.remove();
        pointMarkers.current[w] = null;
      }
    });
  }, [spot, parking, onSetRef, cancelLocateRef]);

  // Route: Linie + ziehbare Kontrollpunkt-Marker (Start immer über Ziel)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("sg-route") as mapboxgl.GeoJSONSource | undefined;
    if (src) src.setData(fc(line));

    routeMarkers.current.forEach((m) => m.remove());
    routeMarkers.current = [];
    route.forEach(([lng, lat], i) => {
      const isStart = i === 0;
      const isEnd = i === route.length - 1 && route.length > 1;
      const el = document.createElement("div");
      el.style.cssText =
        "display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:9999px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);font-size:11px;color:#fff;cursor:grab;background:" +
        (isStart ? "#16a34a" : isEnd ? "#cc2924" : "#6b7280");
      el.textContent = isStart ? "🥾" : isEnd ? "🏁" : String(i + 1);
      // Start 4 über Ziel 3 über den nummerierten Wegpunkten 2 (siehe Ordnung oben).
      el.style.zIndex = isStart ? "4" : isEnd ? "3" : "2";
      const m = new mapboxgl.Marker({ element: el, draggable: true })
        .setLngLat([lng, lat])
        .addTo(map);
      m.on("dragend", () => {
        const ll = m.getLngLat();
        const next = routeRef.current.map((c, idx) =>
          idx === i ? ([ll.lng, ll.lat] as [number, number]) : c,
        );
        onRouteRef.current(next);
      });
      // Ein Klick auf den Marker darf nicht bis zur Karte durchfallen: Dort hinge er einen
      // Punkt genau unter den Marker (Wander-Editor) oder setzte das Ziel auf den Start.
      el.addEventListener("click", (e) => e.stopPropagation());
      routeMarkers.current.push(m);
    });
  }, [route, line, onRouteRef, routeRef]);

  // Wegpunkte ohne Geschichte: kleine weisse Punkte, ziehbar, Klick wählt aus. Die Marker
  // werden nach Kennung ABGEGLICHEN, nie pauschal neu gebaut: neue anlegen, verschwundene
  // entfernen, vorhandene nur nachziehen (und nie, solange sie gerade gezogen werden). Die
  // Kennung hängt an der Lage (viaIdOf), nach dem Loslassen ist der Marker also ein neuer.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const style = (el: HTMLDivElement, sel: boolean) => {
      el.style.cssText =
        "width:18px;height:18px;border-radius:9999px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.35);cursor:grab;border:" +
        (sel ? "3px solid #cc2924" : "2px solid #6b7280");
      // Höhenordnung (siehe oben): unter Ziel 3 und Start 4, über den Stations-Pins 1.
      el.style.zIndex = "2";
    };
    const seen = new Set<string>();
    for (const v of vias) {
      seen.add(v.id);
      let entry = viaMarkers.current.get(v.id);
      if (!entry) {
        const el = document.createElement("div");
        el.title = "Wegpunkt";
        const marker = new mapboxgl.Marker({ element: el, draggable: true })
          .setLngLat([v.lng, v.lat])
          .addTo(map);
        const created = { marker, el, dragging: false };
        marker.on("dragstart", () => {
          created.dragging = true;
        });
        marker.on("dragend", () => {
          created.dragging = false;
          lastViaDragEndRef.current = Date.now();
          const ll = marker.getLngLat();
          onViaMoveRef.current?.(v.id, ll.lng, ll.lat);
        });
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          // Der Klick nach dem Loslassen ist kein Auswählen.
          if (Date.now() - lastViaDragEndRef.current < 400) return;
          onViaSelectRef.current?.(v.id);
        });
        viaMarkers.current.set(v.id, created);
        entry = created;
      } else if (!entry.dragging) {
        const ll = entry.marker.getLngLat();
        if (Math.abs(ll.lng - v.lng) > 1e-9 || Math.abs(ll.lat - v.lat) > 1e-9) entry.marker.setLngLat([v.lng, v.lat]);
      }
      style(entry.el, v.id === selectedVia);
    }
    for (const [id, entry] of viaMarkers.current) {
      if (seen.has(id) || entry.dragging) continue;
      entry.marker.remove();
      viaMarkers.current.delete(id);
    }
  }, [vias, selectedVia, onViaMoveRef, onViaSelectRef]);

  // Reine Anzeige-Pins (Stationen einer Runde): nummeriert, NICHT ziehbar. Sie liegen
  // unter allem Setzbaren (zIndex 1), damit sie Start/Ziel nie verdecken.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarkers.current.forEach((m) => m.remove());
    pinMarkers.current = [];
    for (const p of pins) {
      const el = document.createElement("div");
      el.style.cssText =
        "display:flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:9999px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);background:#111;color:#fff;font-size:10px;font-weight:700";
      el.textContent = p.label;
      el.style.zIndex = "1";
      if (p.title) el.title = p.title;
      pinMarkers.current.push(new mapboxgl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map));
    }
  }, [pins]);

  // Zusatzpunkte (Wasserstellen, Hütten): ziehbare Emoji-Marker, beide Typen in einem
  // Effekt neu aufgebaut. Ziehen aktualisiert nur den einen Punkt (Name bleibt erhalten).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    poiMarkers.current.forEach((m) => m.remove());
    poiMarkers.current = [];
    const kinds: ["water" | "hut", MapPoi[]][] = [
      ["water", waterStops],
      ["hut", huts],
    ];
    for (const [kind, pois] of kinds) {
      const style = POI_STYLE[kind];
      pois.forEach((p, i) => {
        const el = document.createElement("div");
        el.style.cssText =
          "display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:9999px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);font-size:12px;cursor:grab;background:" +
          style.color;
        // Symbol richtet sich nach dem Untertyp (z.B. 🚰 Trinkbrunnen), wie auf der
        // User-Karte -> Admin und User sehen dasselbe.
        el.textContent = poiEmoji(kind, p.subtype);
        const label = poiDeLabel(kind, p.subtype);
        el.title = p.name ? `${label}: ${p.name}` : label;
        // POIs über den Routen-Markern, unter Parkplatz/Spot (siehe Ordnung oben).
        el.style.zIndex = "5";
        const m = new mapboxgl.Marker({ element: el, draggable: true })
          .setLngLat([p.lng, p.lat])
          .addTo(map);
        m.on("dragend", () => {
          cancelLocateRef.current();
          const ll = m.getLngLat();
          const arr = kind === "water" ? waterRef.current : hutRef.current;
          const next = arr.map((c, idx) =>
            idx === i ? { ...c, lng: ll.lng, lat: ll.lat } : c,
          );
          onPoiRef.current(kind, next);
        });
        poiMarkers.current.push(m);
      });
    }
  }, [waterStops, huts, hutRef, onPoiRef, waterRef, cancelLocateRef]);

  if (!TOKEN) {
    return (
      <div className="flex h-72 items-center justify-center rounded-[14px] bg-black/5 text-sm text-muted">
        Karte nicht verfügbar (Mapbox-Token fehlt).
      </div>
    );
  }

  // Farbe/Text des aktiven Setz-Schritts an einer Stelle.
  const placingInfo =
    placing === "parking"
      ? { color: "#2563eb", banner: "🅿️ Parkplatz antippen", hint: "🅿️ Tippe jetzt den Parkplatz auf der Karte." }
      : placing === "water"
        ? { color: POI_STYLE.water.color, banner: `${POI_STYLE.water.emoji} Wasserstellen antippen`, hint: `${POI_STYLE.water.emoji} Tippe Wasserstellen auf die Karte. Fertig-Knopf beendet.` }
        : placing === "hut"
          ? { color: POI_STYLE.hut.color, banner: `${POI_STYLE.hut.emoji} Hütten antippen`, hint: `${POI_STYLE.hut.emoji} Tippe Hütten auf die Karte. Fertig-Knopf beendet.` }
          : null;

  const hint = placingInfo
    ? placingInfo.hint
    : mode === "route"
      ? "Auf die Karte tippen setzt Start → Wegpunkte → Ziel. Marker ziehen verschiebt sie."
      : "Auf die Karte tippen setzt den Spot-Punkt (Marker ziehen verschiebt ihn).";

  return (
    <div>
      <div className="relative">
        <div className="relative isolate h-72 w-full overflow-hidden rounded-[14px]">
          <div ref={ref} className="h-full w-full" />
          {/* Ohne WebGL ersetzt der Hinweis den Ladeschirm (siehe MapUnavailable.tsx). */}
          {mapDead ? <MapUnavailableScreen /> : <MapLoadingScreen {...loading} />}
        </div>

        {/* Ortssuche: Enter oder „Suchen“ sucht, Enter auf der Liste nimmt den ersten Treffer. */}
        <div className="absolute left-2 top-2 z-10 w-[min(300px,78%)]">
          {/* Kein <form>: Die Karte steckt im Spot-Formular, Enter darf das nicht absenden. */}
          <div
            role="search"
            className="flex items-center rounded-full border border-black/10 bg-white/95 shadow-sm backdrop-blur focus-within:border-accent"
          >
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitSearch();
                } else if (e.key === "Escape") setSearched(null);
              }}
              enterKeyHint="search"
              placeholder="Ort suchen"
              className="min-w-0 flex-1 bg-transparent py-2 pl-3.5 pr-1 text-sm text-ink outline-none"
            />
            <button
              type="button"
              onClick={submitSearch}
              disabled={q.trim().length < 2 || searching}
              className="sg-hit m-0.5 shrink-0 cursor-pointer rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-default disabled:opacity-40"
            >
              {searching ? "Sucht …" : "Suchen"}
            </button>
          </div>
          {listOpen && (
            <ul className="mt-1 overflow-hidden rounded-[12px] border border-black/10 bg-white shadow-lg">
              {results.length === 0 && <li className="px-3 py-2 text-sm text-muted">Nichts gefunden.</li>}
              {results.map((r, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => goTo(r)}
                    className="cursor-pointer flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-black/5"
                  >
                    <span className="mt-0.5 shrink-0 text-xs">{r.poi ? "📍" : "🗺️"}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{r.name}</span>
                      {r.detail && (
                        <span className="block truncate text-xs text-muted">{r.detail}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Deutliches Banner im aktiven Setz-Schritt (Parkplatz/Wasser/Hütte). Unter dem
            Suchfeld, nicht darauf (Anton 11.12.2026: verdeckte die Suche am iPhone); eine
            offene Trefferliste liegt darüber. */}
        {placingInfo && (
          // Rechts bleibt Platz für die Kartenknöpfe; der Banner ist kurz, die Erklärung steht
          // im Hinweis unter der Karte.
          <div className="pointer-events-none absolute left-2 right-14 top-[52px] flex justify-start">
            <span
              className="max-w-full truncate rounded-full px-3.5 py-1.5 text-sm font-semibold text-white shadow-md"
              style={{ background: placingInfo.color }}
            >
              {placingInfo.banner}
            </span>
          </div>
        )}
      </div>

      <p
        className="mt-1.5 text-xs"
        style={placingInfo ? { color: placingInfo.color, fontWeight: 500 } : undefined}
      >
        <span className={placingInfo ? "" : "text-muted"}>
          {locating ? "Genaue Stelle wird gesucht …" : notFound ? "Genaue Stelle nicht gefunden, bitte antippen." : hint}
        </span>
      </p>
    </div>
  );
}
