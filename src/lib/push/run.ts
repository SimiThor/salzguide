import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { logOps } from "@/lib/ops";
import { shiftDay, viennaDay, viennaHour, viennaWallClock } from "@/lib/vienna-day";
import { findLake } from "@/lib/lakes";
import { getWaterMaps, lookupLake } from "@/lib/water-temp";
import { fetchForecast, type GeoPoint } from "./geosphere";
import { CONDITION_KINDS, TRAIT_KIND, dayWeather, evaluate, type Evaluation } from "./conditions";
import {
  HISTORY_DAYS,
  conditionSpots,
  plan,
  stillWanted,
  type Candidate,
  type DeviceRow,
  type HistoryRow,
  type PlanMode,
  type NewMessage as NewMessageRow,
  type PlanResult,
  type SpotInfo,
} from "./planner";
import { SEND_TIME, STALE_AFTER_MS, apnsExpiry, inQuietHours, maybeDelivered, planTooLate } from "./timing";
import { planProblem, type PlanBeat } from "./schedule-watch";
import { ApnsSender, apnsConfig, apnsJwt, type ApnsEnv, type SendOutcome } from "./apns";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Mitteilungen: Planen und Versenden mit der Datenbank. Die Regeln stehen in planner.ts,
//  die Bedingungen in conditions.ts; hier wird nur gelesen, geschrieben und verschickt.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// GROSSE NUTZERZAHL: Geräte werden seitenweise gelesen (Supabase liefert höchstens 1000 Zeilen
// je Abfrage), der Verlauf je Seite in Stücken von 200 IDs (URL-Länge), geschrieben wird in
// Paketen. Planen ist wiederholbar (unique je Gerät und Tag, Konflikte werden übersprungen),
// Versenden holt Pakete mit Sperre (push_claim), mehrere Läufe gleichzeitig schaden nicht.
export { SEND_TIME, inQuietHours, apnsExpiry } from "./timing";

/** Talpunkt für „in der Stadt grau": Salzburg Altstadt. */
export const VALLEY: GeoPoint = { key: "valley", lat: 47.7995, lng: 13.0446 };
const PAGE = 1000;
const ID_CHUNK = 200;
/** Verlauf: höchstens HISTORY_DAYS (30) Zeilen je Gerät (eine je Tag), 30 × 30 = 900 bleibt unter Supabases 1000er-Grenze. */
const HISTORY_CHUNK = 30;
const INSERT_CHUNK = 500;

/** Probebetrieb, solange nicht ausdrücklich PUSH_MODE=live gesetzt ist. Fail-safe: nichts geht hinaus. */
export function pushLive(env: Record<string, string | undefined> = process.env): boolean {
  return env.PUSH_MODE?.trim() === "live";
}

/** Welcher Lauf ist jetzt dran? Vormittags T, nachmittags B (Wiener Zeit). */
export function modeFor(now: Date): PlanMode {
  return viennaHour(now) < 12 ? "morning" : "evening";
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

type SpotRow = {
  id: string;
  slug: string;
  is_pro: boolean;
  area: string | null;
  lake_name: string | null;
  push_traits: string[] | null;
  seasons: string[] | null;
  lat: number | null;
  lng: number | null;
  spot_translations: { lang: string; title: string }[] | null;
  media: { type: string; role: string | null; url: string; sort_order: number }[] | null;
};

async function loadSpots(): Promise<{ spots: Map<string, SpotInfo>; coords: Map<string, GeoPoint> }> {
  const { data, error } = await createServiceClient()
    .from("spots")
    .select("id, slug, is_pro, area, lake_name, push_traits, seasons, lat, lng, spot_translations(lang, title), media(type, role, url, sort_order)")
    .eq("status", "published")
    .limit(PAGE);
  if (error) throw new Error(`spots: ${error.message}`);
  const spots = new Map<string, SpotInfo>();
  const coords = new Map<string, GeoPoint>();
  for (const r of (data ?? []) as SpotRow[]) {
    const images = (r.media ?? []).filter((m) => m.type === "image").sort((a, b) => a.sort_order - b.sort_order);
    const hero = images.find((m) => m.role === "hero") ?? images[0];
    spots.set(r.id, {
      id: r.id,
      slug: r.slug,
      isPro: r.is_pro,
      area: r.area?.trim() || null,
      lakeName: r.lake_name,
      traits: r.push_traits ?? [],
      seasons: r.seasons ?? [],
      titles: Object.fromEntries((r.spot_translations ?? []).map((t) => [t.lang, t.title])),
      image: hero?.url?.startsWith("https://") ? hero.url : null,
    });
    if (typeof r.lat === "number" && typeof r.lng === "number") coords.set(r.id, { key: r.id, lat: r.lat, lng: r.lng });
  }
  return { spots, coords };
}

export type ConditionsResult = {
  evaluations: { spotId: string; ev: Evaluation }[];
  candidates: Candidate[];
  weatherToday: ReturnType<typeof dayWeather>;
  referenceTime: string | null;
  missing: number;
};

/** Wetter holen und alle Bedingungen für morgen an allen Spots mit Merkmal prüfen, die zur Jahreszeit passen. */
export async function evaluateConditions(
  spots: Map<string, SpotInfo>,
  coords: Map<string, GeoPoint>,
  today: string,
  now: number,
  /** Klare Sicht: Regen, den der Morgenlauf für denselben Zieltag schon gezählt hat (je Spot). */
  priorWashMm: Map<string, number> = new Map(),
): Promise<ConditionsResult> {
  const target = shiftDay(today, 1);
  const traitSpots = conditionSpots(spots.values(), target).filter((s) => coords.has(s.id));
  const fc = await fetchForecast([VALLEY, ...traitSpots.map((s) => coords.get(s.id)!)]);
  const valley = fc.series.get("valley");

  let waterMaps: Awaited<ReturnType<typeof getWaterMaps>> | null = null;
  const evaluations: ConditionsResult["evaluations"] = [];
  for (const s of traitSpots) {
    const series = fc.series.get(s.id);
    if (!series) continue;
    for (const t of s.traits) {
      const kind = TRAIT_KIND[t];
      if (!kind) continue;
      let waterC: number | null = null;
      if (kind === "swim") {
        const lake = findLake(s.lakeName);
        if (lake) {
          waterMaps ??= await getWaterMaps().catch(() => ({ szg: {}, ages: {} }));
          waterC = lookupLake(waterMaps, lake, now)?.tempC ?? null;
        }
      }
      evaluations.push({
        spotId: s.id,
        ev: evaluate({ kind, day: target, now, spot: series, valley, waterC, priorWashMm: priorWashMm.get(s.id) }),
      });
    }
  }
  const candidates = evaluations
    .filter((e) => e.ev.met)
    .map((e) => ({ kind: e.ev.kind, spotId: e.spotId, score: e.ev.score, data: e.ev.data }))
    .sort((a, b) => CONDITION_KINDS.indexOf(a.kind) - CONDITION_KINDS.indexOf(b.kind) || b.score - a.score);
  return {
    evaluations,
    candidates,
    weatherToday: valley ? dayWeather(valley, today) : "unknown",
    referenceTime: fc.referenceTime,
    missing: fc.missing.length,
  };
}

type DeviceDb = {
  id: string;
  user_id: string;
  lang: string;
  is_local: boolean;
  trip_from: string | null;
  trip_until: string | null;
  wants_conditions: boolean;
  wants_trip: boolean;
  wants_news: boolean;
  last_seen_at: string;
  unopened_streak: number;
};

const DEVICE_COLUMNS = "id, user_id, lang, is_local, trip_from, trip_until, wants_conditions, wants_trip, wants_news, last_seen_at, unopened_streak";

function toDevice(r: DeviceDb): DeviceRow {
  return {
    id: r.id,
    userId: r.user_id,
    lang: r.lang,
    isLocal: r.is_local,
    tripFrom: r.trip_from,
    tripUntil: r.trip_until,
    wantsConditions: r.wants_conditions,
    wantsTrip: r.wants_trip,
    wantsNews: r.wants_news ?? false,
    lastSeenAt: Date.parse(r.last_seen_at),
    unopenedStreak: r.unopened_streak ?? 0,
  };
}

/** Geräte seitenweise, schon auf den Personenkreis des Laufs eingeengt (der Planer prüft nochmal genau). */
async function* devicePages(mode: PlanMode, today: string): AsyncGenerator<DeviceRow[]> {
  const service = createServiceClient();
  const target = shiftDay(today, 1);
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    let q = service
      .from("push_devices")
      .select(DEVICE_COLUMNS)
      .is("disabled_at", null)
      .gt("id", after)
      .order("id")
      .limit(PAGE);
    q =
      mode === "evening"
        ? q.eq("wants_conditions", true).or(`is_local.eq.true,and(trip_from.lte.${target},trip_until.gte.${target})`)
        : q.eq("is_local", false).eq("wants_trip", true).lte("trip_from", today).gte("trip_until", today);
    const { data, error } = await q;
    if (error) throw new Error(`push_devices: ${error.message}`);
    const rows = (data ?? []) as DeviceDb[];
    if (rows.length === 0) return;
    yield rows.map(toDevice);
    if (rows.length < PAGE) return;
    after = rows[rows.length - 1].id;
  }
}

async function loadHistory(deviceIds: string[], today: string): Promise<HistoryRow[]> {
  const service = createServiceClient();
  const out: HistoryRow[] = [];
  for (const ids of chunks(deviceIds, HISTORY_CHUNK)) {
    const { data, error } = await service
      .from("push_messages")
      .select("device_id, local_date, kind, spot_id, spot_locked, status, error, sent_at, opened_at")
      .in("device_id", ids)
      .gte("local_date", shiftDay(today, -(HISTORY_DAYS - 1)))
      .order("local_date", { ascending: false })
      .limit(PAGE);
    if (error) throw new Error(`push_messages: ${error.message}`);
    // Nie still abschneiden: Ein unvollständiger Verlauf hebelt die Regeln gegen Nerven aus.
    if ((data ?? []).length >= PAGE) throw new Error("push_messages: Verlauf über 1000 Zeilen je Stück");
    for (const r of data ?? []) {
      out.push({
        deviceId: r.device_id,
        localDate: r.local_date,
        kind: r.kind,
        spotId: r.spot_id,
        spotLocked: r.spot_locked,
        status: r.status === "failed" && maybeDelivered(r.error) ? "sent" : r.status,
        sentAt: r.sent_at ? Date.parse(r.sent_at) : null,
        openedAt: r.opened_at ? Date.parse(r.opened_at) : null,
      });
    }
  }
  return out;
}

/** Geheimtipps der letzten 7 Tage an die ANDEREN Geräte der Konten dieses Stücks (je Konto). Wenige Zeilen: höchstens
 *  einer je Konto und Woche. */
async function loadOtherLocks(devices: DeviceRow[], today: string): Promise<Map<string, HistoryRow[]>> {
  const service = createServiceClient();
  const here = new Set(devices.map((d) => d.id));
  const owner = new Map<string, string>();
  for (const ids of chunks([...new Set(devices.map((d) => d.userId))], ID_CHUNK)) {
    const { data, error } = await service.from("push_devices").select("id, user_id").in("user_id", ids).range(0, PAGE - 1);
    if (error) throw new Error(`push_devices (Konten): ${error.message}`);
    for (const r of data ?? []) if (!here.has(r.id as string)) owner.set(r.id as string, r.user_id as string);
  }
  const out = new Map<string, HistoryRow[]>();
  for (const ids of chunks([...owner.keys()], ID_CHUNK)) {
    const { data, error } = await service
      .from("push_messages")
      .select("device_id, local_date, kind, spot_id, status, error")
      .in("device_id", ids)
      .eq("spot_locked", true)
      .gte("local_date", shiftDay(today, -6))
      .range(0, PAGE - 1);
    if (error) throw new Error(`push_messages (Geheimtipps): ${error.message}`);
    for (const r of data ?? []) {
      const u = owner.get(r.device_id as string)!;
      const row: HistoryRow = {
        deviceId: r.device_id,
        localDate: r.local_date,
        kind: r.kind,
        spotId: r.spot_id,
        spotLocked: true,
        status: r.status === "failed" && maybeDelivered(r.error) ? "sent" : r.status,
        sentAt: null,
        openedAt: null,
      };
      out.set(u, [...(out.get(u) ?? []), row]);
    }
  }
  return out;
}

async function loadPro(userIds: string[]): Promise<Set<string>> {
  const service = createServiceClient();
  const pro = new Set<string>();
  for (const ids of chunks([...new Set(userIds)], ID_CHUNK)) {
    const { data, error } = await service.from("profiles").select("id, is_pro, role").in("id", ids);
    if (error) throw new Error(`profiles: ${error.message}`);
    for (const p of data ?? []) if (p.is_pro || p.role === "admin") pro.add(p.id);
  }
  return pro;
}

export type PlanRunResult = {
  mode: PlanMode;
  today: string;
  live: boolean;
  candidates: number;
  weatherToday: string;
  referenceTime: string | null;
  missingPoints: number;
  devices: number;
  planned: number;
  skipped: PlanResult["skipped"];
  /** Lauf kam erst, als die Sendezeit schon vorbei war: Wetter festgehalten, nichts geplant. */
  tooLate: boolean;
};

/** Ein Planungslauf. Wirft bei Datenbankfehlern (der Cron meldet sie), nie bei fehlendem Wetter. */
export async function runPlan(now = new Date(), mode: PlanMode = modeFor(now)): Promise<PlanRunResult> {
  const service = createServiceClient();
  const today = viennaDay(now);
  const live = pushLive();
  const { spots, coords } = await loadSpots();
  const target = shiftDay(today, 1);
  // Klare Sicht braucht Regen „heute oder in der Nacht". Abends liegt der Regen vom Tag schon hinter
  // uns und fehlt in der Vorhersage: Der Morgenlauf hat ihn für denselben Zieltag schon gezählt.
  const priorWash = new Map<string, number>();
  if (mode === "evening") {
    const { data: prior, error: priorErr } = await service
      .from("push_conditions")
      .select("spot_id, data")
      .eq("target_date", target)
      .eq("kind", "clear")
      .limit(PAGE);
    if (priorErr) throw new Error(`push_conditions read: ${priorErr.message}`);
    for (const r of (prior ?? []) as { spot_id: string; data: Record<string, unknown> | null }[]) {
      const mm = r.data?.regenVorherMm;
      if (typeof mm === "number" && Number.isFinite(mm)) priorWash.set(r.spot_id, mm);
    }
  }
  const cond = await evaluateConditions(spots, coords, today, now.getTime(), priorWash);

  // Befund festhalten (Probebetrieb im Admin). Abends überschreibt der genauere Lauf den Morgen.
  const rows = cond.evaluations.map((e) => ({
    target_date: target,
    kind: e.ev.kind,
    spot_id: e.spotId,
    met: e.ev.met,
    score: e.ev.score,
    data: { ...e.ev.data, ...(e.ev.reason ? { grund: e.ev.reason } : {}), lauf: mode, modell: cond.referenceTime },
    evaluated_at: now.toISOString(),
  }));
  for (const part of chunks(rows, INSERT_CHUNK)) {
    const { error } = await service.from("push_conditions").upsert(part, { onConflict: "target_date,kind,spot_id" });
    if (error) throw new Error(`push_conditions: ${error.message}`);
  }

  const send = SEND_TIME[mode];
  const result: PlanRunResult = {
    mode,
    today,
    live,
    candidates: cond.candidates.length,
    weatherToday: cond.weatherToday,
    referenceTime: cond.referenceTime,
    missingPoints: cond.missing,
    devices: 0,
    planned: 0,
    skipped: {},
    tooLate: false,
  };
  // Ohne Wetter kein Plan: lieber eine Mitteilung weniger als eine falsche.
  if (!cond.referenceTime) return result;
  // Viel zu spät gestartet: Die Zeilen verfielen sofort und belegten nur den Tagesplatz des Geräts.
  const sendAfter = viennaWallClock(today, send.hour, send.minute);
  if (planTooLate(now, sendAfter)) {
    result.tooLate = true;
    return result;
  }

  for await (const devices of devicePages(mode, today)) {
    result.devices += devices.length;
    const [history, proUsers, otherLocks] = await Promise.all([
      loadHistory(devices.map((d) => d.id), today),
      loadPro(devices.map((d) => d.userId)),
      loadOtherLocks(devices, today),
    ]);
    const r = plan(
      {
        mode,
        today,
        sendAfter,
        status: live ? "planned" : "dry",
        spots,
        candidates: cond.candidates,
        weatherToday: cond.weatherToday,
        proUsers,
        // Geheimtipps aus, bis die App einen eigenen Schalter dafür hat (App Review 4.5.4, planner.ts).
        lockedTeasers: false,
      },
      devices,
      history,
      otherLocks,
    );
    for (const [k, v] of Object.entries(r.skipped)) {
      result.skipped[k as keyof PlanResult["skipped"]] = (result.skipped[k as keyof PlanResult["skipped"]] ?? 0) + (v ?? 0);
    }
    for (const part of chunks(r.messages, INSERT_CHUNK)) {
      result.planned += await insertPlanned(part);
    }
  }
  return result;
}

/** Geplante Zeilen schreiben. Wurde währenddessen ein Gerät gelöscht (Konto weg, Kennung übernommen),
 *  scheitert der Fremdschlüssel: dann ohne die verschwundenen Geräte noch einmal, statt den ganzen Lauf
 *  abzubrechen. */
async function insertPlanned(part: NewMessageRow[]): Promise<number> {
  const service = createServiceClient();
  const write = (rows: NewMessageRow[]) =>
    service.from("push_messages").upsert(rows, { onConflict: "device_id,local_date", ignoreDuplicates: true, count: "exact" });
  let { error, count } = await write(part);
  if (error?.code === "23503") {
    const alive = new Set<string>();
    for (const ids of chunks([...new Set(part.map((m) => m.device_id))], ID_CHUNK)) {
      const { data, error: e } = await service.from("push_devices").select("id").in("id", ids);
      if (e) throw new Error(`push_devices: ${e.message}`);
      for (const d of data ?? []) alive.add(d.id as string);
    }
    const rows = part.filter((m) => alive.has(m.device_id));
    if (rows.length === 0) return 0;
    ({ error, count } = await write(rows));
    if (!error) return count ?? rows.length;
  }
  if (error) throw new Error(`push_messages insert: ${error.message}`);
  return count ?? part.length;
}

// ── Versand ──────────────────────────────────────────────────────────────────────────────

export type SendRunResult = {
  live: boolean;
  claimed: number;
  sent: number;
  retry: number;
  failed: number;
  badTokens: number;
  expired: number;
  outOfHours: boolean;
  /** Mitteilungen, die aus fälligen Neuigkeiten angelegt wurden (docs/43). */
  news: number;
};

/** Eine Neuigkeit gilt bis so lange nach ihrer Sendezeit als fällig. Fiel der Zeitplan länger aus, bleibt sie
 *  geplant (Admin zeigt „überfällig"): „Am Samstag Krampuslauf" darf nicht am Sonntag kommen. */
export const NEWS_LATE_MS = STALE_AFTER_MS;

/**
 * Fällige Neuigkeiten in Mitteilungen je Gerät umwandeln (push_news_fanout, atomar: nie doppelt, auch wenn der
 * Admin-Knopf und der Zeitplan gleichzeitig laufen). `onlyId`: nur diese eine (Knopf „Jetzt senden").
 * Liefert die Zahl angelegter Mitteilungen. Nie in der Ruhezeit.
 */
export async function fanoutDueNews(now = new Date(), onlyId?: string): Promise<number> {
  if (inQuietHours(now)) return 0;
  const service = createServiceClient();
  let q = service
    .from("push_news")
    .select("id")
    .eq("status", "scheduled")
    .lte("send_at", now.toISOString())
    .gt("send_at", new Date(now.getTime() - NEWS_LATE_MS).toISOString())
    .order("send_at")
    .limit(20);
  if (onlyId) q = q.eq("id", onlyId);
  const { data, error } = await q;
  if (error) throw new Error(`push_news: ${error.message}`);
  let n = 0;
  for (const row of data ?? []) {
    const { data: made, error: fErr } = await service.rpc("push_news_fanout", { p_news_id: row.id, p_dry: !pushLive() });
    if (fErr) throw new Error(`push_news_fanout: ${fErr.message}`);
    n += typeof made === "number" ? made : 0;
  }
  return n;
}

type ClaimedRow = {
  id: string;
  device_id: string;
  spot_id: string | null;
  spot_locked: boolean;
  send_after: string;
  created_at: string;
  attempts: number;
  title: string;
  body: string;
  payload: { k: string; id: string | null; s: string | null; img: string | null; lvl: "active" | "passive"; ev?: string | null };
  local_date: string;
};

/** Neue Pakete nur bis hier holen. */
const CLAIM_BUDGET_MS = 150_000;
/** Danach startet kein einzelner Versand mehr (jeder braucht höchstens 10 s, maxDuration ist 300 s):
 *  Nicht Gesendetes geht zurück auf „geplant". Sonst bräche Vercel mitten im Paket ab, die Zeilen
 *  blieben in „sending" und gingen zehn Minuten später ein zweites Mal hinaus. */
const SEND_DEADLINE_MS = 230_000;
const CLAIM_SIZE = 200;
/** Ab so vielen „Kennung ungültig" in einem Paket (und mehr als diesem Anteil) liegt der Fehler bei uns. */
const BAD_WAVE_MIN = 10;
const BAD_WAVE_SHARE = 0.3;
const PARALLEL = 20;




/** Gesendet markieren und die Selbstbremse zählen (eine Anweisung in der Datenbank). Drei Versuche:
 *  Bliebe die Zeile in „sending", ginge sie zehn Minuten später ein zweites Mal hinaus. */
async function markSent(ids: string[]): Promise<void> {
  const service = createServiceClient();
  for (const part of chunks(ids, ID_CHUNK)) {
    let last = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await service.rpc("push_mark_sent", { p_ids: part });
      if (!error) {
        last = "";
        break;
      }
      last = error.message;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
    if (last) throw new Error(`push_mark_sent: ${last}`);
  }
}

async function settle(ids: string[], patch: Record<string, unknown>): Promise<void> {
  if (ids.length === 0) return;
  const service = createServiceClient();
  for (const part of chunks(ids, ID_CHUNK)) {
    const { error } = await service.from("push_messages").update(patch).in("id", part);
    if (error) throw new Error(`push_messages update: ${error.message}`);
  }
}

/** Verfallen heißt: geplant, aber nie hinausgegangen. Bis 29.12.2026 verfielen so ALLE Mitteilungen, ohne dass es
 *  jemand merkte, weil der Fahrplan zwar lief, aber Stunden zu spät. */
async function reportLapsed(n: number): Promise<void> {
  if (n === 0) return;
  await logOps("push_expired", {
    message: `Geplante Mitteilungen gingen nicht rechtzeitig hinaus und sind verfallen: ${n}.`,
    group: "push:expired",
    path: "/api/cron/push-send",
    detail: { verfallen: n },
  });
}

/** Lebenszeichen des Planungslaufs. null = noch nie gelaufen. */
export async function loadPlanBeat(): Promise<PlanBeat | null> {
  const { data, error } = await createServiceClient().from("ops_heartbeats").select("last_run_at, detail").eq("job", "push-plan").maybeSingle();
  if (error) throw new Error(`ops_heartbeats: ${error.message}`);
  return data as PlanBeat | null;
}

/** Kurz vor der Sendezeit nachsehen, ob in dieser Tageshälfte geplant wurde, und sonst melden. */
export async function reportPlanProblem(now = new Date()): Promise<void> {
  const problem = planProblem(now, await loadPlanBeat());
  if (!problem) return;
  await logOps(problem === "missed" ? "push_plan_missing" : "push_weather_missing", {
    message:
      problem === "missed"
        ? "In dieser Tageshälfte lief keine Planung, darum gehen jetzt keine Mitteilungen hinaus."
        : "Keine Vorhersage von GeoSphere Austria in allen Läufen dieser Tageshälfte, darum keine Mitteilungen geplant.",
    group: problem === "missed" ? "push:plan" : "push:weather",
    path: "/api/cron/push-plan",
    detail: { tag: viennaDay(now), lauf: modeFor(now) },
  });
}

export async function runSend(now = new Date()): Promise<SendRunResult> {
  const startedAt = Date.now();
  const service = createServiceClient();
  // Zeilen einer „Kennung ungültig“-Welle: eigene Meldung, zählen nicht noch einmal als Ablehnung.
  let waveFailed = 0;
  // Abgeschickt, aber keine Antwort von Apple: eigene Zahl in der Meldung (nicht „abgelehnt").
  let unclear = 0;
  const res: SendRunResult = {
    live: pushLive(),
    claimed: 0,
    sent: 0,
    retry: 0,
    failed: 0,
    badTokens: 0,
    expired: 0,
    outOfHours: false,
    news: 0,
  };

  // Veraltete Nachzügler (Cron ausgefallen) nie verspätet schicken: „Morgen Sonne" um Mitternacht nervt.
  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS).toISOString();
  const { count: expired, error: expErr } = await service
    .from("push_messages")
    .update({ status: "skipped", error: "expired" }, { count: "exact" })
    .eq("status", "planned")
    .lt("send_after", staleBefore);
  if (expErr) throw new Error(`expire: ${expErr.message}`);
  res.expired = expired ?? 0;
  // Sofort melden, nicht erst am Ende: Unten endet der Lauf an mehreren Stellen vorher (Ruhezeit, Schlüssel fehlt).
  if (res.live) await reportLapsed(res.expired);
  let lapsed = 0;
  // In „sending" hängen geblieben (Lauf abgebrochen): Ob Apple sie bekam, wissen wir nicht. Lieber
  // eine verlorene als eine doppelte Mitteilung mit Ton: nach zehn Minuten als gescheitert
  // festhalten, nie mehr schicken (push_claim holt nur „planned").
  const lockedBefore = new Date(now.getTime() - 10 * 60_000).toISOString();
  const { count: stuck, error: stuckErr } = await service
    .from("push_messages")
    .update({ status: "failed", error: "stuck_sending" }, { count: "exact" })
    .eq("status", "sending")
    .lt("locked_at", lockedBefore);
  if (stuckErr) throw new Error(`expire sending: ${stuckErr.message}`);
  res.expired += stuck ?? 0;

  // Fällige Neuigkeiten zuerst verteilen: Ihre Zeilen gehen gleich in diesem Lauf mit hinaus. Ein Fehler hier
  // darf die Wetter-Tipps nie aufhalten: melden und weiter.
  try {
    res.news = await fanoutDueNews(now);
  } catch (error) {
    await logOps("push_news_failed", { error, group: "fanout-run" });
  }

  if (!res.live) return res;
  if (inQuietHours(now)) {
    res.outOfHours = true;
    return res;
  }
  const cfg = apnsConfig();
  if (!cfg) {
    await logOps("config_missing", {
      message: "PUSH_MODE=live, aber der Apple-Push-Schlüssel (APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY) fehlt.",
      group: "env:APNS",
      path: "/api/cron/push-send",
    });
    return res;
  }

  // Schlüssel vorab prüfen: Ein kaputter APNS_PRIVATE_KEY wäre sonst bei jeder Mitteilung ein „net:"-Fehler
  // und sähe aus wie ein Netzproblem bei Apple.
  try {
    apnsJwt(cfg);
  } catch {
    await logOps("config_missing", {
      message: "PUSH_MODE=live, aber APNS_PRIVATE_KEY lässt sich nicht lesen (kein gültiger .p8-Schlüssel).",
      group: "env:APNS",
      path: "/api/cron/push-send",
    });
    return res;
  }

  const sender = new ApnsSender(cfg);
  try {
    while (Date.now() - startedAt < CLAIM_BUDGET_MS) {
      const { data, error } = await service.rpc("push_claim", { p_limit: CLAIM_SIZE });
      if (error) throw new Error(`push_claim: ${error.message}`);
      const batch = (data ?? []) as ClaimedRow[];
      if (batch.length === 0) break;
      res.claimed += batch.length;

      const { data: devs, error: devErr } = await service
        .from("push_devices")
        .select(`apns_token, apns_env, disabled_at, ${DEVICE_COLUMNS}`)
        .in("id", [...new Set(batch.map((m) => m.device_id))]);
      if (devErr) throw new Error(`push_devices: ${devErr.message}`);
      const byId = new Map((devs ?? []).map((d) => [d.id as string, d]));
      // Pro-Spot mit Namen nur, wer JETZT noch Pro ist (Erstattung, Abmelden oder Kontowechsel nach dem Planen).
      const openSpots = [...new Set(batch.filter((m) => !m.spot_locked && m.spot_id).map((m) => m.spot_id as string))];
      const proSpots = new Set<string>();
      for (const ids of chunks(openSpots, ID_CHUNK)) {
        const { data: sp, error: spErr } = await service.from("spots").select("id").in("id", ids).eq("is_pro", true);
        if (spErr) throw new Error(`spots: ${spErr.message}`);
        for (const r of sp ?? []) proSpots.add(r.id as string);
      }
      const proNow = proSpots.size > 0 ? await loadPro((devs ?? []).map((d) => d.user_id as string)) : new Set<string>();

      const sent: string[] = [];
      const retry: string[] = [];
      const failed: { id: string; reason: string }[] = [];
      const badDevices: { id: string; token: string; reason: string }[] = [];
      const gone: string[] = [];
      const unregistered: { id: string; token: string }[] = [];
      let fatal: string | null = null;
      const optedOut: string[] = [];
      const proLost: string[] = [];
      const late: string[] = [];
      const unsent: { id: string; attempts: number }[] = [];

      let next = 0;
      const worker = async () => {
        while (next < batch.length) {
          const m = batch[next++];
          if (fatal || Date.now() - startedAt > SEND_DEADLINE_MS || inQuietHours(new Date())) {
            unsent.push({ id: m.id, attempts: m.attempts });
            continue;
          }
          // Nach Wiederholungen nie später als 2 h nach der ursprünglichen Sendezeit (und nie nach 21 Uhr).
          if (Date.now() >= apnsExpiry(m.payload.k, m.local_date, Date.parse(m.created_at))) {
            late.push(m.id);
            continue;
          }
          const d = byId.get(m.device_id);
          if (!d || d.disabled_at) {
            gone.push(m.id);
            continue;
          }
          // Schalter, Local und Reisetage gelten beim Senden, nicht beim Planen: Wer nach dem Planen
          // ausschaltet oder seine Reise ändert, bekommt auch die schon geplante Mitteilung nicht.
          if (!stillWanted(m.payload.k, m.local_date, toDevice(d as unknown as DeviceDb))) {
            optedOut.push(m.id);
            continue;
          }
          if (m.spot_id && proSpots.has(m.spot_id) && !proNow.has(d.user_id as string)) {
            proLost.push(m.id);
            continue;
          }
          const outcome: SendOutcome = await sender.send({
            messageId: m.id,
            title: m.title,
            body: m.body,
            payload: m.payload,
            token: d.apns_token as string,
            env: d.apns_env as ApnsEnv,
            expiresAt: apnsExpiry(m.payload.k, m.local_date, Date.parse(m.created_at)),
          });
          if (outcome.kind === "sent") sent.push(m.id);
          else if (outcome.kind === "fatal") {
            // Nichts ging hinaus: zurück auf „geplant", der Lauf endet unten.
            fatal ??= outcome.reason;
            unsent.push({ id: m.id, attempts: m.attempts });
          } else if (outcome.kind === "unclear") {
            failed.push({ id: m.id, reason: `unclear:${outcome.reason}` });
            unclear++;
          }
          else if (outcome.kind === "unregistered") {
            failed.push({ id: m.id, reason: outcome.reason });
            unregistered.push({ id: m.device_id, token: d.apns_token as string });
          }
          else if (outcome.kind === "retry") {
            if (m.attempts >= 3) failed.push({ id: m.id, reason: outcome.reason });
            else retry.push(m.id);
          } else if (outcome.kind === "bad_token") {
            failed.push({ id: m.id, reason: outcome.reason });
            badDevices.push({ id: m.device_id, token: d.apns_token as string, reason: outcome.reason });
          } else failed.push({ id: m.id, reason: outcome.reason });
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, batch.length) }, worker));

      // Welle von „Kennung ungültig" in einem Paket: Das ist fast nie das Gerät, sondern bei uns
      // (Sandbox und Produktion vertauscht, falscher Schlüssel). Dann nichts abschalten, laut melden
      // und den Lauf beenden; die Zeilen gelten als gescheitert, nicht als zugestellt.
      const badWave = badDevices.length >= BAD_WAVE_MIN && badDevices.length > batch.length * BAD_WAVE_SHARE;
      if (badWave) {
        await logOps("push_send_failed", {
          message: `${badDevices.length} von ${batch.length} Mitteilungen: Apple meldet die Gerätekennung als ungültig. Verdacht auf Fehler bei uns (Sandbox/Produktion, APNS_TOPIC, Schlüssel). Keine Geräte abgeschaltet, Lauf beendet.`,
          group: "push:bad-token-wave",
          path: "/api/cron/push-send",
          detail: { reasons: [...new Set(badDevices.map((b) => b.reason))] },
        });
        waveFailed += badDevices.length;
        badDevices.length = 0;
      }
      // Erst alles andere festhalten, zuletzt „gesendet": Scheitert das, bleiben nur die gesendeten in
      // „sending" und werden beim nächsten Lauf als gescheitert festgehalten, nie ein zweites Mal geschickt.
      // Nicht mehr geschafft: zurück, der nächste Lauf (zehn Minuten später) schickt sie. Der Versuch
      // zählt nicht (push_claim hat ihn schon mitgezählt, gesendet wurde nichts).
      for (const n of [1, 2, 3]) {
        await settle(unsent.filter((u) => u.attempts === n).map((u) => u.id), { status: "planned", locked_at: null, attempts: n - 1 });
      }
      // Nicht sofort wieder holen (der nächste Durchgang derselben Schleife fände sie gleich wieder):
      // zehn Minuten später, höchstens drei Versuche (push_claim), veraltet nach zwei Stunden.
      await settle(retry, { status: "planned", locked_at: null, send_after: new Date(Date.now() + 10 * 60_000).toISOString() });
      await settle(gone, { status: "skipped", error: "device_gone" });
      await settle(optedOut, { status: "skipped", error: "opted_out" });
      await settle(proLost, { status: "skipped", error: "pro_lost" });
      await settle(late, { status: "skipped", error: "expired" });
      res.expired += late.length;
      lapsed += late.length;
      // Nach Grund gebündelt: wenige Abfragen auch bei vielen Fehlschlägen.
      const byReason = new Map<string, string[]>();
      for (const f of failed) byReason.set(f.reason, [...(byReason.get(f.reason) ?? []), f.id]);
      for (const [reason, ids] of byReason) await settle(ids, { status: "failed", error: reason.slice(0, 200) });
      if (fatal) {
        await logOps("push_send_failed", {
          message: `Apple lehnt unsere Einrichtung ab (${fatal}): Schlüssel, Team-ID oder APNS_TOPIC prüfen. Nichts gesendet, Mitteilungen bleiben geplant, Lauf beendet.`,
          group: "push:config-rejected",
          path: "/api/cron/push-send",
        });
      }
      for (const part of chunks([...badDevices, ...unregistered], ID_CHUNK)) {
        const { error: e } = await service
          .from("push_devices")
          .update({ disabled_at: new Date().toISOString(), disabled_reason: "apns_rejected" })
          .in("id", part.map((b) => b.id))
          // Nur die abgelehnte Kennung: Hat sich das Gerät inzwischen neu gemeldet, bleibt es an.
          .in("apns_token", part.map((b) => b.token));
        if (e) throw new Error(`push_devices disable: ${e.message}`);
      }
      await markSent(sent);
      res.sent += sent.length;
      res.retry += retry.length;
      res.failed += failed.length;
      res.badTokens += badDevices.length + unregistered.length;

      // Viele Wiederholungen = Apple bremst oder hakt: Lauf beenden, der nächste holt sie.
      if (fatal || badWave || retry.length > batch.length / 2 || unsent.length > 0) break;
    }
  } finally {
    sender.close();
  }

  await reportLapsed(lapsed);

  const realFailures = res.failed - res.badTokens - waveFailed;
  if (realFailures > 0) {
    const rejected = realFailures - unclear;
    await logOps("push_send_failed", {
      message: `${rejected} Mitteilungen hat Apple abgelehnt, ${unclear} blieben ohne Antwort (nicht wiederholt, vielleicht zugestellt).`,
      group: "push:failed",
      path: "/api/cron/push-send",
      detail: { ...res },
    });
  }
  return res;
}
