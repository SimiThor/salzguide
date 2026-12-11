"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { AdminCategory } from "@/lib/admin";
import {
  generateSpotTexts,
  saveSpot,
  snapRoute,
  translateSpotTextsAll,
  type GenerateTextsInput,
  type SpotInput,
  type SpotTexts,
} from "@/lib/admin-actions";
import { adminErrorText } from "@/lib/admin-errors";
import { SPOT_KINDS, cleanPlaceName, subtypesForKind, type PlaceChoice } from "@/lib/spot-create";
import {
  findSpotPlaces,
  loadSpotCreateStock,
  locatePlace,
  officialName,
  placeFacts,
  prepareSpotDraft,
} from "@/lib/spot-create-actions";
import {
  POINT_DURATIONS,
  bestSeasonFor,
  carouselIds,
  stockHints,
  suggestMode,
  suggestSeasons,
  type Season,
  type StockRow,
} from "@/lib/spot-create-rules";
import { formatHikingDuration, suggestDifficulty, type MapPoi } from "@/lib/geo";
import type { RoutePoi } from "@/lib/osm-geo";
import { poiDeLabel, poiEmoji } from "@/lib/poi";
import { slugify } from "@/lib/slug";
import { emptyManualWeek } from "@/lib/opening-hours";
import { ACCESS_OPTIONS, AREA_GROUPS, BEST_SEASONS, DIFFICULTIES, FAME_LEVELS, PRICE_LEVELS } from "@/lib/spot-options";
import { PUSH_TRAITS, PUSH_TRAIT_LABELS } from "@/lib/push/conditions";
import LocationPicker, { POI_STYLE } from "./LocationPicker";
import PhotoUploader from "./PhotoUploader";
import VideoUploader from "./VideoUploader";
import BackButton from "@/components/BackButton";
import Busy from "@/components/Busy";
import { ChevronLeft } from "@/components/icons";
import {
  OLD_STORES,
  STORE,
  answered,
  blank,
  firstOpen,
  hoursAsked,
  isRoute,
  nextStep,
  prevStep,
  routePointsOf,
  sequence,
  shapeOf,
  typeOf,
  type LngLat,
  type Pt,
  type Shape,
  type Snap,
  type Step,
  type W,
} from "@/lib/spot-create-flow";

// Neuer Spot, eine Frage je Bildschirm (Anton 11.12.2026: „so wie das auch Apple machen würde
// oder Airbnb"). Gemessen am Bestand von 107 Spots, siehe lib/spot-create-rules.ts:
//   • Punkt oder Route ist eine eigene Frage: Aussichtspunkt und Klamm gibt es als beides.
//   • Eine Route endet am Start (Runde), geht denselben Weg zurück oder endet woanders.
//   • Hütten und Trinkwasser am Weg schlägt ein fester OpenStreetMap-Auszug vor.
//   • Was der Bestand zuverlässig vorgibt (Karussell, Gegend, Emoji, Beste Zeit …), wird nicht
//     gefragt, sondern auf dem Prüf-Bildschirm gezeigt und kann dort geändert werden.
//   • Texte schreibt die KI im Hintergrund, sobald alles Inhaltliche feststeht (beim Foto-
//     Schritt), danach folgen die Übersetzungen. Gespeichert wird immer erst als Entwurf.
// Der Stand liegt im Browser (localStorage), ein Neuladen verliert nichts.

// ── Kleine Bausteine ───────────────────────────────────────────────────────────────────────

const field =
  "w-full rounded-[14px] border border-black/10 bg-white px-4 py-3 text-[17px] text-ink outline-none focus:border-accent";
// Nur transform animieren, nie die Deckkraft: Blenden Trefferkarten beim Vorbereiten auf halbe
// Deckkraft und verschwinden dann, liess Safari ihre Schattenkanten als senkrechte Striche
// stehen (iPhone, 11.12.2026, neben „Hallstatt" und „Anderer Ort").
const primaryBtn =
  "block w-full cursor-pointer rounded-full bg-accent px-5 py-3.5 text-center text-[16px] font-semibold text-white transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40";
const quietBtn =
  "cursor-pointer rounded-full bg-black/[0.06] px-4 py-2 text-[14px] font-semibold text-ink transition-transform active:scale-[0.98] disabled:opacity-40";
const chip = (on: boolean) =>
  `cursor-pointer rounded-full px-3.5 py-1.5 text-[14px] font-semibold transition-transform active:scale-[0.98] ${
    on ? "bg-accent text-white" : "bg-black/[0.06] text-ink"
  }`;

function Option({
  emoji,
  label,
  sub,
  suggested,
  selected,
  onClick,
  disabled,
}: {
  emoji?: string;
  label: string;
  sub?: string;
  suggested?: boolean;
  selected?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex min-h-[60px] w-full cursor-pointer items-center gap-3 rounded-[16px] bg-white px-4 py-3 text-left shadow-sm transition-transform active:scale-[0.99] disabled:opacity-50 ${
        selected ? "ring-2 ring-accent" : "ring-1 ring-black/[0.05]"
      }`}
    >
      {emoji && <span className="w-8 shrink-0 text-center text-[24px] leading-none">{emoji}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold text-ink">{label}</span>
        {sub && <span className="line-clamp-2 block text-[13px] text-muted">{sub}</span>}
      </span>
      {suggested && (
        <span className="shrink-0 rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
          Vorschlag
        </span>
      )}
    </button>
  );
}

function Note({ tone = "warn", children }: { tone?: "warn" | "error"; children: React.ReactNode }) {
  return (
    <p
      className={`rounded-[12px] px-3.5 py-2.5 text-[14px] ${
        tone === "error" ? "bg-accent/10 text-accent" : "bg-amber-50 text-amber-800"
      }`}
    >
      {children}
    </p>
  );
}

const SEASON_LABEL: Record<string, string> = { summer: "Sommer", winter: "Winter", both: "Ganzjährig" };
const seasonKey = (s: Season[] | null) =>
  !s?.length ? "" : s.includes("summer") && s.includes("winter") ? "both" : s[0];
const seasonsFromKey = (k: string): Season[] => (k === "both" ? ["summer", "winter"] : [k as Season]);
const SHAPE_LABEL: Record<Shape, string> = { back: "Gleicher Weg zurück", loop: "Runde", oneway: "Endet woanders" };

function poiKey(p: { lat: number; lng: number }) {
  return `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
}

// ── Der Ablauf ─────────────────────────────────────────────────────────────────────────────

export default function SpotCreateFlow({ categories }: { categories: AdminCategory[] }) {
  const [w, setW] = useState<W>(blank);
  const [resume, setResume] = useState<W | null>(null);
  const [stock, setStock] = useState<StockRow[]>([]);

  // Suche (nicht gemerkt)
  const [results, setResults] = useState<PlaceChoice[]>([]);
  const [named, setNamed] = useState<{ id: string; title: string }[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [searched, setSearched] = useState<{ q: string; wide: boolean } | null>(null);
  const [busy, setBusy] = useState<"search" | "draft" | null>(null);
  const [error, setError] = useState("");

  const [placing, setPlacing] = useState<"water" | "hut" | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [textBusy, setTextBusy] = useState(false);
  const [textFailedKey, setTextFailedKey] = useState("");
  const [textError, setTextError] = useState("");
  const [trBusy, setTrBusy] = useState(false);
  const [saving, setSaving] = useState<"translate" | "save" | "publish" | null>(null);
  const [saveError, setSaveError] = useState("");
  const [locating, setLocating] = useState(false);
  const [factsFailed, setFactsFailed] = useState("");
  const [naming, setNaming] = useState(false);
  const nameTried = useRef("");
  const searchSeq = useRef(0);
  const seekTried = useRef("");
  // Jede Wahl sucht neu, auch derselbe Treffer nach Verwerfen oder Wechsel der Art.
  const [seekRun, setSeekRun] = useState(0);
  const snapSeq = useRef(0);
  const trTried = useRef("");

  // ── Laden, Weitermachen, Merken ──
  useEffect(() => {
    let alive = true;
    loadSpotCreateStock()
      .then((r) => {
        if (alive && r.ok) setStock(r.stock);
      })
      .catch(() => {});
    try {
      for (const k of OLD_STORES) localStorage.removeItem(k);
      const raw = localStorage.getItem(STORE);
      const saved = raw ? (JSON.parse(raw) as W) : null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage gibt es erst im Browser
      if (saved && saved.v === 3 && saved.kind && saved.step !== "done") setResume(saved);
    } catch {
      /* kaputter Stand: neu anfangen */
    }
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (w.step === "done" || !w.kind) return;
    try {
      localStorage.setItem(STORE, JSON.stringify(w));
    } catch {
      /* voll oder gesperrt: dann eben ohne Merken */
    }
  }, [w]);

  // Jeder Schritt beginnt oben und ohne offenen Setz-Modus.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- der Setz-Modus gehört zum Schritt
    setPlacing(null);
  }, [w.step]);

  const patch = (p: Partial<W>) => setW((x) => ({ ...x, ...p }));
  const next = (p: Partial<W> = {}) => setW((x) => nextStep({ ...x, ...p }));
  const back = () => setW((x) => prevStep(x));
  const edit = (step: Step) => setW((x) => ({ ...x, step, editing: true }));

  // ── Abgeleitet ──
  const type = typeOf(w);
  const route = isRoute(w);
  const routePoints = useMemo(() => routePointsOf(w.outPoints, w.shape), [w.outPoints, w.shape]);
  const routeKey = JSON.stringify(routePoints);
  const snapNow = w.snap && w.snap.key === routeKey ? w.snap : null;
  const snapping = route && routePoints.length >= 2 && !snapNow;
  const line: LngLat[] = snapNow?.ok ? snapNow.coords : routePoints;
  const hints = useMemo(() => stockHints(stock, type, w.subtype), [stock, type, w.subtype]);
  const kindMeta = SPOT_KINDS.find((k) => k.key === w.kind);
  const shape = shapeOf(w.outPoints, w.shape);

  const start: Pt | null = route
    ? routePoints[0]
      ? { lng: routePoints[0][0], lat: routePoints[0][1] }
      : null
    : w.pin;
  const locKey = route ? (snapNow ? `r:${routeKey}:${snapNow.ok}` : "") : w.pin ? `p:${poiKey(w.pin)}` : "";
  const facts = w.facts && w.facts.key === locKey ? w.facts.f : null;

  const seasons = w.seasons ?? [];
  const difficulty =
    type === "food"
      ? ""
      : (w.over.difficulty ??
        (route
          ? snapNow?.ok && snapNow.profile
            ? suggestDifficulty(snapNow.km ?? snapNow.profile.distanceKm, snapNow.profile.ascent)
            : ""
          : "leicht"));
  const duration =
    type === "food"
      ? ""
      : route
        ? (w.over.duration ?? (snapNow?.ok && snapNow.min ? formatHikingDuration(snapNow.min) : ""))
        : w.stay;
  const area = w.over.area ?? facts?.area ?? "";
  const bestSeason = w.over.bestSeason ?? bestSeasonFor(type, w.subtype, seasons);
  const emoji = w.over.emoji ?? (hints.emoji || kindMeta?.emoji || "");
  const pushTraits = w.over.pushTraits ?? hints.pushTraits;
  const lakeName = w.over.lakeName ?? facts?.lakeName ?? "";
  const categoryIds =
    w.over.categoryIds ??
    carouselIds({ type, subtype: w.subtype, seasons, area, isRoute: route, difficulty }, categories);

  // ── Route an die Wege legen (BRouter). Klappt es nicht, bleibt die gerade Linie. ──
  const snapKey = w.snap?.key ?? "";
  useEffect(() => {
    if (!route || routePoints.length < 2 || snapKey === routeKey) return;
    const my = ++snapSeq.current;
    const pts = routePoints;
    const key = routeKey;
    const t = setTimeout(async () => {
      let snap: Snap;
      try {
        const r = await snapRoute(pts);
        snap =
          r.ok && r.coords
            ? { key, ok: true, coords: r.coords, profile: r.profile ?? null, km: r.distanceKm ?? null, min: r.durationMin ?? null }
            : { key, ok: false, coords: [], profile: null, km: null, min: null };
      } catch {
        snap = { key, ok: false, coords: [], profile: null, km: null, min: null };
      }
      if (my !== snapSeq.current) return;
      setW((x) => (JSON.stringify(routePointsOf(x.outPoints, x.shape)) === key ? { ...x, snap } : x));
    }, 600);
    return () => clearTimeout(t);
    // routePoints hängt am routeKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, routeKey, snapKey]);

  // ── Gegend, See, Hütten und Wasser, Nachbarn am gesetzten Ort ──
  const factsKey = w.facts?.key ?? "";
  useEffect(() => {
    if (!locKey || !start || factsKey === locKey) return;
    const key = locKey;
    const input = { type, lat: start.lat, lng: start.lng, line: route ? line : [] };
    const t = setTimeout(async () => {
      try {
        const r = await placeFacts(input);
        if (r.ok) setW((x) => ({ ...x, facts: { key, f: r.facts } }));
        else setFactsFailed(key);
      } catch {
        // Ohne Vorschläge weiter; die Gegend lässt sich am Prüf-Bildschirm eintragen.
        setFactsFailed(key);
      }
    }, 300);
    return () => clearTimeout(t);
    // start, line und type hängen am locKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locKey, factsKey]);

  // ── Offizieller Name per Web-Recherche (officialName), im Hintergrund ──
  // Der vorläufige Name steht sofort da. Kommt die Recherche zurück und hat der Admin nichts
  // geändert, ersetzt sie ihn; der alte bleibt als Knopf. Hat er selbst getippt, gilt seins.
  const nameKey = w.draft && w.kind ? `${w.kind}|${w.query}|${w.draft.title}|${w.draft.address ?? ""}` : "";
  useEffect(() => {
    if (!nameKey || nameTried.current === nameKey || !w.draft || !w.kind) return;
    nameTried.current = nameKey;
    const d = w.draft;
    const input = {
      kind: w.kind,
      query: w.query.trim(),
      names: [d.title, ...d.titleOptions],
      address: d.address ?? "",
      locality: d.locality,
    };
    const t = setTimeout(() => {
      setNaming(true);
      officialName(input)
        .then((r) => {
          if (!r.ok) return;
          setW((x) => {
            if (!x.draft || x.draft.title !== d.title) return x;
            // Nur solange der Admin den Namen sieht: Später still umbenennen hieße auch einen anderen Slug.
            const untouched = x.step === "name" && x.title.trim() === d.title;
            const title = untouched ? r.title : x.title;
            const titleOptions = [...new Set([d.title, ...r.alternatives, r.title, ...x.draft.titleOptions])]
              .filter((o) => o && o !== title)
              .slice(0, 4);
            return { ...x, title, draft: { ...x.draft, titleOptions } };
          });
        })
        .catch(() => {})
        .finally(() => setNaming(false));
    }, 0);
    return () => clearTimeout(t);
    // w.draft, w.kind und w.query hängen am nameKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameKey]);

  // ── Gewählter Treffer → Lage aus OpenStreetMap (locatePlace), gleich nach der Wahl ──
  // Die Suchdienste liefern dem Browser keine Koordinaten (lib/place-search.ts). Darum sucht
  // OSM nach Name und Adresse: Kartenmitte für Punkt und Route, dazu die genaue Stelle, die
  // „Wo genau?" als Pin setzt. Findet OSM nichts, steht die Karte nah dran und der Admin tippt.
  const seekKey = w.seek ? JSON.stringify(w.seek) : "";
  useEffect(() => {
    const run = `${seekRun}:${seekKey}`;
    if (!seekKey || seekTried.current === run || !w.seek) return;
    seekTried.current = run;
    const key = seekKey;
    const seek = w.seek;
    const t = setTimeout(() => {
      setLocating(true);
      locatePlace(seek)
        .then((r) => {
          if (!r.ok) return;
          setW((x) =>
            !x.seek || JSON.stringify(x.seek) !== key
              ? x
              : { ...x, focus: x.focus ?? r.place.focus, found: r.place.pin },
          );
        })
        .catch(() => {})
        // Ein überholter Lauf blendet den Hinweis nicht aus, solange der neue noch sucht.
        .finally(() => seekTried.current === run && setLocating(false));
    }, 0);
    return () => clearTimeout(t);
    // w.seek hängt am seekKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekKey, seekRun]);

  // „Wo genau?" (Punkt): die gefundene Stelle als Pin, solange der Admin keinen gesetzt hat.
  useEffect(() => {
    if (w.step !== "place" || route || w.pin || !w.found) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Vorschlag übernehmen, sobald der Schritt da ist
    setW((x) => (x.pin || !x.found ? x : { ...x, pin: x.found, focus: x.found }));
  }, [w.step, route, w.pin, w.found]);

  // ── Texte und Übersetzungen im Hintergrund ──
  const catTitles = categories.filter((c) => categoryIds.includes(c.id)).map((c) => c.title);
  const textInput: GenerateTextsInput = {
    type,
    title: w.title.trim(),
    subtype: w.subtype,
    seasons,
    categories: catTitles,
    localName: "",
    notes: w.draft?.aiNotes ?? "",
    difficulty,
    bestSeason,
    duration,
    access: type === "food" ? "" : w.access,
    route:
      route && snapNow?.ok && snapNow.profile
        ? {
            distanceKm: snapNow.km ?? snapNow.profile.distanceKm,
            ascent: snapNow.profile.ascent,
            descent: snapNow.profile.descent,
          }
        : null,
    area,
    priceLevel: w.price ?? "",
    fame: w.fame,
    useWebResearch: true,
  };
  const textKey = JSON.stringify(textInput);
  const steps = sequence(w);
  const reachedPhotos = w.step === "done" || steps.indexOf(w.step) >= steps.indexOf("photos");

  function runTexts(input: GenerateTextsInput, key: string) {
    setTextBusy(true);
    setTextError("");
    generateSpotTexts(input)
      .then((r) => {
        if (r.ok && r.texts) {
          const t = r.texts;
          setW((x) => ({ ...x, texts: { key, t } }));
        } else {
          setTextFailedKey(key);
          setTextError(adminErrorText(r.error));
        }
      })
      .catch(() => {
        setTextFailedKey(key);
        setTextError("Gerade nicht erreichbar.");
      })
      .finally(() => setTextBusy(false));
  }

  // Einmal von selbst, sobald alles Inhaltliche feststeht. Spätere Änderungen schreiben die
  // Texte nicht still neu (das dauert eine Minute und verwirft Gelesenes), dafür gibt es
  // „Neu schreiben" am Prüf-Bildschirm.
  const textReady = reachedPhotos && !!w.title.trim() && !!w.subtype && !!w.seasons && !snapping;
  useEffect(() => {
    if (!textReady || w.texts || textBusy || textFailedKey === textKey) return;
    const input = textInput;
    const key = textKey;
    const t = setTimeout(() => runTexts(input, key), 0);
    return () => clearTimeout(t);
    // textInput hängt am textKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textReady, w.texts, textBusy, textFailedKey, textKey]);

  const spotTexts: SpotTexts | null = w.texts ? { title: w.title.trim(), ...w.texts.t } : null;
  const trKey = spotTexts ? JSON.stringify(spotTexts) : "";
  const trFresh = !!w.tr && w.tr.key === trKey;

  async function translate(texts: SpotTexts, key: string): Promise<W["tr"]> {
    setTrBusy(true);
    try {
      const r = await translateSpotTextsAll(texts);
      if (r.ok && r.translations && r.sourceHash) {
        const tr = { key, translations: r.translations, sourceHash: r.sourceHash, failed: r.failed ?? [] };
        setW((x) => ({ ...x, tr }));
        return tr;
      }
      return null;
    } catch {
      return null;
    } finally {
      setTrBusy(false);
    }
  }

  // Vorab übersetzen, während der Admin noch Fotos lädt. Beim Speichern wird geprüft, ob die
  // Übersetzung noch zum Text passt, sonst dort neu.
  useEffect(() => {
    if (!spotTexts || trFresh || trBusy || saving || trTried.current === trKey) return;
    const texts = spotTexts;
    const key = trKey;
    const t = setTimeout(() => {
      trTried.current = key;
      void translate(texts, key);
    }, 1500);
    return () => clearTimeout(t);
    // spotTexts hängt am trKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trKey, trFresh, trBusy, saving]);

  // ── Suche ──
  function search(wide = false) {
    const q = w.query.trim();
    if (q.length < 2) return;
    setError("");
    setBusy("search");
    const my = ++searchSeq.current;
    findSpotPlaces(q, wide)
      .then((r) => {
        if (my !== searchSeq.current) return;
        if (!r.ok) {
          setError("Suche gerade nicht möglich.");
          return;
        }
        setResults(r.candidates);
        setNamed(r.named);
        setWarnings(r.warnings);
        setSearched({ q, wide });
      })
      .catch(() => {
        if (my === searchSeq.current) setError("Suche gerade nicht erreichbar.");
      })
      .finally(() => {
        if (my === searchSeq.current) setBusy(null);
      });
  }

  function pick(c: PlaceChoice | null) {
    if (!w.kind) return;
    setError("");
    setBusy("draft");
    const my = ++searchSeq.current;
    prepareSpotDraft({ kind: w.kind, candidate: c, query: w.query.trim() })
      .then((r) => {
        if (my !== searchSeq.current) return;
        if (!r.ok) {
          setError("Gerade nicht möglich. Bitte nochmal versuchen.");
          return;
        }
        const d = r.draft;
        setSeekRun((n) => n + 1);
        // Ein anderer Ort: Was am alten Ort hing, beginnt neu. Lage und Kartenmitte sucht danach
        // OSM (seek), der Admin kann den Pin jederzeit versetzen (Bergbahnen liegen oft im Tal).
        // Bleibt auf „name": Der Admin bestätigt den Namen (Google schreibt oft „Hotel Restaurant …").
        setW((x) =>
          ({
            ...x,
            draft: d,
            title: d.title,
            // Eine schon gewählte Unterkategorie bleibt (Review 11.12.2026).
            subtype: x.subtype || d.subtype,
            focus: null,
            seek: c
              ? { name: c.name, address: c.address, locality: c.locality, wide: !c.inSalzburg }
              : null,
            found: null,
            pin: null,
            outPoints: [],
            shape: null,
            snap: null,
            facts: null,
            waterStops: [],
            huts: [],
            hours: null,
            parking: null,
            parkingPt: null,
            texts: null,
            tr: null,
            over: { ...x.over, area: undefined, lakeName: undefined },
          }),
        );
      })
      .catch(() => {
        if (my === searchSeq.current) setError("Gerade nicht erreichbar. Bitte nochmal versuchen.");
      })
      .finally(() => {
        if (my === searchSeq.current) setBusy(null);
      });
  }

  // ── Speichern ──
  function buildInput(status: "draft" | "published", tr: W["tr"], slug: string): SpotInput {
    const t = w.texts?.t;
    return {
      slug,
      type,
      subtype: w.subtype,
      emoji: emoji.trim(),
      seasons,
      pushTraits: pushTraits.filter((x) => (PUSH_TRAITS as readonly string[]).includes(x)),
      isPro: !!w.isPro,
      status,
      sortWeight: 1,
      // Bei einer Route ist der Spot ihr Start: Dorthin führt die Navigation.
      lat: start?.lat ?? null,
      lng: start?.lng ?? null,
      parkingLat: w.parking === "own" ? (w.parkingPt?.lat ?? null) : null,
      parkingLng: w.parking === "own" ? (w.parkingPt?.lng ?? null) : null,
      waterStops: route ? w.waterStops : [],
      huts: route ? w.huts : [],
      routePoints: route ? routePoints : [],
      routeSnapped: route && snapNow?.ok ? snapNow.coords : [],
      elevationProfile: route && snapNow?.ok ? snapNow.profile : null,
      locationMode: route ? "route" : "point",
      difficulty,
      bestSeason,
      access: type === "food" ? "" : w.access,
      duration,
      priceLevel: w.price ?? "",
      area: area.trim(),
      fame: w.fame,
      hasOpeningHours: hoursAsked(w) && !!w.hours,
      openingHoursManual: false,
      openingHours: emptyManualWeek(),
      googlePlaceId: w.draft?.googlePlaceId ?? "",
      phone: "",
      websiteUrl: "",
      lakeName: lakeName.trim(),
      localId: "",
      categoryIds,
      images: w.images,
      videoUrl: w.videoUrl,
      videoPosterUrl: w.posterUrl,
      title: w.title.trim(),
      shortDesc: t?.shortDesc ?? "",
      general: t?.general ?? "",
      insiderTip: t?.insiderTip ?? "",
      sectionA: t?.sectionA ?? "",
      sectionB: t?.sectionB ?? "",
      locationText: t?.locationText ?? "",
      translations: tr ? tr.translations : {},
      translationsSourceHash: tr?.sourceHash,
    };
  }

  async function save() {
    setSaveError("");
    let tr = trFresh ? w.tr : null;
    try {
      if (spotTexts && !tr) {
        setSaving("translate");
        tr = await translate(spotTexts, trKey);
      }
      setSaving("save");
      // Der Slug kommt aus dem Namen; ist er vergeben (zweiter „Gaisberg"), mit der Gegend.
      const tries = [...new Set([w.title, `${w.title} ${area}`, `${w.title} ${area} 2`].map((s) => slugify(s)))];
      let r: Awaited<ReturnType<typeof saveSpot>> = { ok: false, error: "required" };
      let slug = "";
      for (const s of tries) {
        slug = s;
        r = await saveSpot(buildInput("draft", tr, s));
        if (r.error !== "slug_taken") break;
      }
      if (!r.ok || !r.id) {
        setSaveError(adminErrorText(r.error));
        return;
      }
      try {
        localStorage.removeItem(STORE);
      } catch {
        /* egal */
      }
      const id = r.id;
      setW((x) => ({ ...x, step: "done", editing: false, tr: tr ?? x.tr, saved: { id, slug, published: false } }));
    } catch {
      setSaveError("Gerade nicht erreichbar. Bitte nochmal versuchen.");
    } finally {
      setSaving(null);
    }
  }

  async function publish() {
    if (!w.saved) return;
    setSaveError("");
    setSaving("publish");
    try {
      const r = await saveSpot({ ...buildInput("published", w.tr, w.saved.slug), id: w.saved.id });
      if (!r.ok) {
        setSaveError(adminErrorText(r.error));
        return;
      }
      setW((x) => (x.saved ? { ...x, saved: { ...x.saved, published: true } } : x));
    } catch {
      setSaveError("Gerade nicht erreichbar. Bitte nochmal versuchen.");
    } finally {
      setSaving(null);
    }
  }

  function restart() {
    try {
      localStorage.removeItem(STORE);
    } catch {
      /* egal */
    }
    setResume(null);
    setResults([]);
    setNamed([]);
    setWarnings([]);
    setSearched(null);
    setError("");
    setTextFailedKey("");
    setTextError("");
    trTried.current = "";
    setSaveError("");
    setW(blank());
  }

  // ── Darstellung ──
  const idx = Math.max(0, steps.indexOf(w.step));
  const progress = w.step === "done" ? 1 : idx / Math.max(1, steps.length - 1);

  const header = (
    <div className="mb-5 flex items-center gap-3">
      {w.step === "kind" ? (
        <BackButton fallbackHref="/admin" />
      ) : w.step === "done" ? null : (
        <button
          type="button"
          onClick={back}
          disabled={!!saving}
          aria-label="Zurück"
          className="sg-hit flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/85 text-ink shadow-md backdrop-blur-md transition-transform active:scale-95"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.08]" aria-hidden>
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
    </div>
  );

  const heading = (t: string) => (
    <h1 className="mb-5 text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink">{t}</h1>
  );
  const weiter = (disabled = false, label = "Weiter") => (
    <button type="button" className={primaryBtn} disabled={disabled} onClick={() => next()}>
      {label}
    </button>
  );

  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;

  switch (w.step) {
    // ── Was ist es? ──
    case "kind":
      body = (
        <>
          {heading("Was ist es?")}
          {resume && (
            <div className="mb-5 space-y-3 rounded-[16px] bg-white p-4 shadow-sm ring-1 ring-black/[0.05]">
              <p className="text-[15px] text-ink">
                <span className="font-semibold">{resume.title || "Neuer Spot"}</span>
                <span className="text-muted"> · angefangen</span>
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="cursor-pointer rounded-full bg-accent px-4 py-2 text-[14px] font-semibold text-white transition-transform active:scale-[0.98]"
                  onClick={() => {
                    setW(resume);
                    setResume(null);
                  }}
                >
                  Weitermachen
                </button>
                <button type="button" className={quietBtn} onClick={restart}>
                  Verwerfen
                </button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {SPOT_KINDS.map((k) => (
              <button
                key={k.key}
                type="button"
                onClick={() => {
                  setResume(null);
                  // Andere Art: neu anfangen (Unterkategorien, Fragen und Vorschläge hängen daran).
                  next(
                    w.kind === k.key
                      ? {}
                      : // Fotos, Video und Frei/Pro hängen nicht an der Art: behalten.
                        { ...blank(), kind: k.key, images: w.images, videoUrl: w.videoUrl, posterUrl: w.posterUrl, isPro: w.isPro },
                  );
                }}
                className={`flex min-h-[104px] cursor-pointer flex-col items-start justify-between rounded-[16px] bg-white p-4 text-left shadow-sm transition-transform active:scale-[0.98] ${
                  w.kind === k.key ? "ring-2 ring-accent" : "ring-1 ring-black/[0.05]"
                }`}
              >
                <span className="text-[30px] leading-none">{k.emoji}</span>
                <span className="text-[16px] font-semibold text-ink">{k.label}</span>
              </button>
            ))}
          </div>
        </>
      );
      break;

    // ── Name ──
    case "name":
      if (w.draft) {
        body = (
          <>
            {heading("Wie heißt der Spot?")}
            <input
              className={field}
              value={w.title}
              onChange={(e) => patch({ title: e.target.value })}
              enterKeyHint="next"
              onKeyDown={(e) => {
                if (e.key === "Enter" && w.title.trim().length >= 2) next();
              }}
            />
            {naming && (
              <p className="mt-2 px-1 text-[13px] text-muted">
                <Busy>Offiziellen Namen suchen</Busy>
              </p>
            )}
            {w.draft.titleOptions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {w.draft.titleOptions.map((t) => (
                  <button key={t} type="button" className={chip(false)} onClick={() => patch({ title: t })}>
                    {t}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className={`${quietBtn} mt-5`} onClick={() => patch({ draft: null })}>
              Anderer Ort
            </button>
          </>
        );
        footer = weiter(w.title.trim().length < 2);
      } else {
        body = (
          <>
            {heading(w.kind === "hike" ? "Wo liegt die Wanderung?" : "Wie heißt der Spot?")}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                search(false);
              }}
            >
              <input
                className={field}
                value={w.query}
                onChange={(e) => patch({ query: e.target.value })}
                placeholder={w.kind === "hike" ? "Berg, Hütte oder Ort" : "Name"}
                enterKeyHint="search"
              />
              <button
                type="submit"
                className="shrink-0 cursor-pointer rounded-full bg-accent px-5 text-[15px] font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-40"
                disabled={!!busy || w.query.trim().length < 2}
              >
                {busy === "search" ? <Busy>{""}</Busy> : "Suchen"}
              </button>
            </form>

            <div className="mt-4 space-y-2">
              {error && <Note tone="error">{error}</Note>}
              {warnings.map((x) => (
                <Note key={x}>{x}</Note>
              ))}
              {named.map((n) => (
                <Link
                  key={n.id}
                  href={`/admin/spots/${n.id}`}
                  className="flex items-center justify-between rounded-[14px] bg-amber-50 px-4 py-3 text-[15px] text-ink"
                >
                  <span className="font-semibold">{n.title}</span>
                  <span className="text-[13px] font-semibold text-amber-800">Gibt es schon</span>
                </Link>
              ))}
              {searched &&
                results.map((c) => (
                  <div key={c.key} className={c.existing ? "rounded-[18px] bg-amber-50 p-1" : ""}>
                    <Option
                      emoji={c.inSalzburg ? "📍" : "🧭"}
                      label={cleanPlaceName(c.name)}
                      sub={[c.address || c.locality, !c.inSalzburg ? c.region || "Grenzgebiet" : ""].filter(Boolean).join(" · ") || undefined}
                      onClick={() => pick(c)}
                      disabled={!!busy}
                    />
                    {c.existing && (
                      // Nur ein Hinweis: Nachbarn oder ähnliche Namen können täuschen, darum
                      // lässt sich trotzdem anlegen (Review 11.12.2026).
                      <Link
                        href={`/admin/spots/${c.existing.id}`}
                        className="block px-3 py-2 text-[13px] font-semibold text-amber-800"
                      >
                        Gibt es schon: {c.existing.title} ›
                      </Link>
                    )}
                  </div>
                ))}
              {searched && results.length > 0 && (
                // Pflicht-Nennung: Google verlangt sie, wenn Places-Treffer ohne Google-Karte
                // erscheinen; Mapbox ebenso für Suchtreffer ausserhalb der Karte.
                <p className="px-1 pt-1 text-[12px] text-muted">
                  {[
                    results.some((c) => c.sources.includes("google")) ? "Google Maps" : "",
                    results.some((c) => c.sources.includes("mapbox")) ? "© Mapbox" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {busy === "draft" && (
                <p className="py-2 text-[15px] text-muted">
                  <Busy>Wird vorbereitet</Busy>
                </p>
              )}
              {searched && !results.length && !named.length && (
                <p className="py-2 text-[15px] text-muted">
                  {searched.wide ? "Auch weiter weg nichts gefunden." : "Im Land Salzburg und Grenzgebiet nichts gefunden."}
                </p>
              )}
            </div>
            {searched && (
              <div className="mt-4 flex flex-wrap gap-2">
                {!searched.wide && (
                  <button type="button" className={quietBtn} disabled={!!busy} onClick={() => search(true)}>
                    Weiter weg suchen
                  </button>
                )}
                <button
                  type="button"
                  className={quietBtn}
                  disabled={!!busy || w.query.trim().length < 2}
                  onClick={() => pick(null)}
                >
                  Ohne Treffer weiter
                </button>
              </div>
            )}
          </>
        );
      }
      break;

    // ── Punkt oder Route ──
    case "mode": {
      const sug = suggestMode(stock, w.kind ?? "", w.subtype);
      const choose = (mode: "route" | "point") =>
        next(mode === w.mode ? {} : { mode, snap: null, facts: null, texts: null, tr: null, parking: null, parkingPt: null });
      body = (
        <>
          {heading("Punkt oder Route?")}
          <div className="space-y-3">
            <Option
              emoji="📍"
              label="Ein Punkt"
              sub="Ein Ort zum Hinfahren"
              suggested={!w.mode && sug === "point"}
              selected={w.mode === "point"}
              onClick={() => choose("point")}
            />
            <Option
              emoji="🥾"
              label="Eine Route"
              sub="Ein Weg zum Gehen oder Fahren"
              suggested={!w.mode && sug === "route"}
              selected={w.mode === "route"}
              onClick={() => choose("route")}
            />
          </div>
        </>
      );
      break;
    }

    // ── Ort setzen oder Route zeichnen ──
    case "place": {
      const nearby = facts?.nearby ?? [];
      body = (
        <>
          {heading(route ? "Zeichne die Route" : "Wo genau?")}
          <LocationPicker
            mode={route ? "route" : "point"}
            spot={route ? null : w.pin}
            parking={null}
            route={route ? w.outPoints : []}
            line={route ? line : []}
            placing={null}
            waterStops={[]}
            huts={[]}
            focus={w.focus}
            searchMovesPin
            onSet={(which, lat, lng) => {
              // Was der Admin selbst setzt oder wegnimmt, gilt; der OSM-Vorschlag kommt nicht zurück.
              if (which === "spot") patch({ pin: lat != null && lng != null ? { lat, lng } : null, found: null });
            }}
            onRouteChange={(outPoints) => patch({ outPoints })}
            onPoiChange={() => {}}
            onExitPlacing={() => {}}
          />
          {route && (
            <div className="mt-3 space-y-3">
              <p className="min-h-[22px] text-[15px] text-ink">
                {w.outPoints.length < 2 ? null : snapping ? (
                  <Busy>Route wird berechnet</Busy>
                ) : snapNow?.ok ? (
                  <span className="font-semibold">{routeSummary(snapNow)}</span>
                ) : (
                  <span className="text-accent">Kein Weg gefunden, die gerade Linie bleibt.</span>
                )}
              </p>
              {w.outPoints.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={quietBtn} onClick={() => patch({ outPoints: w.outPoints.slice(0, -1) })}>
                    Letzten Punkt weg
                  </button>
                  <button type="button" className={quietBtn} onClick={() => patch({ outPoints: [] })}>
                    Neu zeichnen
                  </button>
                </div>
              )}
            </div>
          )}
          {!route && locating && !w.pin && (
            <p className="mt-3 text-[15px] text-muted">
              <Busy>Genaue Stelle wird gesucht</Busy>
            </p>
          )}
          {nearby.length > 0 && (
            <div className="mt-3 space-y-2">
              {nearby.map((n) => (
                <Note key={n.id}>
                  {n.m} m daneben gibt es schon{" "}
                  <Link href={`/admin/spots/${n.id}`} className="font-semibold underline">
                    {n.title}
                  </Link>
                </Note>
              ))}
            </div>
          )}
        </>
      );
      footer = weiter(!answered("place", w));
      break;
    }

    // ── Rückweg ──
    case "shape":
      body = (
        <>
          {heading("Wie geht es zurück?")}
          <div className="space-y-3">
            <Option
              emoji="↩️"
              label="Gleicher Weg zurück"
              suggested={!w.shape}
              selected={w.shape === "back"}
              onClick={() => next({ shape: "back" })}
            />
            <Option emoji="🔁" label="Als Runde zum Start" selected={w.shape === "loop"} onClick={() => next({ shape: "loop" })} />
            <Option
              emoji="🚡"
              label="Endet woanders"
              sub="Bahn, Bus oder Schiff zurück"
              selected={w.shape === "oneway"}
              onClick={() => next({ shape: "oneway" })}
            />
          </div>
        </>
      );
      break;

    // ── Hütten und Wasser ──
    case "pois": {
      const sug: RoutePoi[] = facts?.pois ?? [];
      const listOf = (k: "hut" | "water") => (k === "hut" ? w.huts : w.waterStops);
      const has = (p: RoutePoi) => listOf(p.kind).some((q) => poiKey(q) === poiKey(p));
      const toggle = (p: RoutePoi) => {
        const cur = listOf(p.kind);
        const list: MapPoi[] = has(p)
          ? cur.filter((q) => poiKey(q) !== poiKey(p))
          : [...cur, { lat: p.lat, lng: p.lng, ...(p.name ? { name: p.name } : {}), subtype: p.subtype }];
        patch(p.kind === "hut" ? { huts: list } : { waterStops: list });
      };
      const sugKeys = new Set(sug.map(poiKey));
      const manual = [
        ...w.huts.filter((p) => !sugKeys.has(poiKey(p))).map((p) => ({ kind: "hut" as const, p })),
        ...w.waterStops.filter((p) => !sugKeys.has(poiKey(p))).map((p) => ({ kind: "water" as const, p })),
      ];
      const kmTotal = snapNow?.km ?? null;
      body = (
        <>
          {heading("Was liegt am Weg?")}
          {!facts && (
            <p className="mb-3 text-[15px] text-muted">
              <Busy>Suche Hütten und Wasser</Busy>
            </p>
          )}
          {sug.length > 0 && (
            <div className="mb-4 space-y-2">
              {sug.map((p) => (
                <Option
                  key={`${p.kind}:${poiKey(p)}`}
                  emoji={poiEmoji(p.kind, p.subtype)}
                  label={p.name || poiDeLabel(p.kind, p.subtype)}
                  sub={kmTotal != null ? `nach ${(p.at * kmTotal).toFixed(1).replace(".", ",")} km` : undefined}
                  selected={has(p)}
                  onClick={() => toggle(p)}
                />
              ))}
            </div>
          )}
          {manual.length > 0 && (
            <div className="mb-4 space-y-2">
              {manual.map(({ kind, p }) => (
                <div
                  key={`${kind}:${poiKey(p)}`}
                  className="flex min-h-[60px] items-center gap-3 rounded-[16px] bg-white px-4 py-3 shadow-sm ring-2 ring-accent"
                >
                  <span className="w-8 shrink-0 text-center text-[24px] leading-none">{POI_STYLE[kind].emoji}</span>
                  <span className="flex-1 text-[16px] font-semibold text-ink">{p.name || POI_STYLE[kind].label}</span>
                  <button
                    type="button"
                    aria-label="Entfernen"
                    className={quietBtn}
                    onClick={() =>
                      patch(
                        kind === "hut"
                          ? { huts: w.huts.filter((q) => q !== p) }
                          : { waterStops: w.waterStops.filter((q) => q !== p) },
                      )
                    }
                  >
                    Entfernen
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="mb-3 flex flex-wrap gap-2">
            {(["hut", "water"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={placing === k}
                className={chip(placing === k)}
                onClick={() => setPlacing((cur) => (cur === k ? null : k))}
              >
                {POI_STYLE[k].emoji} {k === "hut" ? "Hütte setzen" : "Wasser setzen"}
              </button>
            ))}
          </div>
          <LocationPicker
            mode="route"
            spot={null}
            parking={null}
            route={[]}
            line={line}
            placing={placing}
            waterStops={w.waterStops}
            huts={w.huts}
            focus={start}
            onSet={() => {}}
            onRouteChange={() => {}}
            onPoiChange={(kind, pois) => patch(kind === "hut" ? { huts: pois } : { waterStops: pois })}
            onExitPlacing={() => setPlacing(null)}
          />
          {sug.length > 0 && <p className="mt-2 text-[12px] text-muted">Vorschläge: © OpenStreetMap-Mitwirkende</p>}
        </>
      );
      footer = weiter(false, w.huts.length + w.waterStops.length ? "Weiter" : "Nichts davon");
      break;
    }

    // ── Unterkategorie ──
    case "subtype": {
      const list = w.kind ? subtypesForKind(w.kind) : [];
      body = (
        <>
          {heading("Was genau?")}
          <div className="grid grid-cols-2 gap-2.5">
            {list.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={w.subtype === s}
                onClick={() =>
                  next(
                    s === w.subtype
                      ? {}
                      : {
                          subtype: s,
                          // Neue Unterkategorie, neue Vorschläge: was nur vorgeschlagen war, neu rechnen.
                          over: { ...w.over, emoji: undefined, pushTraits: undefined, categoryIds: undefined, bestSeason: undefined },
                        },
                  )
                }
                className={`flex min-h-[56px] cursor-pointer items-center justify-between gap-2 rounded-[14px] bg-white px-3.5 py-2.5 text-left text-[15px] font-semibold text-ink shadow-sm transition-transform active:scale-[0.98] ${
                  w.subtype === s ? "ring-2 ring-accent" : "ring-1 ring-black/[0.05]"
                }`}
              >
                <span className="min-w-0 hyphens-auto break-words">{s}</span>
                {w.draft?.subtype === s && w.subtype !== s && (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Vorschlag" />
                )}
              </button>
            ))}
          </div>
        </>
      );
      break;
    }

    // ── Saison ──
    case "season": {
      const sug = seasonKey(suggestSeasons(stock, type, w.subtype));
      const cur = seasonKey(w.seasons);
      body = (
        <>
          {heading("Wann lohnt es sich?")}
          <div className="space-y-3">
            {(["summer", "winter", "both"] as const).map((k) => (
              <Option
                key={k}
                emoji={k === "summer" ? "☀️" : k === "winter" ? "❄️" : "🗓️"}
                label={SEASON_LABEL[k]}
                suggested={!cur && sug === k}
                selected={cur === k}
                onClick={() =>
                  next(
                    cur === k
                      ? {}
                      : { seasons: seasonsFromKey(k), over: { ...w.over, categoryIds: undefined, bestSeason: undefined } },
                  )
                }
              />
            ))}
          </div>
        </>
      );
      break;
    }

    // ── Verweildauer (Punkt) ──
    case "time": {
      const opts = [...POINT_DURATIONS];
      if (hints.duration && !opts.some((o) => o.value === hints.duration))
        opts.push({ value: hints.duration, label: hints.duration });
      body = (
        <>
          {heading("Wie lange bleibt man?")}
          <div className="space-y-2.5">
            {opts.map((o) => (
              <Option
                key={o.value}
                label={o.label}
                suggested={!w.stay && hints.duration === o.value}
                selected={w.stay === o.value}
                onClick={() => next({ stay: o.value })}
              />
            ))}
          </div>
        </>
      );
      break;
    }

    // ── Bekanntheit ──
    case "fame":
      body = (
        <>
          {heading("Wie bekannt ist es?")}
          <div className="space-y-2.5">
            {FAME_LEVELS.map((f) => (
              <Option key={f} label={f} selected={w.fame === f} onClick={() => next({ fame: f })} />
            ))}
          </div>
        </>
      );
      break;

    // ── Anreise ──
    case "access":
      body = (
        <>
          {heading("Wie kommt man hin?")}
          <div className="space-y-2.5">
            {ACCESS_OPTIONS.map(([v, l]) => (
              <Option
                key={v}
                label={l}
                suggested={!w.access && hints.access === v}
                selected={w.access === v}
                onClick={() => next({ access: v })}
              />
            ))}
          </div>
        </>
      );
      break;

    // ── Preis ──
    case "price": {
      const opts: [string, string][] =
        type === "food" ? PRICE_LEVELS : [["kostenlos", "Kostenlos"], ...PRICE_LEVELS, ["", "Keine Angabe"]];
      body = (
        <>
          {heading(type === "food" ? "Wie teuer?" : "Was kostet es?")}
          <div className="space-y-2.5">
            {opts.map(([v, l]) => (
              <Option
                key={v || "none"}
                label={l}
                suggested={w.price === null && !!hints.priceLevel && hints.priceLevel === v}
                selected={w.price === v}
                onClick={() => next({ price: v })}
              />
            ))}
          </div>
        </>
      );
      break;
    }

    // ── Öffnungszeiten ──
    case "hours":
      body = (
        <>
          {heading("Öffnungszeiten zeigen?")}
          <div className="space-y-3">
            <Option
              emoji="🕒"
              label="Ja, von Google"
              sub="Täglich aktuell"
              suggested={w.hours === null}
              selected={w.hours === true}
              onClick={() => next({ hours: true })}
            />
            <Option emoji="➖" label="Nein" selected={w.hours === false} onClick={() => next({ hours: false })} />
          </div>
        </>
      );
      break;

    // ── Parkplatz ──
    case "parking":
      body = (
        <>
          {heading("Wo parkt man?")}
          <div className="space-y-3">
            <Option
              emoji="📍"
              label={route ? "Direkt am Start" : "Beim Spot"}
              selected={w.parking === "spot"}
              onClick={() => next({ parking: "spot" })}
            />
            <Option emoji="🅿️" label="Woanders" selected={w.parking === "own"} onClick={() => next({ parking: "own" })} />
          </div>
        </>
      );
      break;

    case "parkmap":
      body = (
        <>
          {heading("Wo ist der Parkplatz?")}
          <LocationPicker
            mode="point"
            spot={route ? null : w.pin}
            parking={w.parkingPt}
            route={[]}
            line={route ? line : []}
            placing="parking"
            waterStops={[]}
            huts={[]}
            focus={start}
            onSet={(which, lat, lng) => {
              if (which === "parking") patch({ parkingPt: lat != null && lng != null ? { lat, lng } : null });
            }}
            onRouteChange={() => {}}
            onPoiChange={() => {}}
            onExitPlacing={() => {}}
          />
        </>
      );
      footer = weiter(!w.parkingPt);
      break;

    case "photos":
      body = heading("Fotos");
      footer = weiter(!w.images.length && !photoBusy);
      break;

    case "video":
      body = heading("Video");
      footer = weiter(false, w.videoUrl || videoBusy ? "Weiter" : "Ohne Video weiter");
      break;

    case "pro":
      body = (
        <>
          {heading("Frei oder Pro?")}
          <div className="space-y-3">
            <Option emoji="🌍" label="Frei" selected={w.isPro === false} onClick={() => next({ isPro: false })} />
            <Option emoji="🔒" label="Pro" selected={w.isPro === true} onClick={() => next({ isPro: true })} />
          </div>
        </>
      );
      break;

    // ── Prüfen ──
    case "check": {
      const open = firstOpen(w);
      const uploads = photoBusy || videoBusy;
      // Erst speichern, wenn Route, Gegend und Karussells zum gesetzten Ort passen: sonst
      // landen leere Werte in der Datenbank (Review 11.12.2026).
      const placeBusy = snapping || (!!locKey && !facts && factsFailed !== locKey);
      const working =
        saving === "translate" || (trBusy && !saving)
          ? "Wird übersetzt"
          : saving === "save"
            ? "Wird gespeichert"
            : placeBusy
              ? "Ort wird ausgewertet"
              : uploads
              ? "Upload läuft"
              : textBusy
                ? "Texte werden geschrieben"
                : "";
      const rows: { step: Step; label: string; value: string }[] = [
        { step: "name", label: "Name", value: w.title.trim() },
        {
          step: "place",
          label: route ? "Route" : "Ort",
          value: route
            ? snapNow?.ok
              ? routeSummary(snapNow)
              : w.outPoints.length >= 2
                ? "Gerade Linie"
                : ""
            : w.pin
              ? facts?.area || "Gesetzt"
              : "",
        },
        ...(route ? [{ step: "shape" as Step, label: "Rückweg", value: shape ? SHAPE_LABEL[shape] : "" }] : []),
        ...(route ? [{ step: "pois" as Step, label: "Am Weg", value: poiSummary(w.huts.length, w.waterStops.length) }] : []),
        { step: "subtype", label: "Unterkategorie", value: w.subtype },
        { step: "season", label: "Saison", value: SEASON_LABEL[seasonKey(w.seasons)] ?? "" },
        ...(type === "activity" && !route ? [{ step: "time" as Step, label: "Dauer", value: w.stay }] : []),
        { step: "fame", label: "Bekanntheit", value: w.fame },
        ...(type === "activity"
          ? [{ step: "access" as Step, label: "Anreise", value: ACCESS_OPTIONS.find(([v]) => v === w.access)?.[1] ?? "" }]
          : []),
        {
          step: "price",
          label: "Preis",
          value:
            w.price === null
              ? ""
              : w.price === "kostenlos"
                ? "Kostenlos"
                : (PRICE_LEVELS.find(([v]) => v === w.price)?.[1] ?? (w.price || "Keine Angabe")),
        },
        ...(hoursAsked(w)
          ? [{ step: "hours" as Step, label: "Öffnungszeiten", value: w.hours === null ? "" : w.hours ? "Von Google" : "Keine" }]
          : []),
        {
          step: "parking",
          label: "Parkplatz",
          value:
            w.parking === null ? "" : w.parking === "spot" ? (route ? "Am Start" : "Beim Spot") : w.parkingPt ? "Eigener" : "",
        },
        { step: "photos", label: "Fotos", value: w.images.length ? String(w.images.length) : "" },
        { step: "video", label: "Video", value: w.videoUrl ? "Ja" : "Keins" },
        { step: "pro", label: "Pro", value: w.isPro === null ? "" : w.isPro ? "Pro" : "Frei" },
      ];
      const stale = !!w.texts && w.texts.key !== textKey;
      body = (
        <>
          {heading("Prüfen")}
          <section inert={!!saving} className="overflow-hidden rounded-[16px] bg-white shadow-sm ring-1 ring-black/[0.05]">
            {rows.map((r) => (
              <button
                key={r.step}
                type="button"
                onClick={() => edit(r.step)}
                className="flex w-full cursor-pointer items-center gap-3 border-b border-black/[0.05] px-4 py-3 text-left last:border-0 active:bg-black/[0.03]"
              >
                <span className="w-28 shrink-0 text-[14px] text-muted">{r.label}</span>
                <span className={`min-w-0 flex-1 break-words text-[15px] font-semibold ${r.value ? "text-ink" : "text-accent"}`}>
                  {r.value || "Fehlt"}
                </span>
                <span className="text-muted" aria-hidden>
                  ›
                </span>
              </button>
            ))}
          </section>

          <h2 className="mb-2 mt-6 px-1 text-[13px] font-semibold text-muted">Automatisch</h2>
          <section inert={!!saving} className="overflow-hidden rounded-[16px] bg-white shadow-sm ring-1 ring-black/[0.05]">
            <AutoRow label="Gegend" value={area || (locKey && !facts ? "…" : "")}>
              <input
                className={field}
                list="sg-create-areas"
                value={area}
                onChange={(e) => patch({ over: { ...w.over, area: e.target.value } })}
              />
              <datalist id="sg-create-areas">
                {Object.values(AREA_GROUPS)
                  .flat()
                  .map((a) => (
                    <option key={a} value={a} />
                  ))}
              </datalist>
            </AutoRow>
            <AutoRow label="Karussells" value={catTitles.join(", ")}>
              <div className="flex flex-wrap gap-2">
                {categories
                  .filter((c) => seasons.includes(c.season as Season))
                  .map((c) => {
                    const on = categoryIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        className={chip(on)}
                        onClick={() =>
                          patch({
                            over: {
                              ...w.over,
                              categoryIds: on ? categoryIds.filter((x) => x !== c.id) : [...categoryIds, c.id],
                            },
                          })
                        }
                      >
                        {c.title}
                        {seasons.length > 1 ? (c.season === "winter" ? " ❄️" : " ☀️") : ""}
                      </button>
                    );
                  })}
              </div>
            </AutoRow>
            <AutoRow label="Emoji" value={emoji}>
              <input className={field} value={emoji} onChange={(e) => patch({ over: { ...w.over, emoji: e.target.value } })} />
            </AutoRow>
            {type === "activity" && (
              <AutoRow label="Schwierigkeit" value={difficulty}>
                <div className="flex flex-wrap gap-2">
                  {DIFFICULTIES.map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={difficulty === d}
                      className={chip(difficulty === d)}
                      onClick={() => patch({ over: { ...w.over, difficulty: d } })}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </AutoRow>
            )}
            {route && (
              <AutoRow label="Dauer" value={duration}>
                <input
                  className={field}
                  value={duration}
                  onChange={(e) => patch({ over: { ...w.over, duration: e.target.value } })}
                />
              </AutoRow>
            )}
            {type === "activity" && (
              <AutoRow label="Beste Zeit" value={bestSeason}>
                <div className="flex flex-wrap gap-2">
                  {BEST_SEASONS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={bestSeason === b}
                      className={chip(bestSeason === b)}
                      onClick={() => patch({ over: { ...w.over, bestSeason: b } })}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </AutoRow>
            )}
            <AutoRow
              label="Mitteilungen"
              value={pushTraits.map((t) => PUSH_TRAIT_LABELS[t as (typeof PUSH_TRAITS)[number]] ?? t).join(", ")}
            >
              <div className="flex flex-wrap gap-2">
                {PUSH_TRAITS.map((t) => {
                  const on = pushTraits.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={on}
                      className={chip(on)}
                      onClick={() =>
                        patch({ over: { ...w.over, pushTraits: on ? pushTraits.filter((x) => x !== t) : [...pushTraits, t] } })
                      }
                    >
                      {PUSH_TRAIT_LABELS[t]}
                    </button>
                  );
                })}
              </div>
            </AutoRow>
            {(lakeName || w.over.lakeName !== undefined) && (
              <AutoRow label="See" value={lakeName}>
                <input
                  className={field}
                  value={lakeName}
                  onChange={(e) => patch({ over: { ...w.over, lakeName: e.target.value } })}
                />
              </AutoRow>
            )}
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="w-28 shrink-0 text-[14px] text-muted">Texte</span>
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">
                {textBusy ? (
                  <Busy>Werden geschrieben</Busy>
                ) : w.texts ? (
                  trBusy ? (
                    <Busy>Werden übersetzt</Busy>
                  ) : stale ? (
                    "Passen nicht mehr ganz"
                  ) : (
                    "Fertig"
                  )
                ) : textError ? (
                  <span className="text-accent">{textError}</span>
                ) : (
                  "Folgen"
                )}
              </span>
              {!textBusy && !saving && (stale || (!w.texts && !!textError)) && (
                <button type="button" className={quietBtn} onClick={() => runTexts(textInput, textKey)}>
                  Neu schreiben
                </button>
              )}
            </div>
          </section>
          {saveError && (
            <div className="mt-4">
              <Note tone="error">{saveError}</Note>
            </div>
          )}
        </>
      );
      footer = (
        <button
          type="button"
          className={primaryBtn}
          disabled={!!open || uploads || placeBusy || textBusy || trBusy || !!saving}
          onClick={save}
        >
          {working ? <Busy>{working}</Busy> : open ? "Noch nicht vollständig" : "Als Entwurf speichern"}
        </button>
      );
      break;
    }

    // ── Fertig ──
    case "done": {
      const t = w.texts?.t;
      const failed = w.tr?.failed ?? [];
      const canPublish = !!t && !!w.tr && !failed.length && w.tr.key === trKey;
      body = (
        <>
          {heading(w.saved?.published ? "Veröffentlicht" : "Als Entwurf gespeichert")}
          <section className="space-y-3 rounded-[16px] bg-white p-5 shadow-sm ring-1 ring-black/[0.05]">
            <p className="text-[20px] font-bold text-ink">
              {emoji} {w.title}
            </p>
            {t ? (
              <>
                {t.shortDesc && <p className="text-[15px] font-semibold text-ink">{t.shortDesc}</p>}
                {t.general && <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink/80">{t.general}</p>}
              </>
            ) : (
              <Note>Ohne Texte gespeichert.</Note>
            )}
            {t && !w.tr && <Note>Noch nicht übersetzt.</Note>}
            {t && failed.length > 0 && <Note>Übersetzung fehlt: {failed.join(", ")}</Note>}
          </section>
          {saveError && (
            <div className="mt-4">
              <Note tone="error">{saveError}</Note>
            </div>
          )}
          <div className="mt-6 space-y-3">
            {w.saved?.published ? (
              <Link href={`/spot/${w.saved.slug}`} className={primaryBtn}>
                Spot ansehen
              </Link>
            ) : (
              canPublish && (
                <button type="button" className={primaryBtn} disabled={!!saving} onClick={publish}>
                  {saving === "publish" ? <Busy>Wird veröffentlicht</Busy> : "Veröffentlichen"}
                </button>
              )
            )}
            {w.saved && (
              <Link
                href={`/admin/spots/${w.saved.id}`}
                className="block w-full rounded-full bg-black/[0.06] px-5 py-3.5 text-center text-[16px] font-semibold text-ink transition-transform active:scale-[0.98]"
              >
                Im Formular öffnen
              </Link>
            )}
            <button
              type="button"
              className="block w-full cursor-pointer rounded-full px-5 py-3 text-center text-[16px] font-semibold text-accent transition-transform active:scale-[0.98]"
              onClick={restart}
            >
              Nächster Spot
            </button>
          </div>
        </>
      );
      break;
    }
  }

  return (
    <div className="mx-auto max-w-[560px]">
      {header}
      {body}
      {/* Fotos und Video bleiben eingehängt, auch auf anderen Schritten: Ein Upload liefe
          sonst ins Leere, wenn der Admin schon weitertippt. */}
      {w.step !== "done" && (
        <>
          <div hidden={w.step !== "photos"}>
            <PhotoUploader images={w.images} onChange={(images) => patch({ images })} onBusyChange={setPhotoBusy} />
          </div>
          <div hidden={w.step !== "video"}>
            <VideoUploader
              videoUrl={w.videoUrl}
              posterUrl={w.posterUrl}
              onChange={(videoUrl, posterUrl) => patch({ videoUrl, posterUrl })}
              onBusyChange={setVideoBusy}
            />
          </div>
        </>
      )}
      {footer && (
        <div className="sticky bottom-[var(--sg-nav-h)] z-10 -mx-4 mt-6 bg-gradient-to-t from-cream via-cream/95 to-cream/0 px-4 pb-3 pt-5 md:bottom-0">
          {footer}
        </div>
      )}
    </div>
  );
}

// ── Hilfsteile ─────────────────────────────────────────────────────────────────────────────

function routeSummary(s: Snap): string {
  const parts: string[] = [];
  const km = s.km ?? s.profile?.distanceKm ?? null;
  if (km != null) parts.push(`${km.toFixed(1).replace(".", ",")} km`);
  if (s.profile) parts.push(`↑ ${s.profile.ascent} Hm`);
  if (s.min) parts.push(formatHikingDuration(s.min));
  return parts.join(" · ");
}

function poiSummary(huts: number, water: number): string {
  const p: string[] = [];
  if (huts) p.push(huts === 1 ? "1 Hütte" : `${huts} Hütten`);
  if (water) p.push(water === 1 ? "1 Wasserstelle" : `${water} Wasserstellen`);
  return p.join(", ") || "Nichts";
}

function AutoRow({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <details className="group border-b border-black/[0.05] last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 active:bg-black/[0.03] [&::-webkit-details-marker]:hidden">
        <span className="w-28 shrink-0 text-[14px] text-muted">{label}</span>
        <span className="min-w-0 flex-1 break-words text-[15px] font-semibold text-ink">{value || "Keine"}</span>
        <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>
          ›
        </span>
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
