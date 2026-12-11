"use server";

import { requireAdmin } from "./admin-guard";
import { logOps } from "./ops";
import { cachedJson } from "./api-cache";
import { fetchWithRetry, safeJsonParse } from "./ai-fetch";
import { stripEmDash } from "./em-dash";
import { getOpeningWeek } from "./opening-hours-server";
import { createHash } from "node:crypto";
import { searchGoogle, searchMapbox } from "./place-search";
import { locateOsm, osmLocality, type LocateResult } from "./osm-nominatim";
import { cityDistrict, lakeFor, routePois } from "./osm-pois";
import type { RoutePoi } from "./osm-geo";
import { findLake } from "./lakes";
import {
  distanceM,
  existingByName,
  inSalzburg,
  isSpotKind,
  weekHasRealHours,
  kindType,
  cleanPlaceName,
  mergeHits,
  nameSimilarity,
  nameTokens,
  subtypesForKind,
  toPlaceChoice,
  type ExistingSpot,
  type PlaceChoice,
  type SpotKind,
} from "./spot-create";
import { suggestArea, type StockRow } from "./spot-create-rules";

// Server-Aktionen für „Neuer Spot" (Admin). Nur lesen und vorschlagen: Gespeichert wird wie
// immer über saveSpot, nachdem der Admin alles gesehen hat.

type Db = Extract<Awaited<ReturnType<typeof requireAdmin>>, { ok: true }>["supabase"];

async function loadExisting(supabase: Db): Promise<ExistingSpot[]> {
  const [{ data: spots }, { data: titles }] = await Promise.all([
    supabase.from("spots").select("id, slug, lat, lng, google_place_id"),
    supabase.from("spot_translations").select("spot_id, title").eq("lang", "de"),
  ]);
  const t = new Map((titles ?? []).map((x) => [x.spot_id as string, (x.title as string) ?? ""]));
  return (spots ?? []).map((s) => ({
    id: s.id as string,
    slug: s.slug as string,
    title: t.get(s.id as string) || (s.slug as string),
    lat: (s.lat as number | null) ?? null,
    lng: (s.lng as number | null) ?? null,
    googlePlaceId: (s.google_place_id as string | null) ?? null,
  }));
}

export type FindResult =
  | {
      ok: true;
      candidates: PlaceChoice[];
      /** Spots, die schon so heißen, auch wenn kein Dienst sie findet. */
      named: { id: string; slug: string; title: string }[];
      /** Ein Dienst fiel aus; die Liste kommt dann nur vom anderen. */
      warnings: string[];
    }
  | { ok: false; error: string };

/** Ein Suchfeld für alles: Google, Mapbox und unsere eigenen Spots zugleich. */
export async function findSpotPlaces(query: string, wide = false): Promise<FindResult> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  const q = typeof query === "string" ? query.trim().slice(0, 80) : "";
  if (q.length < 2) return { ok: true, candidates: [], named: [], warnings: [] };

  const [g, m, existing] = await Promise.all([
    searchGoogle(q, !!wide),
    searchMapbox(q, !!wide),
    loadExisting(gate.supabase),
  ]);
  // Koordinaten der Dienste bleiben hier (lib/place-search.ts): An den Browser geht nur Text.
  const candidates = mergeHits(g.hits, m.hits, existing, { wide: !!wide }).map(toPlaceChoice);
  const shown = new Set(candidates.map((c) => c.existing?.id).filter(Boolean));
  const named = existingByName(q, existing)
    .filter((s) => !shown.has(s.id))
    .map((s) => ({ id: s.id, slug: s.slug, title: s.title }));
  const warnings: string[] = [];
  if (g.error === "google_quota") warnings.push("Google: Tageslimit erreicht, nur Mapbox-Treffer.");
  else if (g.error) warnings.push("Google gerade nicht erreichbar, nur Mapbox-Treffer.");
  if (m.error) warnings.push("Mapbox gerade nicht erreichbar.");
  return { ok: true, candidates, named, warnings };
}

// ── Vorschlag für Schritt 2 ────────────────────────────────────────────────────────────────

export type DraftInput = {
  kind: SpotKind;
  /** Gewählter Treffer, oder null bei „selbst auf der Karte setzen" / „Wanderung zeichnen". */
  candidate: Pick<PlaceChoice, "name" | "names" | "address" | "locality" | "inSalzburg" | "googlePlaceId" | "kind"> | null;
  /** Bei „ohne Treffer": was der Admin gesucht hat (als Name). */
  query: string;
};

export type Draft = {
  type: "activity" | "food";
  title: string;
  /** Andere Schreibweisen zum Antippen (Google, Mapbox, KI), ohne die gewählte. */
  titleOptions: string[];
  /** Vorschlag der KI, "" ohne Treffer oder ohne Antwort. */
  subtype: string;
  /** Google hat echte Zeiten für diesen Ort (ob sie passen, entscheidet die Unterkategorie). */
  googleHours: boolean;
  googlePlaceId: string;
  /** Gemeinde laut Suchtreffer, nur als Hinweis für Namens-Recherche und Ortssuche (nie gespeichert). */
  locality: string;
  /** Adresse des gewählten Treffers, für die Namens-Recherche (officialName). */
  address: string;
  /** Für die KI-Texte: woran der Ort eindeutig erkennbar ist (Adresse), nie ein Name allein. */
  aiNotes: string;
};

function cleanStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "";
}

/**
 * KI: Name aufräumen und Unterkategorie innerhalb der gewählten Art vorschlagen. Antwortet
 * sie nicht oder mit etwas ausserhalb der Liste, gilt der Rückfall (cleanPlaceName, keine
 * Unterkategorie). Die KI sieht nur Namen, Adresse und Art des Ortes, keine Nutzerdaten.
 */
async function aiSuggest(kind: SpotKind, names: string[], address: string, placeKind: string | null) {
  const key = process.env.ANTHROPIC_API_KEY;
  const allowed = subtypesForKind(kind);
  if (!key || !names.length) return null;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 300,
        system:
          "Du legst Orte für SalzGuide an, einen Reiseführer fürs Salzburger Land. Gib den Namen so an, wie man ihn auf einem Schild liest: ohne Rechtsform (GmbH), ohne Zusätze nach | oder -, normale Groß- und Kleinschreibung, keine Gedankenstriche. Erfinde nichts dazu. Wähle die Unterkategorie nur aus der Liste. Antworte ausschließlich mit einem Aufruf des Werkzeugs spot_basics.",
        messages: [
          {
            role: "user",
            content: `Schreibweisen der Kartendienste: ${names.map((n) => `"${n}"`).join(", ")}\nAdresse: ${address || "(keine)"}\nArt laut Kartendienst: ${placeKind || "(keine)"}\nErlaubte Unterkategorien: ${allowed.join(", ")}`,
          },
        ],
        tools: [
          {
            name: "spot_basics",
            description: "Name und Unterkategorie des Ortes.",
            input_schema: {
              type: "object",
              properties: {
                title: { type: "string", description: "Name wie auf dem Schild" },
                subtype: { type: "string", enum: allowed },
              },
              required: ["title", "subtype"],
            },
          },
        ],
        // Sonnet 5.5 nimmt kein erzwungenes Werkzeug („tool"/„any" = Fehler 400). Darum „auto"
        // plus Anweisung; antwortet es doch mit Text, greift die Heuristik.
        tool_choice: { type: "auto" },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      await logOps("spot_create_ai_failed", { detail: { status: res.status } });
      return null;
    }
    const j = (await res.json()) as { content?: { type: string; input?: { title?: unknown; subtype?: unknown } }[] };
    const input = j.content?.find((c) => c.type === "tool_use")?.input;
    if (!input) {
      // Bei tool_choice „auto" kann das Modell mit Text antworten: dann Heuristik, aber melden.
      await logOps("spot_create_ai_failed", { detail: { status: res.status, reason: "no_tool_use" } });
      return null;
    }
    const title = cleanStr(input?.title, 80).replace(/[—–]/g, "-");
    const subtype = typeof input?.subtype === "string" && allowed.includes(input.subtype) ? input.subtype : "";
    // Ein Name ohne Bezug zu den Schreibweisen der Dienste ist erfunden: verwerfen.
    const plausible =
      title.length >= 2 && !title.includes("|") && names.some((n) => nameSimilarity(title, n) >= 0.5);
    return { title: plausible ? title : "", subtype };
  } catch (error) {
    // Zeitüberschreitung (15 s) oder Netz: weiter mit der Heuristik, aber melden.
    await logOps("spot_create_ai_failed", { error, detail: { reason: "fetch" } });
    return null;
  }
}

/** Der Bestand für die Vorschläge im Ablauf: eine kurze Zeile je Spot, ohne Texte und Orte. */
export async function loadSpotCreateStock(): Promise<{ ok: true; stock: StockRow[] } | { ok: false; error: string }> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  const { data, error } = await gate.supabase
    .from("spots")
    .select("type, subtype, emoji, seasons, price_level, access, push_traits, duration, route_geojson");
  if (error) return { ok: false, error: "db" };
  return {
    ok: true,
    stock: (data ?? []).map((s) => ({
      type: s.type === "food" ? "food" : "activity",
      subtype: (s.subtype as string | null) ?? "",
      emoji: (s.emoji as string | null) ?? "",
      seasons: (s.seasons as string[] | null) ?? [],
      priceLevel: (s.price_level as string | null) ?? "",
      access: (s.access as string | null) ?? "",
      pushTraits: (s.push_traits as string[] | null) ?? [],
      duration: (s.duration as string | null) ?? "",
      isRoute: s.route_geojson != null,
    })),
  };
}

export async function prepareSpotDraft(
  input: DraftInput,
): Promise<{ ok: true; draft: Draft } | { ok: false; error: string }> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  if (!input || !isSpotKind(input.kind)) return { ok: false, error: "bad_input" };
  const kind = input.kind;
  const type = kindType(kind);

  const c = input.candidate;
  const rawNames = c && Array.isArray(c.names) ? c.names : c ? [c.name] : [];
  const names = [...new Set(rawNames.map((n) => cleanStr(n, 120)).filter(Boolean))].slice(0, 4);
  const address = c ? cleanStr(c.address, 200) : "";
  const placeKind = c ? cleanStr(c.kind, 60) || null : null;
  const pid = c && typeof c.googlePlaceId === "string" && /^[A-Za-z0-9_-]{10,300}$/.test(c.googlePlaceId) ? c.googlePlaceId : "";

  const [ai, week] = await Promise.all([
    c ? aiSuggest(kind, names, address, placeKind) : Promise.resolve(null),
    // Nur für den gewählten Ort (Place Details, 24 h gecacht wie auf der Spot-Seite).
    // Nur wo Öffnungszeiten überhaupt in Frage kommen: Place Details teilt sich das Tageslimit
    // mit den Spot-Seiten (Review 11.12.2026). Wandern und Aussicht haben nie Zeiten.
    pid && kind !== "hike" && kind !== "view"
      ? getOpeningWeek({ openingHoursManual: false, openingHours: null, googlePlaceId: pid }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const fallback = c ? cleanPlaceName(names[0] ?? "") : cleanStr(input.query, 80);
  const title = ai?.title || fallback;
  const titleOptions = [...new Set([fallback, ...names].filter((n) => n && n !== title))].slice(0, 3);

  return {
    ok: true,
    draft: {
      type,
      title,
      titleOptions,
      subtype: ai?.subtype ?? "",
      googleHours: !!pid && weekHasRealHours(week),
      googlePlaceId: pid,
      locality: c ? cleanStr(c.locality, 80) : "",
      address,
      aiNotes: address ? `Genau dieser Ort: ${address}` : "",
    },
  };
}

// ── Was am gesetzten Ort schon bekannt ist ─────────────────────────────────────────────────

export type PlaceFacts = {
  area: string;
  /** Seename für die Wassertemperatur, nur Seen mit Messwerten (lib/lakes.ts). */
  lakeName: string;
  /** Hütten und Trinkwasser aus OpenStreetMap neben der Route. */
  pois: RoutePoi[];
  /** Spots, die schon ganz in der Nähe liegen (Doppel-Warnung). */
  nearby: { id: string; title: string; m: number }[];
};

const isPair = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/**
 * Nach dem Setzen des Punkts bzw. Zeichnen der Route: Gegend, See, Hütten und Wasser am Weg,
 * und ob es dort schon einen Spot gibt. Liest nur.
 */
export async function placeFacts(input: {
  type: "activity" | "food";
  lat: number;
  lng: number;
  /** Route als [lng, lat], leer bei einem Punkt. */
  line: [number, number][];
}): Promise<{ ok: true; facts: PlaceFacts } | { ok: false; error: string }> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  const { lat, lng } = input ?? {};
  // Auch außerhalb des Suchgebiets („Weiter weg suchen"): Gegend und Doppel-Warnung gelten dort genauso.
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return { ok: false, error: "bad_input" };
  const type = input.type === "food" ? "food" : "activity";
  const line = (Array.isArray(input.line) ? input.line : []).filter(isPair).slice(0, 20000);

  const [{ data: spots }, { data: titles }, localityRaw] = await Promise.all([
    gate.supabase.from("spots").select("id, type, lat, lng, area"),
    gate.supabase.from("spot_translations").select("spot_id, title").eq("lang", "de"),
    // Gemeinde immer aus OSM am gesetzten Punkt: Sie landet in der Gegend, also gespeichert.
    osmLocality(lat, lng),
  ]);
  const t = new Map((titles ?? []).map((x) => [x.spot_id as string, (x.title as string) ?? ""]));
  const placed = (spots ?? [])
    .filter((s) => Number.isFinite(s.lat as number) && Number.isFinite(s.lng as number))
    .map((s) => ({
      id: s.id as string,
      type: s.type as string,
      area: (s.area as string | null) ?? "",
      m: distanceM(lat, lng, s.lat as number, s.lng as number),
    }))
    .sort((a, b) => a.m - b.m);

  const neighbour = placed.find((s) => s.type === type && s.area && s.m <= 1500);
  const locality = localityRaw;
  const isCity = inSalzburg(lat, lng) && /^salzburg$/i.test(locality);
  const area = suggestArea({
    type,
    neighbourArea: neighbour?.area ?? "",
    isCity,
    district: isCity ? cityDistrict(lat, lng) : "",
    locality,
  });

  // Start, Wendepunkt und Ziel einer Route, sonst der Punkt.
  const probe = line.length >= 2
    ? [line[0], line[Math.floor(line.length / 2)], line[line.length - 1]].map((p) => ({ lat: p[1], lng: p[0] }))
    : [{ lat, lng }];
  const osmLake = lakeFor(probe);
  const known = osmLake ? findLake(osmLake) : null;
  // Gleiche Namen gibt es mehrfach (Hintersee bei Faistenau und im Pinzgau): nur in der Nähe.
  const lakeName = known && probe.some((p) => distanceM(p.lat, p.lng, known.lat, known.lng) <= 5000) ? known.name : "";

  return {
    ok: true,
    facts: {
      area,
      lakeName,
      pois: line.length >= 2 ? routePois(line) : [],
      nearby: placed
        .filter((s) => s.m <= 150)
        .slice(0, 3)
        .map((s) => ({ id: s.id, title: t.get(s.id) || "Spot", m: Math.round(s.m) })),
    },
  };
}

/**
 * Pin und Kartenmitte für einen gesuchten Ort aus OpenStreetMap (lib/osm-nominatim.ts). Für die
 * Kartensuche (LocationPicker, mit Mapbox-Mitte) und „Neuer Spot" (nur Name und Adresse des
 * gewählten Treffers). Ohne Pin setzt der Admin den Punkt selbst.
 */
export async function locatePlace(input: {
  name: string;
  address?: string;
  locality?: string;
  center?: { lat: number; lng: number } | null;
  wide?: boolean;
}): Promise<{ ok: true; place: LocateResult } | { ok: false; error: string }> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  const name = cleanStr(input?.name, 120);
  const address = cleanStr(input?.address, 200);
  if (name.length < 2 && !address) return { ok: false, error: "required" };
  const c = input.center;
  const center =
    c && Number.isFinite(c.lat) && Number.isFinite(c.lng) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180
      ? { lat: c.lat, lng: c.lng }
      : null;
  const place = await locateOsm({ name, address, locality: cleanStr(input.locality, 80), center, wide: !!input.wide });
  return { ok: true, place };
}

// ── Offizieller Name ───────────────────────────────────────────────────────────────────────

/**
 * Der Name, unter dem sich ein Ort selbst nennt (eigene Website, Schild) bzw. unter dem der
 * Tourismusverband eine Wanderung führt, per Web-Recherche (Anton 11.12.2026: „wenn ich den
 * falsch eingebe, dass der aber für den Titel dann der gängige ist"). Läuft im Hintergrund,
 * während der Admin schon den vorläufigen Namen sieht; ersetzt ihn nur, solange er ihn nicht
 * selbst geändert hat. Die übrigen Schreibweisen bleiben als Vorschläge zum Antippen.
 *
 * Schutz vor Erfundenem: Der Name muss ein Wort mit der Eingabe, den Schreibweisen der
 * Kartendienste oder der Adresse teilen (Tippfehler bis zwei Buchstaben zählen mit).
 * An die KI gehen nur Ortsname, Adresse, Gemeinde und Art, keine Personendaten.
 */
export async function officialName(input: {
  kind: string;
  query: string;
  names: string[];
  address: string;
  locality: string;
}): Promise<{ ok: true; title: string; alternatives: string[] } | { ok: false; error: string }> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  if (!input || !isSpotKind(input.kind)) return { ok: false, error: "bad_input" };
  const kind = input.kind;
  const query = cleanStr(input.query, 80);
  const names = [...new Set((Array.isArray(input.names) ? input.names : []).map((n) => cleanStr(n, 120)).filter(Boolean))].slice(0, 4);
  const address = cleanStr(input.address, 200);
  const locality = cleanStr(input.locality, 80);
  if (!query && !names.length) return { ok: false, error: "required" };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "ai_unavailable" };

  // Gehasht: Im Cache steht dann kein Text der Kartendienste, nur unser Ergebnis.
  const cacheKey = `spotcreate:v2:name:${createHash("sha256")
    .update(JSON.stringify([kind, query, ...names, address].map((x) => x.toLowerCase())))
    .digest("hex")
    .slice(0, 40)}`;
  const found = await cachedJson<{ title: string; alternatives: string[] } | null>(cacheKey, 30 * 86400, () =>
    researchName(key, kind, query, names, address, locality),
  ).catch(() => null);
  if (!found) return { ok: false, error: "not_found" };

  // Nur gegen Eingabe und Schreibweisen der Dienste, nicht gegen die Adresse: sonst gälte
  // „Getreidegasse" als Name eines Cafés (Review 11.12.2026).
  const known = [query, ...names].join(" ");
  const clean = (t: string) => stripEmDash(cleanStr(t, 80)).replace(/\s{2,}/g, " ").trim();
  const ok = (t: string) => t.length >= 2 && !/[|<>]/.test(t) && sharesWord(t, known);
  const title = clean(found.title);
  const alternatives = [...new Set(found.alternatives.map(clean).filter((t) => ok(t) && t !== title))].slice(0, 3);
  if (!ok(title)) return { ok: false, error: "implausible" };
  return { ok: true, title, alternatives };
}

async function researchName(
  key: string,
  kind: SpotKind,
  query: string,
  names: string[],
  address: string,
  locality: string,
): Promise<{ title: string; alternatives: string[] } | null> {
  const hike = kind === "hike";
  const system = `Du legst Orte für SalzGuide an, einen Reiseführer fürs Salzburger Land. Finde per Websuche den Namen, unter dem man diesen Ort kennt: ${
    hike
      ? "bei einer Wanderung den Namen, unter dem der Tourismusverband, die Gemeinde oder die Region sie führt (deren Website, Outdooractive, Wegweiser). Gibt es dort keine eindeutige Tour, den gängigen Namen des Ziels (Berg, Alm, Hütte)."
      : "so, wie er sich selbst nennt (eigene Website, Schild, Speisekarte), sonst wie ihn der Tourismusverband nennt."
  } Die Eingabe des Admins kann Tippfehler enthalten. Ohne Rechtsform (GmbH), ohne Zusätze nach | oder -, ohne Ort dahinter, außer er gehört zum Namen. Normale Groß- und Kleinschreibung, keine Gedankenstriche. Erfinde nichts: Findest du nichts Belegtes, nimm die beste Schreibweise der Kartendienste. Antworte am Ende nur mit einer Zeile JSON: {"title": "...", "alternatives": ["...", "..."]} (alternatives: andere gängige Namen, höchstens drei, sonst leer).`;
  const user = `Art: ${hike ? "Wanderung" : kind === "food" ? "Lokal" : "Ausflugsziel"}
Eingabe des Admins: ${query || "(keine)"}
Schreibweisen der Kartendienste: ${names.length ? names.map((n) => `"${n}"`).join(", ") : "(keine Treffer)"}
Adresse: ${address || "(keine)"}
Gemeinde: ${locality || "(unbekannt)"}`;

  let messages: { role: string; content: unknown }[] = [{ role: "user", content: user }];
  let last: { stop_reason?: string; content?: { type: string; text?: string }[] } | null = null;
  try {
    const deadline = Date.now() + 50000;
    for (let guard = 0; guard < 3; guard++) {
      if (guard > 0 && deadline - Date.now() < 8000) throw new Error("name research: out of time");
      const res = await fetchWithRetry(
        "https://api.anthropic.com/v1/messages",
        {
          method: "POST",
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({
            model: "claude-sonnet-5-5",
            max_tokens: 1200,
            system,
            messages,
            tools: [
              {
                type: "web_search_20250305",
                name: "web_search",
                max_uses: 3,
                user_location: { type: "approximate", country: "AT", region: "Salzburg", timezone: "Europe/Vienna" },
              },
            ],
          }),
        },
        1,
        40000,
        { retryOnTimeout: false, deadline },
      );
      if (!res.ok) {
        await logOps("spot_create_ai_failed", { detail: { status: res.status, reason: "name_research" } });
        // Werfen statt null: cachedJson merkt sich null 30 Tage, einen Fehler nur kurz.
        throw new Error(`anthropic ${res.status}`);
      }
      last = await res.json();
      if (last?.stop_reason === "pause_turn") {
        messages = [...messages, { role: "assistant", content: last.content }];
        continue;
      }
      break;
    }
  } catch (error) {
    if (!(error instanceof Error && error.message.startsWith("anthropic ")))
      await logOps("spot_create_ai_failed", { error, detail: { reason: "name_research" } });
    throw error;
  }
  if (last?.stop_reason === "pause_turn") throw new Error("name research unfinished");
  const text = (last?.content ?? [])
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text as string)
    .join("\n");
  const m = text.match(/\{[^{}]*"title"[^{}]*\}/g);
  const j = m ? (safeJsonParse(m[m.length - 1]) as { title?: unknown; alternatives?: unknown } | undefined) : undefined;
  // Keine Antwort im verabredeten Format: eher ein Aussetzer als „nichts gefunden".
  if (!j || typeof j.title !== "string") throw new Error("name research: no json");
  const alternatives = Array.isArray(j.alternatives) ? j.alternatives.filter((a): a is string => typeof a === "string") : [];
  return { title: j.title, alternatives };
}

/** Teilt der Name ein Wort (ab vier Buchstaben) mit dem Bekannten? Tippfehler bis zwei Zeichen zählen. */
function sharesWord(title: string, known: string): boolean {
  const words = (t: string) => nameTokens(t).filter((w) => w.length >= 4);
  const k = words(known);
  return words(title).some((w) => k.some((x) => x === w || (w.length >= 5 && x.length >= 5 && editDistance(w, x) <= 2)));
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
