// ═══════════════════════════════════════════════════════════════════════════════════════
//  Wann sich ein Spot lohnt: die Bedingungen B1 bis B4 und das Wetter für den Tipp (T).
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Reine Funktionen, ohne Netz und ohne Datenbank: Das Prüfskript (scripts/push-check.ts) füttert
// sie mit festen Reihen. Die Schwellen stehen an EINER Stelle (RULES) und werden im Probebetrieb
// geschärft (doku/MITTEILUNGEN.md, „Woran eine Bedingung erkannt wird").
//
// Zeitraum „morgen" ist 9 bis 15 Uhr Wiener Zeit. Die Reihen sind Stundenwerte, jeweils für die
// Stunde VOR dem Zeitstempel (GeoSphere). Eine Stunde zählt zum Fenster, wenn sie ganz darin liegt.

import type { HourSeries } from "./geosphere";
import { viennaWallClock } from "@/lib/vienna-day";

export type ConditionKind = "fog" | "clear" | "swim" | "snow";
export const CONDITION_KINDS: readonly ConditionKind[] = ["fog", "snow", "clear", "swim"];

/** Spot-Merkmal (spots.push_traits) → Bedingung. „drinnen" gehört nur zum Tipp bei Regen. */
export const TRAIT_KIND: Record<string, ConditionKind> = {
  nebel: "fog",
  aussicht: "clear",
  baden: "swim",
  schnee: "snow",
};
export const PUSH_TRAITS = ["nebel", "aussicht", "baden", "schnee", "drinnen"] as const;

/** Wie der Admin die Merkmale liest (Spot-Formular und „Neuer Spot"). */
export const PUSH_TRAIT_LABELS: Record<(typeof PUSH_TRAITS)[number], string> = {
  nebel: "Über dem Nebel",
  aussicht: "Aussicht",
  baden: "Baden",
  schnee: "Schnee",
  drinnen: "Bei Regen",
};

export const RULES = {
  fog: { valleySunMaxH: 1, valleyCloudMin: 80, spotSunMinH: 4, months: [10, 11, 12, 1, 2, 3] },
  clear: { sunMinH: 5, cloudMax: 20, rhMax: 55, washMm: 2, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  swim: { waterMinC: 21, airMaxMinC: 26, sunMinH: 4, months: [6, 7, 8, 9] },
  snow: { snowMinMm: 12, sunMinH: 4, months: [11, 12, 1, 2, 3, 4] },
} as const;

const HOUR = 3_600_000;

export type WindowStats = {
  hours: number;
  sunH: number;
  cloudMean: number;
  tMax: number;
  tMean: number;
  rhMean: number;
  precipMm: number;
  snowMm: number;
};

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Kennwerte der Stunden, die ganz in [from, to) liegen. hours = 0, wenn die Reihe das Fenster nicht abdeckt. */
export function windowStats(s: HourSeries, from: number, to: number): WindowStats {
  const idx: number[] = [];
  s.t.forEach((end, i) => {
    if (end - HOUR >= from && end <= to) idx.push(i);
  });
  const n = idx.length;
  const sum = (a: number[]) => idx.reduce((acc, i) => acc + a[i], 0);
  return {
    hours: n,
    sunH: round1(sum(s.sund) / 3600),
    cloudMean: n ? Math.round(sum(s.tcc) / n) : 0,
    tMax: n ? round1(Math.max(...idx.map((i) => s.t2[i]))) : 0,
    tMean: n ? round1(sum(s.t2) / n) : 0,
    rhMean: n ? Math.round(sum(s.rh) / n) : 0,
    precipMm: round1(sum(s.tp)),
    snowMm: round1(sum(s.sf)),
  };
}

/** Erste volle Stunde mit mindestens halber Sonne zwischen 7 und 15 Uhr (Wiener Stunde) oder null. */
export function firstSunHour(s: HourSeries, day: string): number | null {
  for (let h = 7; h < 15; h++) {
    const start = viennaWallClock(day, h).getTime();
    const i = s.t.indexOf(start + HOUR);
    if (i >= 0 && s.sund[i] >= 1800) return h;
  }
  return null;
}

/** Das Zeitfenster „Zieltag 9 bis 15 Uhr" in ms. */
export function dayWindow(day: string): { from: number; to: number } {
  return { from: viennaWallClock(day, 9).getTime(), to: viennaWallClock(day, 15).getTime() };
}

export type Evaluation = {
  kind: ConditionKind;
  met: boolean;
  /** Je höher, desto lohnender (Reihenfolge unter mehreren Spots derselben Art). */
  score: number;
  /** Was gemessen wurde, für den Probebetrieb und die Texte. */
  data: Record<string, number | string | null>;
  /** Warum nicht (erste verfehlte Schwelle), für den Probebetrieb. */
  reason?: string;
};

export type EvalInput = {
  kind: ConditionKind;
  /** Zieltag (Wiener Kalendertag), meist morgen. */
  day: string;
  /** Jetzt, in ms. Ab hier zählen „Neuschnee über Nacht" und „frisch gewaschen". */
  now: number;
  spot: HourSeries;
  /** Talpunkt (Altstadt), nur für den Nebel nötig. */
  valley?: HourSeries;
  /** Seetemperatur in °C, nur fürs Baden. */
  waterC?: number | null;
  /** Klare Sicht: Regen für denselben Zieltag aus dem Morgenlauf (mm). Abends fehlt der Regen vom Tag in
   *  der Vorhersage, er ist schon gefallen. Gezählt wird das Größere der beiden Läufe. */
  priorWashMm?: number;
};

function monthOf(day: string): number {
  return Number(day.slice(5, 7));
}

/** Eine Bedingung an einem Spot prüfen. Deckt die Reihe den Zieltag nicht ab: nicht erfüllt. */
export function evaluate(input: EvalInput): Evaluation {
  const { kind, day, now, spot } = input;
  const { from, to } = dayWindow(day);
  const w = windowStats(spot, from, to);
  const base = { kind, met: false, score: 0 };
  if (!(RULES[kind].months as readonly number[]).includes(monthOf(day))) {
    return { ...base, data: {}, reason: "saison" };
  }
  if (w.hours < 6) return { ...base, data: { stunden: w.hours }, reason: "keine_daten" };

  switch (kind) {
    case "fog": {
      const r = RULES.fog;
      if (!input.valley) return { ...base, data: {}, reason: "kein_tal" };
      const v = windowStats(input.valley, from, to);
      if (v.hours < 6) return { ...base, data: {}, reason: "keine_daten" };
      const data = {
        talSonneH: v.sunH,
        talWolken: v.cloudMean,
        talT: v.tMean,
        spotSonneH: w.sunH,
        spotT: w.tMean,
        abStunde: firstSunHour(spot, day),
      };
      const reason =
        v.sunH > r.valleySunMaxH ? "tal_sonnig"
        : v.cloudMean < r.valleyCloudMin ? "tal_nicht_grau"
        : w.sunH < r.spotSunMinH ? "spot_zu_wenig_sonne"
        : w.tMean <= v.tMean ? "keine_inversion"
        : undefined;
      return { kind, met: !reason, score: round1(w.sunH + (w.tMean - v.tMean) / 2), data, ...(reason ? { reason } : {}) };
    }
    case "clear": {
      const r = RULES.clear;
      const wash = windowStats(spot, now, viennaWallClock(day, 6).getTime());
      const washMm = Math.max(wash.precipMm, input.priorWashMm ?? 0);
      const data = { sonneH: w.sunH, wolken: w.cloudMean, feuchte: w.rhMean, regenVorherMm: washMm };
      const reason =
        w.sunH < r.sunMinH ? "zu_wenig_sonne"
        : w.cloudMean > r.cloudMax ? "zu_bewoelkt"
        : w.rhMean > r.rhMax ? "zu_feucht"
        : washMm < r.washMm ? "kein_regen_vorher"
        : undefined;
      return { kind, met: !reason, score: w.sunH, data, ...(reason ? { reason } : {}) };
    }
    case "swim": {
      const r = RULES.swim;
      const water = input.waterC ?? null;
      const data = { wasserC: water, luftMaxC: w.tMax, sonneH: w.sunH };
      const reason =
        water === null ? "keine_wassertemperatur"
        : water < r.waterMinC ? "wasser_zu_kalt"
        : w.tMax < r.airMaxMinC ? "luft_zu_kalt"
        : w.sunH < r.sunMinH ? "zu_wenig_sonne"
        : undefined;
      return { kind, met: !reason, score: water ?? 0, data, ...(reason ? { reason } : {}) };
    }
    case "snow": {
      const r = RULES.snow;
      const fresh = windowStats(spot, now, viennaWallClock(day, 9).getTime());
      const data = { neuschneeMm: fresh.snowMm, sonneH: w.sunH };
      const reason =
        fresh.snowMm < r.snowMinMm ? "zu_wenig_schnee"
        : w.sunH < r.sunMinH ? "zu_wenig_sonne"
        : undefined;
      return { kind, met: !reason, score: fresh.snowMm, data, ...(reason ? { reason } : {}) };
    }
  }
}

// ── Wetter für den Tipp am Reisetag ─────────────────────────────────────────────────────

export type DayWeather = "sunny" | "dryMorning" | "mixed" | "wet" | "unknown";

/** Wie wird der Tag zwischen 9 und 15 Uhr am Talpunkt? */
export function dayWeather(s: HourSeries, day: string): DayWeather {
  const { from, to } = dayWindow(day);
  const w = windowStats(s, from, to);
  if (w.hours < 6) return "unknown";
  const noon = viennaWallClock(day, 12).getTime();
  const morning = windowStats(s, from, noon);
  const afternoon = windowStats(s, noon, to);
  if (w.precipMm >= 2 || (w.sunH < 1 && w.precipMm >= 0.5)) return "wet";
  if (morning.precipMm < 0.2 && afternoon.precipMm >= 0.5) return "dryMorning";
  if (w.sunH >= 4 && w.precipMm < 0.5) return "sunny";
  return "mixed";
}
