// ═══════════════════════════════════════════════════════════════════════════════════════
//  Wer bekommt was: der Planer der Mitteilungen. Reine Funktion, EINE Stelle für alle Regeln.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Regeln (doku/MITTEILUNGEN.md):
//   Für wen    Locals: B (fog/clear/swim/snow). Gäste mit Reisetagen: B vom Vorabend der Anreise
//              bis zum letzten Reisetag, dazu T (Tipp am Reisetag). Gäste ohne Datum: nichts vom Server.
//   Nerven     1. Höchstens eine je Tag (dazu unique in der Datenbank), B höchstens 2 in 7 Tagen.
//              2. Nur 8:30 (T, leise) und 18:30 (B, aktiv). Ruhezeit regelt der Versand.
//              3. Selbstbremse: 3 gesendete in Folge ungeöffnet → nichts mehr, bis die App wieder
//                 geöffnet wird (Zähler unopened_streak am Gerät, dauerhaft, nicht nur im Verlauf).
//              4. Ein Spot nie zweimal in 14 Tagen, bei Locals in 30 Tagen (Anton 10.12.2026: sonst kommt
//                 im Winter alle zwei Wochen derselbe Gaisberg, und Mitteilungen werden nicht mehr gelesen).
//   Pro        Gratis-Nutzer: höchstens ein Pro-Spot (gesperrt, ohne Namen) in 7 Tagen, nie an Reisetagen,
//              nie als erste Mitteilung (mayLock). Derzeit ganz aus (PlanContext.lockedTeasers).
//
// Morgens plant der Lauf T für heute, abends B für morgen. Weil höchstens eine am Tag geht, würde
// ein T am Morgen das wertvollere B am Abend verdrängen. Darum prüft der Morgenlauf schon mit
// der Vorhersage für morgen: Bekommt das Gerät heute Abend voraussichtlich ein B, entfällt T.

import { CONDITION_KINDS, TRAIT_KIND, RULES, type ConditionKind, type DayWeather } from "./conditions";
import { pushText, type PushKind } from "./texts";
import { shiftDay } from "@/lib/vienna-day";

export type PlanMode = "morning" | "evening";
export type PlanStatus = "planned" | "dry";

export type DeviceRow = {
  id: string;
  userId: string;
  lang: string;
  isLocal: boolean;
  tripFrom: string | null;
  tripUntil: string | null;
  wantsConditions: boolean;
  wantsTrip: boolean;
  /** Neuigkeiten aus dem Admin (docs/43). */
  wantsNews: boolean;
  /** Letzter App-Start (ms). */
  lastSeenAt: number;
  /** Gesendete Mitteilungen in Folge ohne Öffnen (Versand zählt, Öffnen und App-Start setzen 0). */
  unopenedStreak: number;
};

export type HistoryRow = {
  deviceId: string;
  localDate: string;
  kind: PushKind;
  spotId: string | null;
  spotLocked: boolean;
  status: "planned" | "sending" | "sent" | "failed" | "skipped" | "dry";
  sentAt: number | null;
  openedAt: number | null;
};

export type SpotInfo = {
  id: string;
  slug: string;
  isPro: boolean;
  area: string | null;
  lakeName: string | null;
  traits: string[];
  seasons: string[];
  /** Titel je Sprache (spot_translations). */
  titles: Record<string, string>;
  /** Bild für die Mitteilung (nur bei freien bzw. freigeschalteten Spots verschickt). */
  image: string | null;
};

/** Ein Spot, an dem eine Bedingung für den Zieltag erfüllt ist. */
export type Candidate = {
  kind: ConditionKind;
  spotId: string;
  score: number;
  data: Record<string, number | string | null>;
};

export type PlanContext = {
  mode: PlanMode;
  /** Heute, Wiener Kalendertag. Abends geht B für morgen hinaus, morgens T für heute. */
  today: string;
  sendAfter: Date;
  status: PlanStatus;
  spots: Map<string, SpotInfo>;
  /** Erfüllte Bedingungen für MORGEN (beide Läufe brauchen sie). */
  candidates: Candidate[];
  /** Wetter heute 9 bis 15 Uhr (nur morgens gebraucht). */
  weatherToday: DayWeather;
  proUsers: Set<string>;
  /**
   * 🤫 Geheimtipps (gesperrte Pro-Spots) an Gratis-Nutzer. Aus seit 09.12.2026: Ein Tipp darauf öffnet nur den
   * Pro-Kauf, das zählt für App Review 4.5.4 als Werbung und braucht eine eigene Zustimmung in der App
   * (eigener Schalter, Standard aus). Bis es den gibt, bekommen Gratis-Nutzer nur freie Spots.
   */
  lockedTeasers: boolean;
};

export type NewMessage = {
  device_id: string;
  kind: PushKind;
  spot_id: string;
  spot_locked: boolean;
  local_date: string;
  send_after: string;
  status: PlanStatus;
  title: string;
  body: string;
  /** Bei gesperrten Spots weder Slug noch Bild noch ID: Gratis-Geräte bekommen nichts Echtes vom Pro-Spot. */
  payload: { k: PushKind; id: string | null; s: string | null; img: string | null; lvl: "active" | "passive" };
};

export type SkipReason =
  | "schon_heute"
  | "bremse"
  | "nicht_dran"
  | "woche_voll"
  | "nichts_passt"
  | "b_heute_abend"
  | "wetter_unbekannt";

export type PlanResult = { messages: NewMessage[]; skipped: Partial<Record<SkipReason, number>> };

export const LIMITS = {
  conditionsPerWeek: 2,
  spotRepeatDays: 14,
  /** Locals haben die App länger: derselbe Spot höchstens einmal im Monat. */
  spotRepeatDaysLocal: 30,
  brakeUnopened: 3,
  /** Gratis-Nutzer: höchstens ein 🤫 Geheimtipp in so vielen Tagen. */
  lockedEveryDays: 7,
} as const;

const B_KINDS = new Set<PushKind>(["fog", "clear", "swim", "snow"]);
/** Welche Zeilen im Verlauf zählen: scharf nur Echtes, im Probebetrieb auch die Probezeilen. So drücken
 *  Probezeilen nach dem Scharfschalten nicht, und der Probebetrieb rechnet die Regeln wie scharf. */
function countsFor(status: PlanStatus): Set<HistoryRow["status"]> {
  return new Set<HistoryRow["status"]>(status === "dry" ? ["planned", "sending", "sent", "dry"] : ["planned", "sending", "sent"]);
}
const KIND_ORDER = new Map(CONDITION_KINDS.map((k, i) => [k, i]));

export function seasonOf(day: string): "summer" | "winter" {
  const m = Number(day.slice(5, 7));
  return m >= 5 && m <= 10 ? "summer" : "winter";
}

/** Spots, deren Wetter für den Zieltag geprüft wird: mit Merkmal UND in der Jahreszeit des Zieltags. Sonst käme eine
 *  Sommerwanderung im Dezember als Nebel-Tipp (Saison steht am Spot, die Monate der Art allein reichen nicht). */
export function conditionSpots(spots: Iterable<SpotInfo>, day: string): SpotInfo[] {
  const season = seasonOf(day);
  return [...spots].filter((s) => s.seasons.includes(season) && s.traits.some((t) => TRAIT_KIND[t]));
}

/** Stabile Streuung: verschiedene Geräte bekommen verschiedene Spots, dasselbe Gerät am selben Tag denselben. */
function spread(...parts: string[]): number {
  let h = 2166136261;
  for (const c of parts.join("|")) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function inTrip(d: DeviceRow, day: string): boolean {
  return !!d.tripFrom && !!d.tripUntil && day >= d.tripFrom && day <= d.tripUntil;
}

/** Darf das Gerät am Abend von `today` ein B für morgen bekommen (Personenkreis und Schalter)? */
export function conditionsAudience(d: DeviceRow, today: string): boolean {
  return d.wantsConditions && (d.isLocal || inTrip(d, shiftDay(today, 1)));
}

/** Darf das Gerät heute früh einen Tipp bekommen? */
export function tripAudience(d: DeviceRow, today: string): boolean {
  return !d.isLocal && d.wantsTrip && inTrip(d, today);
}

/** Beim Senden: Will das Gerät die geplante Mitteilung noch? Gleiche Regel wie beim Planen, am Tag der Planung.
 *  Wer nach dem Planen einen Schalter ausschaltet, auf Gast wechselt oder die Reise ändert, bekommt sie nicht. */
export function stillWanted(kind: string, localDate: string, d: DeviceRow): boolean {
  // Neuigkeit: Zielgruppe und Pause hat push_news_fanout beim Verteilen geprüft, hier zählt nur noch der Schalter.
  if (kind === "news") return d.wantsNews;
  return kind === "trip" ? tripAudience(d, localDate) : conditionsAudience(d, localDate);
}

/** Selbstbremse (Probebetrieb: wird nicht simuliert, dort zählt der Versand nichts hoch). */
export function isBraked(d: DeviceRow): boolean {
  return d.unopenedStreak >= LIMITS.brakeUnopened;
}

function weekFull(hist: HistoryRow[], today: string, counts: Set<HistoryRow["status"]>): boolean {
  const from = shiftDay(today, -6);
  return hist.filter((h) => B_KINDS.has(h.kind) && counts.has(h.status) && h.localDate >= from && h.localDate <= today).length
    >= LIMITS.conditionsPerWeek;
}

/** So viele Tage Verlauf braucht der Planer (längste Spot-Sperre). run.ts lädt genau so viel. */
export const HISTORY_DAYS = Math.max(LIMITS.spotRepeatDays, LIMITS.spotRepeatDaysLocal);

function recentSpots(d: DeviceRow, hist: HistoryRow[], today: string, counts: Set<HistoryRow["status"]>): Set<string> {
  const days = d.isLocal ? LIMITS.spotRepeatDaysLocal : LIMITS.spotRepeatDays;
  const from = shiftDay(today, -(days - 1));
  return new Set(
    hist.filter((h) => h.spotId && counts.has(h.status) && h.localDate >= from).map((h) => h.spotId as string),
  );
}

/**
 * Darf diese Mitteilung an einen Gratis-Nutzer ein 🤫 Geheimtipp (gesperrter Pro-Spot) sein?
 * Höchstens einer in 7 Tagen, nie an Reisetagen (heute oder morgen) und nie als erste Mitteilung. So bleibt jede
 * Mitteilung ein Nutzen und keine Werbung (App Review 4.5.4; Textprüfung und Antons Entscheidung 05.12.2026).
 * Gäste bekommen B nur für Reisetage, also nie einen Geheimtipp; das betrifft nur Locals.
 */
function mayLock(
  ctx: PlanContext,
  d: DeviceRow,
  hist: HistoryRow[],
  userHist: HistoryRow[],
  counts: Set<HistoryRow["status"]>,
): boolean {
  if (!ctx.lockedTeasers) return false;
  if (inTrip(d, ctx.today) || inTrip(d, shiftDay(ctx.today, 1))) return false;
  if (!hist.some((h) => h.spotId && counts.has(h.status))) return false;
  // Je Person, nicht je Gerät: iPhone und iPad zusammen höchstens ein Geheimtipp in 7 Tagen.
  const from = shiftDay(ctx.today, -(LIMITS.lockedEveryDays - 1));
  return !userHist.some((h) => h.spotLocked && counts.has(h.status) && h.localDate >= from);
}

/** Bestes B für dieses Gerät: beste Art zuerst, darin Pro-Wechsel, dann höchste Wertung. */
function chooseCondition(
  ctx: PlanContext,
  d: DeviceRow,
  hist: HistoryRow[],
  userHist: HistoryRow[],
): { c: Candidate; locked: boolean } | null {
  const pro = ctx.proUsers.has(d.userId);
  const counts = countsFor(ctx.status);
  const recent = recentSpots(d, hist, ctx.today, counts);
  // Gratis ohne Geheimtipp-Erlaubnis: nur freie Spots (nie ein gesperrter als Rückfall).
  const lockOk = !pro && mayLock(ctx, d, hist, userHist, counts);
  const usable = ctx.candidates.filter(
    (c) => ctx.spots.has(c.spotId) && !recent.has(c.spotId) && (pro || lockOk || !ctx.spots.get(c.spotId)!.isPro),
  );
  if (usable.length === 0) return null;
  const bestKind = [...usable].sort((a, b) => (KIND_ORDER.get(a.kind) ?? 9) - (KIND_ORDER.get(b.kind) ?? 9))[0].kind;
  const ofKind = usable.filter((c) => c.kind === bestKind).sort((a, b) => b.score - a.score);
  if (pro) return { c: ofKind[0], locked: false };
  // Erlaubt: den Geheimtipp nehmen, wenn diese Art einen hat (der beste Platz über dem Nebel ist oft einer).
  const hit = (lockOk ? ofKind.find((c) => ctx.spots.get(c.spotId)!.isPro) : undefined) ?? ofKind[0];
  return { c: hit, locked: ctx.spots.get(hit.spotId)!.isPro };
}

/** Spots, die zum Wetter von heute passen, mit Vorrang (2 = passt besonders). */
function tripPool(ctx: PlanContext): { spot: SpotInfo; rank: number }[] {
  const season = seasonOf(ctx.today);
  const month = Number(ctx.today.slice(5, 7));
  const out: { spot: SpotInfo; rank: number }[] = [];
  for (const s of ctx.spots.values()) {
    if (!s.seasons.includes(season)) continue;
    const indoor = s.traits.includes("drinnen");
    if (ctx.weatherToday === "wet") {
      if (indoor) out.push({ spot: s, rank: 2 });
      continue;
    }
    if (indoor) continue;
    if (ctx.weatherToday === "sunny") {
      const fits = s.traits.some((t) => {
        const k = TRAIT_KIND[t];
        return k && (RULES[k].months as readonly number[]).includes(month);
      });
      out.push({ spot: s, rank: fits ? 2 : 1 });
    } else {
      out.push({ spot: s, rank: 1 });
    }
  }
  return out;
}

function chooseTrip(ctx: PlanContext, d: DeviceRow, hist: HistoryRow[]): { spot: SpotInfo; locked: boolean } | null {
  const counts = countsFor(ctx.status);
  const recent = recentSpots(d, hist, ctx.today, counts);
  const pool = tripPool(ctx).filter((p) => !recent.has(p.spot.id));
  if (pool.length === 0) return null;
  const pro = ctx.proUsers.has(d.userId);
  const order = (list: typeof pool) =>
    [...list].sort((a, b) => b.rank - a.rank || spread(d.id, ctx.today, a.spot.id) - spread(d.id, ctx.today, b.spot.id));
  if (pro) return { spot: order(pool)[0].spot, locked: false };
  // Tipps auf der Reise gehen nur an Reisetagen: Gratis-Nutzer bekommen dort nie einen Geheimtipp.
  const pick = order(pool.filter((p) => !p.spot.isPro))[0];
  return pick ? { spot: pick.spot, locked: false } : null;
}

function titleFor(spot: SpotInfo, lang: string): string {
  return spot.titles[lang] ?? spot.titles.en ?? spot.titles.de ?? spot.slug;
}

function message(
  ctx: PlanContext,
  d: DeviceRow,
  kind: PushKind,
  spot: SpotInfo,
  locked: boolean,
  data: Record<string, number | string | null>,
): NewMessage {
  const text = pushText({
    kind,
    lang: d.lang,
    locked,
    spotTitle: titleFor(spot, d.lang),
    area: spot.area,
    lake: spot.lakeName,
    data,
    weather: ctx.weatherToday,
  });
  return {
    device_id: d.id,
    kind,
    spot_id: spot.id,
    spot_locked: locked,
    local_date: ctx.today,
    send_after: ctx.sendAfter.toISOString(),
    status: ctx.status,
    title: text.title,
    body: text.body,
    payload: {
      k: kind,
      id: locked ? null : spot.id,
      s: locked ? null : spot.slug,
      img: locked ? null : spot.image,
      lvl: kind === "trip" ? "passive" : "active",
    },
  };
}

/** Alle Geräte durchgehen. `history` = Mitteilungen der letzten 14 Tage (jede Art, jeder Status) dieser Geräte.
 *  `otherLocks` = Geheimtipps der letzten 7 Tage an ANDERE Geräte derselben Konten (andere Seite, gerade nicht dran),
 *  je Konto: Die Grenze „ein Geheimtipp in 7 Tagen" gilt je Person. */
export function plan(
  ctx: PlanContext,
  devices: DeviceRow[],
  history: HistoryRow[],
  otherLocks: Map<string, HistoryRow[]> = new Map(),
): PlanResult {
  const byDevice = new Map<string, HistoryRow[]>();
  for (const h of history) {
    const list = byDevice.get(h.deviceId);
    if (list) list.push(h);
    else byDevice.set(h.deviceId, [h]);
  }
  // Verlauf je Person (Geräte dieses Stücks plus Geheimtipps an andere Geräte des Kontos), wächst mit den Geheimtipps
  // dieses Laufs. Frühere Stücke desselben Laufs sind schon geschrieben und kommen über `otherLocks`.
  const userOf = new Map(devices.map((d) => [d.id, d.userId]));
  const byUser = new Map<string, HistoryRow[]>([...otherLocks].map(([u, rows]) => [u, [...rows]]));
  for (const h of history) {
    const u = userOf.get(h.deviceId);
    if (u) byUser.set(u, [...(byUser.get(u) ?? []), h]);
  }
  const messages: NewMessage[] = [];
  const skipped: PlanResult["skipped"] = {};
  const skip = (r: SkipReason) => {
    skipped[r] = (skipped[r] ?? 0) + 1;
  };

  for (const d of devices) {
    const hist = byDevice.get(d.id) ?? [];
    const wantsB = conditionsAudience(d, ctx.today);
    const wantsT = ctx.mode === "morning" && tripAudience(d, ctx.today);
    if (ctx.mode === "evening" ? !wantsB : !wantsT) {
      skip("nicht_dran");
      continue;
    }
    const counts = countsFor(ctx.status);
    if (hist.some((h) => h.localDate === ctx.today)) {
      skip("schon_heute");
      continue;
    }
    if (isBraked(d)) {
      skip("bremse");
      continue;
    }
    const full = wantsB && weekFull(hist, ctx.today, counts);
    const bChoice = wantsB && !full ? chooseCondition(ctx, d, hist, byUser.get(d.userId) ?? []) : null;

    if (ctx.mode === "evening") {
      if (!bChoice) {
        skip(full ? "woche_voll" : "nichts_passt");
        continue;
      }
      const spot = ctx.spots.get(bChoice.c.spotId)!;
      messages.push(message(ctx, d, bChoice.c.kind, spot, bChoice.locked, bChoice.c.data));
      if (bChoice.locked) {
        byUser.set(d.userId, [
          ...(byUser.get(d.userId) ?? []),
          { deviceId: d.id, localDate: ctx.today, kind: bChoice.c.kind, spotId: spot.id, spotLocked: true, status: ctx.status, sentAt: null, openedAt: null },
        ]);
      }
      continue;
    }

    // Morgen: T, außer heute Abend kommt voraussichtlich ein B.
    if (bChoice) {
      skip("b_heute_abend");
      continue;
    }
    if (ctx.weatherToday === "unknown") {
      skip("wetter_unbekannt");
      continue;
    }
    const t = chooseTrip(ctx, d, hist);
    if (!t) {
      skip("nichts_passt");
      continue;
    }
    messages.push(message(ctx, d, "trip", t.spot, t.locked, {}));
  }
  return { messages, skipped };
}
