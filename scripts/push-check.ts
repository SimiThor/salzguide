// Prüft die Server-Bausteine der Mitteilungen (src/lib/push/*, src/lib/vienna-day.ts). Aufruf:
//   npm run push:check
//
// Importiert die ECHTEN Module (Alias-Hook), baut nichts nach. Kein Netz, kein Zufall, feste Reihen.
// Geprüft wird gegen das GEWOLLTE Verhalten aus den Kopfkommentaren der Module:
//   1. vienna-day: viennaWallClock / viennaHour / viennaDayStart, auch an den Umstellungstagen
//      2026-03-29 und 2026-10-25; 18:30 Wien = 17:30Z (Winter) bzw. 16:30Z (Sommer); Stunde < 4 wirft.
//   2. conditions: windowStats, firstSunHour, dayWindow; evaluate für Nebel, Aussicht, Baden, Schnee
//      (erfüllt, je Schwelle knapp verfehlt mit richtigem `reason`, Saison, keine Daten, kein Tal,
//      keine Wassertemperatur); dayWeather (sunny, dryMorning, mixed, wet, unknown).
//   3. planner: Zielgruppen, Max. 1 je Tag, B höchstens 2 in 7 Tagen, Spot nie zweimal in 14 Tagen,
//      Selbstbremse, Pro-Wechsel für Gratis-Nutzer, Pro-Nutzer nie gesperrt, Schalter, Status,
//      gesperrte Texte ohne Namen/Slug/Bild, Streuung der Tipps, Regentag nur „drinnen“.
//   4. texts: alle Arten in allen 13 Sprachen (gesperrt und frei), Fallback Englisch, keine Gedankenstriche,
//      Längen, Seename, snowCm, cleanLake.
//   5. device-input: parseDeviceInput, validDay, parseInstallationId, parseMessageId.
//   6. apns: classify, apnsBody, apnsConfig, apnsJwt (Signatur mit eigenem Wegwerf-Schlüssel geprüft).
//   6b. Fahrplan: planTooLate, planProblem, Einmal-Tickets im Cron-Wächter, Verfall-Meldung (runSend mit Fake-fetch).
//   7. geosphere: parseGeoJson, forecastUrl, fetchForecast mit eingespeistem Fake-fetch.
//
// Sonst nicht hier geprüft: src/lib/push/run.ts und das SQL aus 0079 und 0093 (brauchen eine Datenbank). Bewiesen am 05.12.2026 auf
// einem lokalen Postgres mit allen Migrationen und 50.000 Geräten: Abfragen des Planungslaufs, push_claim mit zwei
// Läufen gleichzeitig (jede Zeile genau einmal), push_mark_sent, push_admin_summary; Versand mit dem echten apns.ts
// gegen einen nachgestellten Apple-Server. apns.ts wird hier per stripTypeScriptTypes(mode: "transform") geladen
// (echter Quelltext, `import "server-only"` gibt es nur im Next-Bau).
import { createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { dayWeather, dayWindow, evaluate, firstSunHour, RULES, windowStats, type ConditionKind } from "@/lib/push/conditions";
import { parseDeviceInput, parseInstallationId, parseMessageId, validDay } from "@/lib/push/device-input";
import { planProblem } from "@/lib/push/schedule-watch";
import { runSend } from "@/lib/push/run";
import { guardCron } from "@/lib/cron-guard";
import { FORECAST_BUDGET_MS, fetchForecast, forecastUrl, parseGeoJson, POINTS_PER_REQUEST, type HourSeries } from "@/lib/push/geosphere";
import {
  conditionSpots,
  conditionsAudience,
  HISTORY_DAYS,
  isBraked,
  LIMITS,
  plan,
  seasonOf,
  stillWanted,
  tripAudience,
  type Candidate,
  type DeviceRow,
  type HistoryRow,
  type PlanContext,
  type SpotInfo,
} from "@/lib/push/planner";
import { planTooLate, apnsExpiry, inQuietHours, maybeDelivered } from "@/lib/push/timing";
import { checkNewsTexts, cleanNewsText, displayWidth, NEWS_LANGS } from "@/lib/push/news-config";
import { areaPhrase, cleanLake, lakeName, PUSH_LANGS, pushText, snowCm, type PushKind, type TextInput } from "@/lib/push/texts";
import { shiftDay, viennaDayEnd, viennaDayStart, viennaHour, viennaWallClock } from "@/lib/vienna-day";

let fehler = 0;
let gesamt = 0;
const pruefe = (ok: boolean, was: string) => {
  gesamt++;
  console.log(`${ok ? "✓" : "✗"} ${was}`);
  if (!ok) fehler++;
};
const gleich = (ist: unknown, soll: unknown, was: string) => {
  const a = JSON.stringify(ist);
  const b = JSON.stringify(soll);
  pruefe(a === b, a === b ? was : `${was} (ist ${a}, soll ${b})`);
};
const abschnitt = (t: string) => console.log(`\n── ${t}`);
// @types/node kennt stripTypeScriptTypes (Node 22.13+) noch nicht
const stripTypeScriptTypes = (nodeModule as unknown as { stripTypeScriptTypes: (code: string, o: { mode: "transform" }) => string }).stripTypeScriptTypes;
const H = 3_600_000;
const iso = (d: Date) => d.toISOString();

// ═══ 1. vienna-day ═══════════════════════════════════════════════════════════════════════
abschnitt("1. vienna-day");
gleich(iso(viennaWallClock("2026-12-08", 18, 30)), "2026-12-08T17:30:00.000Z", "Winter: 18:30 Wien = 17:30Z");
gleich(iso(viennaWallClock("2026-07-15", 18, 30)), "2026-07-15T16:30:00.000Z", "Sommer: 18:30 Wien = 16:30Z");
gleich(iso(viennaWallClock("2026-12-08", 8, 30)), "2026-12-08T07:30:00.000Z", "Winter: 8:30 Wien = 07:30Z");
gleich(iso(viennaWallClock("2026-03-28", 18, 30)), "2026-03-28T17:30:00.000Z", "Tag vor der Sommerzeit: +1 (17:30Z)");
gleich(iso(viennaWallClock("2026-03-29", 4)), "2026-03-29T02:00:00.000Z", "Umstellung 29.03.: 4:00 Wien = 02:00Z (schon Sommerzeit)");
gleich(iso(viennaWallClock("2026-03-29", 18, 30)), "2026-03-29T16:30:00.000Z", "Umstellung 29.03.: 18:30 Wien = 16:30Z");
gleich(iso(viennaWallClock("2026-10-25", 4)), "2026-10-25T03:00:00.000Z", "Umstellung 25.10.: 4:00 Wien = 03:00Z (schon Winterzeit)");
gleich(iso(viennaWallClock("2026-10-25", 18, 30)), "2026-10-25T17:30:00.000Z", "Umstellung 25.10.: 18:30 Wien = 17:30Z");
gleich(iso(viennaWallClock("2026-10-24", 18, 30)), "2026-10-24T16:30:00.000Z", "Tag vor der Winterzeit: +2 (16:30Z)");
gleich(iso(viennaWallClock("2026-12-08", 23, 59)), "2026-12-08T22:59:00.000Z", "23:59 ist erlaubt");
for (const [h, m] of [[3, 59], [0, 0], [24, 0], [12, 60], [12, -1], [12.5, 0]] as const) {
  let warf = false;
  try {
    viennaWallClock("2026-12-08", h, m);
  } catch {
    warf = true;
  }
  pruefe(warf, `viennaWallClock(${h}:${m}) wirft`);
}
gleich(viennaHour(new Date("2026-12-08T17:30:00Z")), 18, "viennaHour Winter 17:30Z = 18");
gleich(viennaHour(new Date("2026-07-15T16:30:00Z")), 18, "viennaHour Sommer 16:30Z = 18");
gleich(viennaHour(new Date("2026-12-08T23:30:00Z")), 0, "viennaHour kurz nach Mitternacht = 0 (nicht 24)");
gleich(viennaHour(new Date("2026-03-29T00:59:00Z")), 1, "viennaHour 29.03. 00:59Z = 1 (vor dem Sprung)");
gleich(viennaHour(new Date("2026-03-29T01:00:00Z")), 3, "viennaHour 29.03. 01:00Z = 3 (nach dem Sprung, 2 Uhr gibt es nicht)");
gleich(viennaHour(new Date("2026-10-25T00:30:00Z")), 2, "viennaHour 25.10. 00:30Z = 2 (Sommerzeit)");
gleich(viennaHour(new Date("2026-10-25T01:30:00Z")), 2, "viennaHour 25.10. 01:30Z = 2 (Winterzeit, die zweite 2-Uhr-Stunde)");
gleich(viennaHour(new Date("2026-10-25T02:00:00Z")), 3, "viennaHour 25.10. 02:00Z = 3");
gleich(iso(viennaDayStart("2026-03-29")), "2026-03-28T23:00:00.000Z", "viennaDayStart 29.03. = 28.03. 23:00Z");
gleich(iso(viennaDayStart("2026-10-25")), "2026-10-24T22:00:00.000Z", "viennaDayStart 25.10. = 24.10. 22:00Z");
gleich((viennaDayEnd("2026-03-29").getTime() - viennaDayStart("2026-03-29").getTime()) / H, 23, "Tag der Sommerzeit hat 23 Stunden");
gleich((viennaDayEnd("2026-10-25").getTime() - viennaDayStart("2026-10-25").getTime()) / H, 25, "Tag der Winterzeit hat 25 Stunden");
gleich(shiftDay("2026-12-31", 1), "2027-01-01", "shiftDay über den Jahreswechsel");

// ═══ 2. conditions ═══════════════════════════════════════════════════════════════════════
abschnitt("2. conditions");
type Vals = Partial<{ sund: number; tcc: number; t2: number; rh: number; tp: number; sf: number }>;
type Spec = Vals | ((h: number, k: number) => Vals);
const DAY = "2026-12-08";
const SUMMER_DAY = "2026-07-15";
const nowFor = (day: string) => viennaWallClock(shiftDay(day, -1), 18).getTime();

/** Stundenreihe vom Zeitpunkt `now` bis 15 Uhr (Wien) des Zieltags. Zeitstempel = ENDE der Stunde.
 *  `win` gilt für Stunden ab 9 Uhr (Fenster; h = Startstunde), `night` für alles davor (k = Stunden seit now). */
function ser(day: string, win: Spec, night: Spec = {}, o: { now?: number; toHour?: number } = {}): HourSeries {
  const start = o.now ?? nowFor(day);
  const winFrom = viennaWallClock(day, 9).getTime();
  const limit = viennaWallClock(day, o.toHour ?? 15).getTime();
  const s: HourSeries = { t: [], sund: [], tcc: [], t2: [], rh: [], tp: [], sf: [] };
  let k = 0;
  for (let e = start + H; e <= limit; e += H, k++) {
    const hs = e - H;
    const spec = hs >= winFrom ? win : night;
    const v = typeof spec === "function" ? spec(9 + Math.round((hs - winFrom) / H), k) : spec;
    s.t.push(e);
    s.sund.push(v.sund ?? 0);
    s.tcc.push(v.tcc ?? 0);
    s.t2.push(v.t2 ?? 10);
    s.rh.push(v.rh ?? 50);
    s.tp.push(v.tp ?? 0);
    s.sf.push(v.sf ?? 0);
  }
  return s;
}
const ev = (kind: ConditionKind, spot: HourSeries, o: { day?: string; valley?: HourSeries; waterC?: number | null; priorWashMm?: number } = {}) => {
  const day = o.day ?? DAY;
  return evaluate({ kind, day, now: nowFor(day), spot, valley: o.valley, waterC: o.waterC, priorWashMm: o.priorWashMm });
};
const sunFor = (hours: number) => (hours * 3600) / 6; // Sekunden je Fensterstunde für `hours` Stunden Sonne

// dayWindow / windowStats
gleich([iso(new Date(dayWindow("2026-12-08").from)), iso(new Date(dayWindow("2026-12-08").to))],
  ["2026-12-08T08:00:00.000Z", "2026-12-08T14:00:00.000Z"], "dayWindow Winter: 9 bis 15 Uhr = 08:00Z bis 14:00Z");
gleich([iso(new Date(dayWindow("2026-07-15").from)), iso(new Date(dayWindow("2026-07-15").to))],
  ["2026-07-15T07:00:00.000Z", "2026-07-15T13:00:00.000Z"], "dayWindow Sommer: 07:00Z bis 13:00Z");
{
  const w = dayWindow(DAY);
  const s = ser(DAY, { sund: 1800, tcc: 40, t2: 6, rh: 60, tp: 0.5, sf: 0.25 });
  const st = windowStats(s, w.from, w.to);
  gleich(st, { hours: 6, sunH: 3, cloudMean: 40, tMax: 6, tMean: 6, rhMean: 60, precipMm: 3, snowMm: 1.5 }, "windowStats: sechs Stunden, Summen und Mittel");
  const part = windowStats(ser(DAY, {}, {}, { toHour: 12 }), w.from, w.to);
  gleich(part.hours, 3, "windowStats: Reihe endet um 12 Uhr, nur 3 Stunden im Fenster");
  const leer = windowStats(ser(DAY, {}), w.to + 10 * H, w.to + 20 * H);
  gleich([leer.hours, leer.tMax, leer.cloudMean], [0, 0, 0], "windowStats: leeres Fenster = 0 Stunden, keine NaN/Infinity");
  // Eine Stunde zählt nur, wenn sie GANZ im Fenster liegt (Zeitstempel = Ende der Stunde)
  const halb = windowStats(ser(DAY, {}), w.from + H / 2, w.to);
  gleich(halb.hours, 5, "windowStats: angebrochene Stunde am Fensteranfang zählt nicht");
  const sommer = dayWindow("2026-03-29");
  gleich(windowStats(ser("2026-03-29", {}), sommer.from, sommer.to).hours, 6, "windowStats am Umstellungstag 29.03.: ebenfalls 6 Stunden");
}

// firstSunHour
{
  const f = (fn: (h: number) => number) => firstSunHour(ser(DAY, (h) => ({ sund: fn(h) })), DAY);
  gleich(f((h) => (h >= 11 ? 3600 : 0)), 11, "firstSunHour: Sonne ab 11 -> 11");
  gleich(f((h) => (h === 10 ? 1800 : h > 10 ? 3600 : 1799)), 10, "firstSunHour: genau 1800 s zählt, 1799 s nicht");
  gleich(f(() => 1799), null, "firstSunHour: nie halbe Sonne -> null");
  gleich(f(() => 3600), 9, "firstSunHour: Reihe hat erst ab 9 Uhr Daten -> 9");
  const vorher = ser(DAY, { sund: 0 }, (_h, k) => ({ sund: k >= 14 ? 3600 : 0 }));
  gleich(firstSunHour(vorher, DAY), 8, "firstSunHour: Sonne schon vor 9 Uhr (ab 8) -> 8");
}

// Nebel
{
  const valleyOk = ser(DAY, { sund: 0, tcc: 90, t2: 0 });
  const spotOk = ser(DAY, { sund: 3600, tcc: 10, t2: 5 });
  const r = ev("fog", spotOk, { valley: valleyOk });
  pruefe(r.met && r.reason === undefined, "fog: Tal grau, Spot sonnig und wärmer -> erfüllt");
  gleich([r.data.talSonneH, r.data.spotSonneH, r.data.abStunde], [0, 6, 9], "fog: Messwerte (Tal-/Spot-Sonne, ab 9 Uhr)");
  pruefe(r.score > 0, "fog: Wertung positiv");
  gleich(ev("fog", spotOk, { valley: ser(DAY, { sund: 1000, tcc: 90, t2: 0 }) }).reason, "tal_sonnig", "fog: Tal 1,7 h Sonne -> tal_sonnig");
  gleich(ev("fog", spotOk, { valley: ser(DAY, { sund: 600, tcc: 90, t2: 0 }) }).met, true, "fog: Tal genau 1,0 h Sonne ist noch erfüllt");
  gleich(ev("fog", spotOk, { valley: ser(DAY, { sund: 0, tcc: 79, t2: 0 }) }).reason, "tal_nicht_grau", "fog: Tal 79 % Wolken -> tal_nicht_grau");
  gleich(ev("fog", spotOk, { valley: ser(DAY, { sund: 0, tcc: 80, t2: 0 }) }).met, true, "fog: Tal genau 80 % Wolken ist erfüllt");
  gleich(ev("fog", ser(DAY, { sund: 2340, t2: 5 }), { valley: valleyOk }).reason, "spot_zu_wenig_sonne", "fog: Spot 3,9 h Sonne -> spot_zu_wenig_sonne");
  gleich(ev("fog", ser(DAY, { sund: sunFor(4), t2: 5 }), { valley: valleyOk }).met, true, "fog: Spot genau 4,0 h Sonne ist erfüllt");
  gleich(ev("fog", ser(DAY, { sund: 3600, t2: 0 }), { valley: valleyOk }).reason, "keine_inversion", "fog: Spot nicht wärmer als Tal -> keine_inversion");
  gleich(ev("fog", spotOk).reason, "kein_tal", "fog: ohne Talpunkt -> kein_tal");
  gleich(ev("fog", spotOk, { valley: ser(DAY, {}, {}, { toHour: 12 }) }).reason, "keine_daten", "fog: Tal-Reihe deckt 9 bis 15 nicht ab -> keine_daten");
  gleich(ev("fog", ser(DAY, {}, {}, { toHour: 12 }), { valley: valleyOk }).reason, "keine_daten", "fog: Spot-Reihe deckt 9 bis 15 nicht ab -> keine_daten");
  gleich(ev("fog", spotOk, { valley: valleyOk, day: SUMMER_DAY }).reason, "saison", "fog: im Juli -> saison");
  gleich(ev("fog", ser(SUMMER_DAY, { sund: 3600, t2: 5 }), { valley: ser(SUMMER_DAY, { tcc: 90, t2: 0 }), day: SUMMER_DAY }).met, false, "fog: im Juli nie erfüllt");
  const okTag = (day: string) => ev("fog", ser(day, { sund: 3600, tcc: 10, t2: 5 }), { valley: ser(day, { sund: 0, tcc: 90, t2: 0 }), day });
  gleich(okTag("2026-10-01").met, true, "fog: Oktober ist Saison");
  gleich(okTag("2026-09-30").reason, "saison", "fog: September ist keine Saison");
}

// Aussicht
{
  const night = { tp: 0.5 };
  const ok = ser(DAY, { sund: 3600, tcc: 10, rh: 40 }, night);
  const r = ev("clear", ok);
  pruefe(r.met && r.reason === undefined, "clear: 6 h Sonne, 10 % Wolken, 40 % Feuchte, 6 mm Regen vorher -> erfüllt");
  gleich(r.data, { sonneH: 6, wolken: 10, feuchte: 40, regenVorherMm: 6 }, "clear: Messwerte");
  gleich(ev("clear", ser(DAY, { sund: 2880, tcc: 10, rh: 40 }, night)).reason, "zu_wenig_sonne", "clear: 4,8 h Sonne -> zu_wenig_sonne");
  gleich(ev("clear", ser(DAY, { sund: sunFor(5), tcc: 20, rh: 55 }, night)).met, true, "clear: genau 5 h / 20 % / 55 % ist erfüllt");
  gleich(ev("clear", ser(DAY, { sund: 3600, tcc: 21, rh: 40 }, night)).reason, "zu_bewoelkt", "clear: 21 % Wolken -> zu_bewoelkt");
  gleich(ev("clear", ser(DAY, { sund: 3600, tcc: 10, rh: 56 }, night)).reason, "zu_feucht", "clear: 56 % Feuchte -> zu_feucht");
  gleich(ev("clear", ser(DAY, { sund: 3600, tcc: 10, rh: 40 }, { tp: 0.15 })).reason, "kein_regen_vorher", "clear: nur 1,8 mm Regen vorher -> kein_regen_vorher");
  gleich(ev("clear", ser(DAY, { sund: 3600, tcc: 10, rh: 40 }, (_h, k) => ({ tp: k === 0 ? 2 : 0 }))).met, true, "clear: genau 2,0 mm Regen vorher ist erfüllt");
  gleich(ev("clear", ser(DAY, { sund: 3600, tcc: 10, rh: 40, tp: 0 }, (h, k) => ({ tp: k >= 12 ? 5 : 0 }))).reason, "kein_regen_vorher", "clear: Regen erst nach 6 Uhr zählt nicht als Waschen");
  {
    const dry = ser(DAY, { sund: 3600, tcc: 10, rh: 40 }, { tp: 0 });
    const r = ev("clear", dry, { priorWashMm: 6.5 });
    gleich([r.met, r.data.regenVorherMm], [true, 6.5], "clear abends: Regen vom Tag aus dem Morgenlauf zählt (Front ist durch, abends 0 mm)");
    gleich(ev("clear", dry, { priorWashMm: 1 }).reason, "kein_regen_vorher", "clear abends: Morgenlauf 1 mm reicht nicht");
    gleich(ev("clear", ser(DAY, { sund: 3600, tcc: 10, rh: 40 }, (_h, k) => ({ tp: k === 0 ? 3 : 0 })), { priorWashMm: 1 }).data.regenVorherMm, 3, "clear: das Größere aus Morgen- und Abendlauf zählt");
  }
  gleich(ev("clear", ser(DAY, {}, night, { toHour: 12 })).reason, "keine_daten", "clear: Reihe deckt 9 bis 15 nicht ab -> keine_daten");
  gleich(ev("clear", ser(DAY, {}, night, { now: viennaWallClock(DAY, 11).getTime() })).reason, "keine_daten", "clear: Reihe beginnt erst um 11 Uhr -> keine_daten");
  gleich(RULES.clear.months.length, 12, "clear: ganzjährig (kein Saisonfall möglich)");
}

// Baden
{
  const air = { sund: 3600, t2: 28 };
  const ok = ser(SUMMER_DAY, air);
  const r = ev("swim", ok, { day: SUMMER_DAY, waterC: 22 });
  pruefe(r.met && r.reason === undefined, "swim: 22 °C Wasser, 28 °C Luft, 6 h Sonne -> erfüllt");
  gleich(r.data, { wasserC: 22, luftMaxC: 28, sonneH: 6 }, "swim: Messwerte");
  gleich(r.score, 22, "swim: Wertung = Wassertemperatur");
  gleich(ev("swim", ok, { day: SUMMER_DAY, waterC: 20.9 }).reason, "wasser_zu_kalt", "swim: 20,9 °C Wasser -> wasser_zu_kalt");
  gleich(ev("swim", ok, { day: SUMMER_DAY, waterC: 21 }).met, true, "swim: genau 21 °C Wasser ist erfüllt");
  gleich(ev("swim", ser(SUMMER_DAY, { sund: 3600, t2: 25.9 }), { day: SUMMER_DAY, waterC: 22 }).reason, "luft_zu_kalt", "swim: 25,9 °C Luft -> luft_zu_kalt");
  gleich(ev("swim", ser(SUMMER_DAY, { sund: 3600, t2: 26 }), { day: SUMMER_DAY, waterC: 22 }).met, true, "swim: genau 26 °C Luft ist erfüllt");
  gleich(ev("swim", ser(SUMMER_DAY, { sund: 2340, t2: 28 }), { day: SUMMER_DAY, waterC: 22 }).reason, "zu_wenig_sonne", "swim: 3,9 h Sonne -> zu_wenig_sonne");
  gleich(ev("swim", ok, { day: SUMMER_DAY, waterC: null }).reason, "keine_wassertemperatur", "swim: Wasser null -> keine_wassertemperatur");
  gleich(ev("swim", ok, { day: SUMMER_DAY }).reason, "keine_wassertemperatur", "swim: Wasser fehlt -> keine_wassertemperatur");
  gleich(ev("swim", ser(SUMMER_DAY, {}, {}, { toHour: 12 }), { day: SUMMER_DAY, waterC: 22 }).reason, "keine_daten", "swim: Reihe deckt 9 bis 15 nicht ab -> keine_daten");
  gleich(ev("swim", ser(DAY, air), { waterC: 22 }).reason, "saison", "swim: im Dezember -> saison");
  gleich(ev("swim", ser("2026-05-31", air), { day: "2026-05-31", waterC: 22 }).reason, "saison", "swim: 31. Mai -> saison");
  gleich(ev("swim", ser("2026-09-30", air), { day: "2026-09-30", waterC: 22 }).met, true, "swim: 30. September ist Saison");
}

// Schnee
{
  const w = { sund: 3600 };
  const fresh = (mm: number) => (_h: number, k: number): Vals => ({ sf: k === 0 ? mm : 0 });
  const r = ev("snow", ser(DAY, w, fresh(15)));
  pruefe(r.met && r.reason === undefined, "snow: 15 mm Neuschnee, 6 h Sonne -> erfüllt");
  gleich(r.data, { neuschneeMm: 15, sonneH: 6 }, "snow: Messwerte");
  gleich(r.score, 15, "snow: Wertung = Neuschnee");
  gleich(ev("snow", ser(DAY, w, fresh(11.9))).reason, "zu_wenig_schnee", "snow: 11,9 mm -> zu_wenig_schnee");
  gleich(ev("snow", ser(DAY, w, fresh(12))).met, true, "snow: genau 12 mm ist erfüllt");
  gleich(ev("snow", ser(DAY, { sund: 2340 }, fresh(15))).reason, "zu_wenig_sonne", "snow: 3,9 h Sonne -> zu_wenig_sonne");
  gleich(ev("snow", ser(DAY, w, fresh(15)), { day: SUMMER_DAY }).reason, "saison", "snow: im Juli -> saison");
  gleich(ev("snow", ser(DAY, {}, fresh(15), { toHour: 12 })).reason, "keine_daten", "snow: Reihe deckt 9 bis 15 nicht ab -> keine_daten");
  gleich(ev("snow", ser("2026-05-01", w, fresh(15)), { day: "2026-05-01" }).reason, "saison", "snow: Mai -> saison");
  gleich(ev("snow", ser("2026-04-30", w, fresh(15)), { day: "2026-04-30" }).met, true, "snow: 30. April ist Saison");
  // Schnee in der Fenster-Zeit (ab 9 Uhr) zählt nicht als „über Nacht“
  gleich(ev("snow", ser(DAY, { sund: 3600, sf: 5 }, {})).reason, "zu_wenig_schnee", "snow: Schneefall erst ab 9 Uhr zählt nicht als Neuschnee");
}

// Wetter am Reisetag
{
  const dw = (win: Spec, o: { toHour?: number } = {}) => dayWeather(ser(DAY, win, {}, { now: viennaWallClock(DAY, 9).getTime(), ...o }), DAY);
  gleich(dw({ sund: 3600 }), "sunny", "dayWeather: 6 h Sonne, trocken -> sunny");
  gleich(dw({ sund: sunFor(4), tp: 0 }), "sunny", "dayWeather: genau 4 h Sonne -> sunny");
  gleich(dw({ sund: 3600, tp: 0.4 / 6 }), "sunny", "dayWeather: 0,4 mm Regen ist noch sunny");
  gleich(dw((h) => ({ sund: h < 12 ? 3600 : 0, tp: h >= 12 ? 0.2 : 0 })), "dryMorning", "dayWeather: Vormittag trocken, Nachmittag 0,6 mm -> dryMorning");
  gleich(dw((h) => ({ sund: 3600, tp: h === 12 ? 0.5 : 0 })), "dryMorning", "dayWeather: Nachmittag genau 0,5 mm -> dryMorning");
  gleich(dw((h) => ({ sund: 3600, tp: h === 9 ? 0.5 : 0 })), "mixed", "dayWeather: Regen schon am Vormittag, kaum Rest -> mixed");
  gleich(dw({ sund: 3600, tp: 0.4 }), "wet", "dayWeather: 2,4 mm -> wet");
  gleich(dw((h) => ({ sund: 3600, tp: h === 9 ? 2 : 0 })), "wet", "dayWeather: genau 2,0 mm -> wet");
  gleich(dw({ sund: 0, tp: 0.1 }), "wet", "dayWeather: keine Sonne und 0,6 mm -> wet");
  gleich(dw({ sund: 1800 }), "mixed", "dayWeather: 3 h Sonne, trocken -> mixed");
  gleich(dw({ sund: 0 }), "mixed", "dayWeather: grau, aber trocken -> mixed");
  gleich(dw({ sund: 3600 }, { toHour: 12 }), "unknown", "dayWeather: nur 3 Stunden Daten -> unknown");
  gleich(dayWeather({ t: [], sund: [], tcc: [], t2: [], rh: [], tp: [], sf: [] }, DAY), "unknown", "dayWeather: leere Reihe -> unknown");
}

// ═══ 3. planner ══════════════════════════════════════════════════════════════════════════
abschnitt("3. planner");
const D = "2026-12-08";
const T = shiftDay(D, 1);
const LAST_SEEN = Date.parse("2026-12-01T00:00:00Z");
const AFTER = new Date("2026-12-08T17:30:00Z");

const spot = (id: string, o: Partial<SpotInfo> = {}): SpotInfo => ({
  id,
  slug: `slug-${id}`,
  isPro: false,
  area: "St. Gilgen",
  lakeName: null,
  traits: [],
  seasons: ["winter", "summer"],
  titles: { de: `Spot ${id}`, en: `Spot ${id} EN` },
  image: `https://img.example/${id}.jpg`,
  ...o,
});

// Wetter-Tipps nur in der Jahreszeit des Spots (10.12.2026: Sommerwanderung sonst als Nebel-Tipp im Dezember).
{
  const liste = [
    spot("sommer-nebel", { traits: ["nebel"], seasons: ["summer"] }),
    spot("winter-nebel", { traits: ["nebel"], seasons: ["winter"] }),
    spot("beides", { traits: ["aussicht"] }),
    spot("nur-drinnen", { traits: ["drinnen"] }),
    spot("ohne", {}),
  ];
  gleich(conditionSpots(liste, "2026-12-11").map((s) => s.id), ["winter-nebel", "beides"], "conditionSpots Dezember: nur Winter-Spots mit Wetter-Merkmal");
  gleich(conditionSpots(liste, "2026-07-11").map((s) => s.id), ["sommer-nebel", "beides"], "conditionSpots Juli: nur Sommer-Spots mit Wetter-Merkmal");
}
const dev = (id: string, o: Partial<DeviceRow> = {}): DeviceRow => ({
  id,
  userId: `u-${id}`,
  lang: "de",
  isLocal: true,
  tripFrom: null,
  tripUntil: null,
  wantsConditions: true,
  wantsTrip: true,
  wantsNews: false,
  lastSeenAt: LAST_SEEN,
  unopenedStreak: 0,
  ...o,
});
const guest = (id: string, from = D, until = shiftDay(D, 3), o: Partial<DeviceRow> = {}) =>
  dev(id, { isLocal: false, tripFrom: from, tripUntil: until, ...o });
const his = (deviceId: string, localDate: string, o: Partial<HistoryRow> = {}): HistoryRow => ({
  deviceId,
  localDate,
  kind: "fog",
  spotId: "alt",
  spotLocked: false,
  status: "sent",
  sentAt: Date.parse(`${localDate}T17:30:00Z`),
  openedAt: null,
  ...o,
});
const cand = (kind: ConditionKind, spotId: string, score = 5, data: Candidate["data"] = {}): Candidate => ({ kind, spotId, score, data });
const mkctx = (o: Partial<PlanContext> & { spotList?: SpotInfo[] } = {}): PlanContext => {
  const { spotList, ...rest } = o;
  return {
    mode: "evening",
    today: D,
    sendAfter: AFTER,
    status: "planned",
    spots: new Map((spotList ?? [spot("s1")]).map((s) => [s.id, s])),
    candidates: [cand("fog", "s1", 5, { abStunde: 10 })],
    weatherToday: "sunny",
    proUsers: new Set(),
    lockedTeasers: false,
    ...rest,
  };
};

// seasonOf, Zielgruppen
gleich([seasonOf("2026-04-30"), seasonOf("2026-05-01"), seasonOf("2026-10-31"), seasonOf("2026-11-01")], ["winter", "summer", "summer", "winter"], "seasonOf: Mai bis Oktober Sommer, sonst Winter");
gleich(LIMITS, { conditionsPerWeek: 2, spotRepeatDays: 14, spotRepeatDaysLocal: 30, brakeUnopened: 3, lockedEveryDays: 7 }, "LIMITS: 2 B pro Woche, 14 Tage Spot-Sperre (Locals 30), Bremse bei 3, 1 Geheimtipp in 7 Tagen");
pruefe(conditionsAudience(dev("a"), D), "Zielgruppe B: Local ja");
pruefe(!conditionsAudience(dev("a", { wantsConditions: false }), D), "Zielgruppe B: Local mit Schalter aus nein");
pruefe(conditionsAudience(guest("g", T, T), D), "Zielgruppe B: Gast, morgen ist Anreisetag -> ja (Vorabend)");
pruefe(conditionsAudience(guest("g", D, T), D), "Zielgruppe B: Gast mitten in der Reise -> ja");
pruefe(!conditionsAudience(guest("g", shiftDay(D, 2), shiftDay(D, 4)), D), "Zielgruppe B: Gast, Reise erst übermorgen -> nein");
pruefe(!conditionsAudience(guest("g", shiftDay(D, -3), D), D), "Zielgruppe B: Gast, letzter Reisetag ist heute (morgen vorbei) -> nein");
pruefe(!conditionsAudience(guest("g", null as unknown as string, null as unknown as string), D), "Zielgruppe B: Gast ohne Reisetage -> nein");
pruefe(tripAudience(guest("g", D, D), D), "Zielgruppe T: Gast am ersten und letzten Reisetag -> ja");
pruefe(!tripAudience(guest("g", T, T), D), "Zielgruppe T: Reise beginnt erst morgen -> nein");
pruefe(!tripAudience(dev("a", { tripFrom: D, tripUntil: T }), D), "Zielgruppe T: Local nie");
pruefe(!tripAudience(guest("g", D, T, { wantsTrip: false }), D), "Zielgruppe T: Schalter aus -> nein");
pruefe(!tripAudience(guest("g", shiftDay(D, -5), shiftDay(D, -1)), D), "Zielgruppe T: Reise gestern zu Ende -> nein");

// Beim Senden gilt der Stand JETZT: nach dem Planen ausgeschaltet, auf Gast gewechselt, Reise geändert = nicht senden.
pruefe(stillWanted("fog", D, dev("a")), "Senden B: Local, Schalter an -> ja");
pruefe(!stillWanted("fog", D, dev("a", { wantsConditions: false })), "Senden B: nach dem Planen ausgeschaltet -> nein");
pruefe(!stillWanted("clear", D, dev("a", { isLocal: false })), "Senden B: von Local auf Gast ohne Reise gewechselt -> nein");
pruefe(!stillWanted("snow", D, guest("g", shiftDay(D, 3), shiftDay(D, 5))), "Senden B: Reise verschoben -> nein");
pruefe(stillWanted("trip", D, guest("g", D, T)), "Senden T: Gast am Reisetag -> ja");
pruefe(!stillWanted("trip", D, guest("g", D, T, { wantsTrip: false })), "Senden T: Tipps ausgeschaltet -> nein");
pruefe(stillWanted("news", D, dev("n", { wantsNews: true, wantsConditions: false, isLocal: false })), "Senden Neuigkeit: nur der Schalter zählt (Zielgruppe prüfte das Verteilen)");
pruefe(!stillWanted("news", D, dev("n", { wantsNews: false })), "Senden Neuigkeit: Schalter aus -> nein");
pruefe(!stillWanted("trip", D, guest("g", null as unknown as string, null as unknown as string)), "Senden T: Reisetage gelöscht -> nein");
pruefe(!stillWanted("trip", D, dev("a", { tripFrom: D, tripUntil: T })), "Senden T: auf Local gewechselt -> nein");

// Zeiten: Ruhezeit, Ablauf bei Apple höchstens 2 h nach der ursprünglichen Sendezeit, nie nach 21 Uhr.
pruefe(inQuietHours(viennaWallClock(D, 21)) && inQuietHours(new Date(viennaWallClock(D, 8).getTime() - 60_000)), "Ruhezeit: 21:00 und 7:59 -> ja");
pruefe(!inQuietHours(viennaWallClock(D, 8)) && !inQuietHours(viennaWallClock(D, 20, 59)), "Ruhezeit: 8:00 und 20:59 -> nein");
gleich(apnsExpiry("trip", D), viennaWallClock(D, 10, 30).getTime(), "Ablauf Tipp 8:30 -> 10:30");
gleich(apnsExpiry("fog", D), viennaWallClock(D, 20, 30).getTime(), "Ablauf B 18:30 -> 20:30 (vor 21 Uhr)");
gleich(apnsExpiry("news", D, viennaWallClock(D, 10, 0).getTime()), viennaWallClock(D, 12, 0).getTime(), "Ablauf Neuigkeit verteilt 10:00 -> 12:00");
gleich(apnsExpiry("news", D, viennaWallClock(D, 19, 30).getTime()), viennaWallClock(D, 21, 0).getTime(), "Ablauf Neuigkeit 19:30 -> 21:00 (nie in die Ruhezeit)");
gleich(apnsExpiry("fog", "2026-03-29"), viennaWallClock("2026-03-29", 20, 30).getTime(), "Ablauf B am Umstellungstag in Wiener Zeit");
gleich([maybeDelivered("stuck_sending"), maybeDelivered("unclear:timeout"), maybeDelivered("BadTopic"), maybeDelivered(null)], [true, true, false, false], "Vielleicht zugestellt zählt wie gesendet");

// Abend: Locals und Gäste
{
  const r = plan(mkctx(), [dev("a"), guest("g1", T, shiftDay(T, 2)), guest("g2", shiftDay(D, 2), shiftDay(D, 4)), guest("g3", null as unknown as string, null as unknown as string), dev("w", { wantsConditions: false })], []);
  gleich(r.messages.map((m) => m.device_id).sort(), ["a", "g1"], "Abend: Local und Gast mit morgen im Reisezeitraum bekommen B, sonst niemand");
  gleich(r.skipped.nicht_dran, 3, "Abend: drei Geräte nicht dran (Gast später, Gast ohne Datum, Schalter aus)");
  const m = r.messages.find((x) => x.device_id === "a")!;
  gleich([m.kind, m.spot_id, m.spot_locked, m.local_date, m.send_after, m.status], ["fog", "s1", false, D, AFTER.toISOString(), "planned"], "Abend: Nachricht für Local (Art, Spot, Datum, send_after, Status)");
  gleich(m.payload, { k: "fog", id: "s1", s: "slug-s1", img: "https://img.example/s1.jpg", lvl: "active" }, "Abend: B ist aktiv, Payload mit Slug und Bild");
  pruefe(m.title.length > 0 && m.body.includes("Spot s1"), "Abend: Text nennt den Spot (frei)");
  const r2 = plan(mkctx({ mode: "morning" }), [dev("a")], []);
  gleich(r2.messages.length, 0, "Morgen: Local bekommt nie T");
}

// Status trocken/geplant, send_after
{
  const dry = plan(mkctx({ status: "dry", sendAfter: new Date("2026-12-08T17:31:02.000Z") }), [dev("a")], []);
  gleich([dry.messages[0].status, dry.messages[0].send_after], ["dry", "2026-12-08T17:31:02.000Z"], "Status dry und send_after werden aus dem Kontext übernommen");
  gleich(plan(mkctx({ status: "planned" }), [dev("a")], []).messages[0].status, "planned", "Status planned wird übernommen");
}

// Morgen: Tipp
{
  const ctx = mkctx({ mode: "morning", candidates: [], weatherToday: "sunny", spotList: [spot("t1")] });
  const r = plan(ctx, [guest("g", D, shiftDay(D, 2)), guest("later", T, shiftDay(T, 2)), guest("past", shiftDay(D, -4), shiftDay(D, -1)), guest("nodate", null as unknown as string, null as unknown as string)], []);
  gleich(r.messages.map((m) => m.device_id), ["g"], "Morgen: T nur für Gäste an einem Reisetag");
  const m = r.messages[0];
  gleich([m.kind, m.spot_id, m.local_date, m.send_after], ["trip", "t1", D, AFTER.toISOString()], "Morgen: T-Nachricht (Art, Spot, local_date = heute)");
  gleich(m.payload.lvl, "passive", "Morgen: T ist leise (passive)");
  gleich(m.payload.k, "trip", "Morgen: Payload-Art trip");
  pruefe(m.title.includes("Spot t1"), "Morgen: Tipp-Titel nennt den Spot");
  gleich(plan({ ...ctx, mode: "morning" }, [guest("g", D, D)], []).messages.length, 1, "Morgen: Reise nur heute (Anreise und Abreise) -> T");
  gleich(plan({ ...ctx, weatherToday: "unknown" }, [guest("g")], []).skipped.wetter_unbekannt, 1, "Morgen: Wetter unbekannt -> kein T (wetter_unbekannt)");
}

// Morgen: T entfällt, wenn heute Abend ein B kommt
{
  const ctx = mkctx({ mode: "morning", spotList: [spot("s1"), spot("t1")], candidates: [cand("fog", "s1")] });
  const r = plan(ctx, [guest("g", D, shiftDay(D, 3))], []);
  gleich([r.messages.length, r.skipped.b_heute_abend], [0, 1], "Morgen: B für heute Abend wahrscheinlich -> T entfällt (b_heute_abend)");
  const voll = [his("g", shiftDay(D, -1), { kind: "clear" }), his("g", shiftDay(D, -3), { kind: "snow" })];
  gleich(plan(ctx, [guest("g", D, shiftDay(D, 3))], voll).messages.map((m) => m.kind), ["trip"], "Morgen: Woche voll (B heute Abend unmöglich) -> T kommt doch");
  const gleichSpot = mkctx({ mode: "morning", spotList: [spot("s1")], candidates: [cand("fog", "s1")] });
  gleich(plan(gleichSpot, [guest("g", D, shiftDay(D, 3))], [his("g", shiftDay(D, -5), { spotId: "s1" })]).skipped.nichts_passt, 1, "Morgen: B-Spot und T-Spot gesperrt (14 Tage) -> nichts_passt");
  gleich(plan(ctx, [guest("g", D, D)], []).messages.map((m) => m.kind), ["trip"], "Morgen: Gast, dessen Reise heute endet, bekommt kein B morgen -> T bleibt");
  gleich(plan(ctx, [guest("g", D, shiftDay(D, 3), { wantsConditions: false })], []).messages.map((m) => m.kind), ["trip"], "Morgen: wantsConditions aus -> T trotz B-Kandidaten");
  gleich(plan(ctx, [guest("g", D, shiftDay(D, 3), { wantsTrip: false })], []).messages.length, 0, "Morgen: wantsTrip aus -> nichts (auch kein B am Morgen)");
}

// Schalter am Abend
{
  const ctx = mkctx({ spotList: [spot("s1")] });
  gleich(plan(ctx, [dev("a", { wantsConditions: false })], []).messages.length, 0, "Abend: wantsConditions aus -> nichts");
  gleich(plan(ctx, [dev("a", { wantsTrip: false })], []).messages.length, 1, "Abend: wantsTrip aus ändert das B nicht");
}

// Höchstens eine je Tag
{
  const e = mkctx();
  for (const status of ["sent", "planned", "failed", "skipped", "dry"] as const) {
    const r = plan(e, [dev("a")], [his("a", D, { status, kind: "trip", spotId: "x" })]);
    gleich([r.messages.length, r.skipped.schon_heute], [0, 1], `Max. eine je Tag: Verlaufszeile von heute (${status}) -> schon_heute`);
  }
  const m = plan(mkctx({ mode: "morning", candidates: [], spotList: [spot("t1")] }), [guest("g")], [his("g", D, { kind: "fog", spotId: "x" })]);
  gleich([m.messages.length, m.skipped.schon_heute], [0, 1], "Max. eine je Tag: auch morgens (Zeile von heute) -> schon_heute");
  gleich(plan(e, [dev("a")], [his("a", shiftDay(D, -1), { kind: "trip", spotId: "x" })]).messages.length, 1, "Max. eine je Tag: Zeile von gestern blockiert nicht");
  gleich(plan(e, [dev("a"), dev("b")], [his("a", D, { spotId: "x" })]).messages.map((x) => x.device_id), ["b"], "Max. eine je Tag: gilt je Gerät");
}

// B höchstens 2 in 7 Tagen
{
  const ctx = mkctx();
  const bRow = (d: number, o: Partial<HistoryRow> = {}) => his("a", shiftDay(D, -d), { spotId: `x${d}`, ...o });
  gleich(plan(ctx, [dev("a")], [bRow(1)]).messages.length, 1, "Woche: ein B in 7 Tagen -> das zweite geht");
  const voll = plan(ctx, [dev("a")], [bRow(1), bRow(3)]);
  gleich([voll.messages.length, voll.skipped.woche_voll], [0, 1], "Woche: zwei B in 7 Tagen -> woche_voll");
  gleich(plan(ctx, [dev("a")], [bRow(6), bRow(2)]).messages.length, 0, "Woche: Zeilen vor 6 und 2 Tagen zählen beide (Fenster D-6 bis D)");
  gleich(plan(ctx, [dev("a")], [bRow(7), bRow(3)]).messages.length, 1, "Woche: Zeile vor 7 Tagen ist draußen");
  gleich(plan(ctx, [dev("a")], [bRow(1, { status: "failed" }), bRow(2, { status: "skipped" })]).messages.length, 1, "Woche: failed/skipped zählen nicht");
  gleich(plan(ctx, [dev("a")], [bRow(1, { status: "dry" }), bRow(2, { status: "planned" })]).messages.length, 1, "Woche scharf: Probezeilen (dry) zählen nicht, planned zählt");
  gleich(plan(mkctx({ status: "dry" }), [dev("a")], [bRow(1, { status: "dry" }), bRow(2, { status: "planned" })]).messages.length, 0, "Woche Probebetrieb: dry und planned zählen mit");
  gleich(plan(ctx, [dev("a")], [his("a", shiftDay(D, -3), { kind: "fog", spotId: "s1", status: "dry" })]).messages[0]?.spot_id, "s1", "Spot-Sperre scharf: Probezeile sperrt den Spot nicht");
  gleich(plan(ctx, [dev("a")], [bRow(1, { kind: "trip" }), bRow(2, { kind: "trip" })]).messages.length, 1, "Woche: Tipps (T) zählen nicht zur B-Grenze");
}

// Ein Spot nie zweimal in 14 Tagen
{
  const ctx = mkctx();
  const r = (d: number, o: Partial<HistoryRow> = {}) => plan(ctx, [dev("a")], [his("a", shiftDay(D, -d), { kind: "trip", spotId: "s1", ...o })]);
  gleich([r(1).messages.length, r(1).skipped.nichts_passt], [0, 1], "Spot-Sperre: gestern gesendet -> gesperrt");
  gleich(r(13).messages.length, 0, "Spot-Sperre: vor 13 Tagen -> noch gesperrt (14. Tag)");
  const gast = (d: number) => plan(ctx, [guest("a")], [his("a", shiftDay(D, -d), { kind: "trip", spotId: "s1" })]).messages.length;
  gleich([gast(13), gast(14)], [0, 1], "Spot-Sperre Gäste: vor 13 Tagen gesperrt, am 15. Tag wieder erlaubt");
  gleich(r(1, { status: "failed" }).messages.length, 1, "Spot-Sperre: fehlgeschlagene Zeile sperrt nicht");
  gleich(r(5, { kind: "fog" }).messages.length, 0, "Spot-Sperre: auch ein B-Spot vor 5 Tagen sperrt");
  const zwei = mkctx({ spotList: [spot("s1"), spot("s2")], candidates: [cand("fog", "s1", 9), cand("fog", "s2", 1)] });
  gleich(plan(zwei, [dev("a")], [his("a", shiftDay(D, -3), { kind: "trip", spotId: "s1" })]).messages[0]?.spot_id, "s2", "Spot-Sperre: gesperrter bester Spot -> nächster Kandidat");
  gleich(plan(zwei, [dev("a")], []).messages[0]?.spot_id, "s1", "Kandidaten: höchste Wertung zuerst");
  // Locals: 30 Tage (Anton 10.12.2026)
  const lokal = (d: number) => plan(ctx, [dev("a", { isLocal: true })], [his("a", shiftDay(D, -d), { kind: "fog", spotId: "s1" })]).messages.length;
  gleich([lokal(14), lokal(29), lokal(30)], [0, 0, 1], "Spot-Sperre Locals: vor 14 und 29 Tagen gesperrt, am 31. Tag wieder erlaubt");
  gleich(HISTORY_DAYS, 30, "HISTORY_DAYS deckt die längste Spot-Sperre ab");
}

// Selbstbremse (Zähler am Gerät: Versand zählt hoch, Öffnen und App-Start setzen 0)
{
  pruefe(!isBraked(dev("a")), "isBraked: Zähler 0 -> keine Bremse");
  pruefe(!isBraked(dev("a", { unopenedStreak: 2 })), "isBraked: 2 in Folge ungeöffnet -> keine Bremse");
  pruefe(isBraked(dev("a", { unopenedStreak: 3 })), "isBraked: 3 in Folge ungeöffnet -> Bremse");
  pruefe(isBraked(dev("a", { unopenedStreak: 40 })), "isBraked: bleibt, auch wenn der Verlauf (14 Tage) längst leer ist");
  const ctx = mkctx();
  const braked = plan(ctx, [dev("a", { unopenedStreak: 3 })], []);
  gleich([braked.messages.length, braked.skipped.bremse], [0, 1], "Planer: Selbstbremse -> nichts, bremse gezählt");
  gleich(plan(ctx, [dev("a", { unopenedStreak: 0 })], []).messages.length, 1, "Planer: Bremse gelöst (Zähler 0)");
  gleich(plan(mkctx({ mode: "morning", candidates: [], spotList: [spot("t1")] }), [guest("a", D, shiftDay(D, 3), { unopenedStreak: 3 })], []).skipped.bremse, 1, "Planer: Bremse gilt auch morgens");
}

// Geheimtipps für Gratis-Nutzer: höchstens einer in 7 Tagen, nie an Reisetagen, nie als erste (Antons Entscheidung 05.12.2026)
{
  const sp = [spot("fa"), spot("pa", { isPro: true })];
  // Abgeschaltet (09.12.2026, App Review 4.5.4): auch wenn alles andere passt, nie gesperrt, und nie ein Pro-Spot als Rückfall.
  {
    const aus = mkctx({ spotList: sp, candidates: [cand("fog", "fa", 5), cand("fog", "pa", 9)] });
    const hist7 = [his("a", shiftDay(D, -9), { kind: "trip", spotId: "alt9", spotLocked: false })];
    gleich([plan(aus, [dev("a")], hist7).messages[0].spot_id, plan(aus, [dev("a")], hist7).messages[0].spot_locked], ["fa", false], "Geheimtipps aus: erlaubter Fall -> freier Spot");
    const ausNurPro = mkctx({ spotList: [spot("pa", { isPro: true })], candidates: [cand("fog", "pa")] });
    gleich(plan(ausNurPro, [dev("a")], hist7).messages.length, 0, "Geheimtipps aus: nur Pro da -> keine Mitteilung");
  }
  const ctx = mkctx({ spotList: sp, candidates: [cand("fog", "fa", 5), cand("fog", "pa", 9)], lockedTeasers: true });
  const one = (h: HistoryRow[], d: DeviceRow = dev("a")) => plan(ctx, [d], h).messages[0];
  const t = (d: number, locked: boolean) => his("a", shiftDay(D, -d), { kind: "trip", spotId: `alt${d}`, spotLocked: locked });
  gleich([one([]).spot_id, one([]).spot_locked], ["fa", false], "Geheimtipp: erste Mitteilung ist ein freier Spot (trotz niedrigerer Wertung)");
  gleich([one([t(3, false)]).spot_id, one([t(3, false)]).spot_locked], ["pa", true], "Geheimtipp: keiner in 7 Tagen -> darf kommen (bester Platz)");
  gleich([one([t(3, true)]).spot_id, one([t(3, true)]).spot_locked], ["fa", false], "Geheimtipp: vor 3 Tagen einer -> frei");
  gleich(one([t(6, true), t(2, false)]).spot_locked, false, "Geheimtipp: vor 6 Tagen einer -> noch frei (7-Tage-Fenster)");
  gleich(one([t(7, true), t(2, false)]).spot_locked, true, "Geheimtipp: vor 7 Tagen einer -> wieder erlaubt");
  gleich(one([t(2, false), t(6, true)]).spot_locked, false, "Geheimtipp: unabhängig von der Reihenfolge der Zeilen");
  gleich(one([his("a", shiftDay(D, -2), { kind: "trip", spotId: null, spotLocked: true })]).spot_locked, false, "Geheimtipp: Zeilen ohne Spot zählen nicht (gilt als erste)");
  gleich(one([his("a", shiftDay(D, -2), { kind: "trip", spotId: "x", spotLocked: true, status: "failed" }), t(9, false)]).spot_locked, true, "Geheimtipp: fehlgeschlagene Zeilen zählen nicht");
  // Je Person, nicht je Gerät: iPhone und iPad desselben Kontos zusammen höchstens einer in 7 Tagen.
  {
    const ipad = dev("b", { userId: "u-a" });
    const tb = (d: number, locked: boolean) => his("b", shiftDay(D, -d), { kind: "trip", spotId: `altb${d}`, spotLocked: locked });
    const beide = plan(ctx, [dev("a"), ipad], [t(3, false), tb(4, false)]).messages;
    gleich(beide.map((m) => m.spot_locked).sort(), [false, true], "Geheimtipp je Person: zwei Geräte im selben Lauf -> nur eines gesperrt");
    gleich(plan(ctx, [dev("a")], [t(3, false)], new Map([["u-a", [tb(2, true)]]])).messages[0].spot_locked, false, "Geheimtipp je Person: anderes Gerät (andere Seite) hatte vor 2 Tagen einen -> frei");
    gleich(plan(ctx, [dev("a")], [t(3, false)], new Map([["u-a", [tb(2, true)]], ["u-x", []]])).messages[0].spot_id, "fa", "Geheimtipp je Person: Rückfall auf freien Spot");
    gleich(plan(ctx, [dev("a")], [t(3, false)], new Map([["u-z", [tb(2, true)]]])).messages[0].spot_locked, true, "Geheimtipp je Person: fremdes Konto zählt nicht");
  }
  // Reisetage: nie, auch nicht für B am Vorabend eines Reisetags
  gleich(one([t(9, false)], guest("a", shiftDay(D, 1), shiftDay(D, 4))).spot_locked, false, "Geheimtipp: Gast, morgen Reisetag -> frei");
  gleich(one([t(9, false)], dev("a", { tripFrom: D, tripUntil: D })).spot_locked, false, "Geheimtipp: heute Reisetag -> frei");
  // Rückfall: nie ein gesperrter Spot, wenn kein Geheimtipp erlaubt ist
  const nurFrei = mkctx({ spotList: [spot("fa")], candidates: [cand("fog", "fa")] });
  gleich(plan(nurFrei, [dev("a")], [t(3, false)]).messages[0].spot_locked, false, "Geheimtipp: erlaubt, aber nur freie da -> frei");
  const nurPro = mkctx({ spotList: [spot("pa", { isPro: true })], candidates: [cand("fog", "pa")] });
  gleich(plan(nurPro, [dev("a")], [t(3, true)]).messages.length, 0, "Geheimtipp: nicht erlaubt und nur Pro da -> keine Mitteilung");
  gleich(plan(nurPro, [dev("a")], []).messages.length, 0, "Geheimtipp: erste Mitteilung und nur Pro da -> keine Mitteilung");
  // Tipps auf der Reise: Gratis nie gesperrt
  const tripNurPro = mkctx({ mode: "morning", candidates: [], spotList: [spot("tp", { isPro: true })] });
  gleich(plan(tripNurPro, [guest("a")], [t(9, false)]).messages.length, 0, "Reise-Tipp: nur Pro-Spot da -> nichts für Gratis");
  const tripBeide = mkctx({ mode: "morning", candidates: [], spotList: [spot("tp", { isPro: true }), spot("tf")] });
  gleich(plan(tripBeide, [guest("a")], [t(9, false)]).messages[0]?.spot_id, "tf", "Reise-Tipp: Gratis bekommt den freien Spot");
  // Reihenfolge der Arten
  const arten = mkctx({ spotList: [spot("c1"), spot("f1")], candidates: [cand("clear", "c1", 9), cand("fog", "f1", 1)] });
  gleich(plan(arten, [dev("a")], []).messages[0].kind, "fog", "Arten: Nebel vor Aussicht (trotz niedrigerer Wertung)");
  // Pro-Nutzer
  const pro = mkctx({ spotList: sp, candidates: [cand("fog", "fa", 5), cand("fog", "pa", 9)], proUsers: new Set(["u-a"]) });
  gleich(plan(pro, [dev("a")], [t(3, false)]).messages[0].spot_locked, false, "Pro-Nutzer: nie gesperrt, auch wenn der Wechsel Pro-Spot wollte");
  gleich(plan(pro, [dev("a")], [t(3, false)]).messages[0].spot_id, "pa", "Pro-Nutzer: bester Spot nach Wertung (auch ein Pro-Spot)");
  const nurProSp = mkctx({ spotList: [spot("pa", { isPro: true })], candidates: [cand("fog", "pa")], proUsers: new Set(["u-a"]) });
  const pm = plan(nurProSp, [dev("a")], []).messages[0];
  gleich([pm.spot_locked, pm.payload.s, pm.payload.img], [false, "slug-pa", "https://img.example/pa.jpg"], "Pro-Nutzer: Pro-Spot offen mit Name, Slug und Bild");
  pruefe(pm.body.includes("Spot pa"), "Pro-Nutzer: Text nennt den Pro-Spot");
  const proTrip = mkctx({ mode: "morning", candidates: [], spotList: [spot("pa", { isPro: true })], proUsers: new Set(["u-g"]) });
  gleich(plan(proTrip, [guest("g")], [t(3, false)].map((h) => ({ ...h, deviceId: "g" }))).messages[0].spot_locked, false, "Pro-Nutzer: Tipp nie gesperrt");
}

// Gesperrte Nachrichten verraten nichts
{
  const geheim = spot("sec", {
    isPro: true,
    slug: "geheimer-slug-xyz",
    area: "St. Gilgen",
    lakeName: "Wolfgangsee",
    titles: { de: "Geheimer Platzname", en: "Secret Place Name" },
    image: "https://img.example/geheim-bild.jpg",
  });
  const geheimOhneSee = { ...geheim, lakeName: null };
  const leak = (s: string, spotI: SpotInfo) =>
    [spotI.titles.de, spotI.titles.en, spotI.slug, spotI.image as string, "geheim-bild"].some((x) => s.toLowerCase().includes(x.toLowerCase()));
  for (const kind of ["fog", "clear", "swim", "snow"] as const) {
    for (const lang of PUSH_LANGS) {
      const ctx = mkctx({ spotList: [geheim], candidates: [cand(kind, "sec", 5, { wasserC: 22, luftMaxC: 27, abStunde: 10, sonneH: 6, neuschneeMm: 20 })], lockedTeasers: true });
      const m = plan(ctx, [dev("a", { lang })], [his("a", shiftDay(D, -9), { kind: "trip", spotId: "frueher", spotLocked: false })]).messages[0];
      pruefe(!!m && m.spot_locked && !leak(`${m.title}|${m.body}|${JSON.stringify(m.payload)}`, geheim), `Gesperrt ${kind}/${lang}: Titel, Text, Payload ohne Name, Slug, Bild`);
      pruefe(!!m && m.payload.s === null && m.payload.img === null && m.payload.id === null, `Gesperrt ${kind}/${lang}: payload.s, img und id sind null (nichts Echtes vom Pro-Spot)`);
    }
  }
  const ohneSee = mkctx({ spotList: [geheimOhneSee], candidates: [cand("swim", "sec", 5, { wasserC: 22, luftMaxC: 27 })], lockedTeasers: true });
  const m = plan(ohneSee, [dev("a")], [his("a", shiftDay(D, -9), { kind: "trip", spotId: "frueher", spotLocked: false })]).messages[0];
  pruefe(!leak(`${m.title}|${m.body}`, geheimOhneSee), "Gesperrt swim ohne Seename: Spotname steht nicht im Text (Rückfall auf den Namen wäre ein Leck)");
  for (const lang of PUSH_LANGS) {
    const ctx = mkctx({ mode: "morning", candidates: [], spotList: [geheim], weatherToday: "sunny" });
    // Reisetage bekommen nie einen Geheimtipp: Gibt es nur den Pro-Spot, kommt gar nichts.
    const t = plan(ctx, [guest("g", D, T, { lang })], [his("g", shiftDay(D, -9), { kind: "trip", spotId: "frueher", spotLocked: false })]);
    gleich(t.messages.length, 0, `Gesperrt trip/${lang}: an Reisetagen kein Geheimtipp`);
    const tt = pushText({ kind: "trip", lang, locked: true, spotTitle: geheim.titles.de, area: geheim.area, lake: null, data: {}, weather: "sunny" });
    pruefe(!leak(`${tt.title}|${tt.body}`, geheim), `Gesperrt trip/${lang}: Text verrät nichts (falls je wieder genutzt)`);
  }
}

// Streuung und Wetter beim Tipp
{
  const frei = Array.from({ length: 12 }, (_, i) => spot(`f${i}`));
  const ctx = mkctx({ mode: "morning", candidates: [], spotList: frei, weatherToday: "mixed" });
  const geraete = Array.from({ length: 30 }, (_, i) => guest(`dev-${i}`, D, T));
  const r = plan(ctx, geraete, []);
  gleich(r.messages.length, 30, "Streuung: alle 30 Gäste bekommen einen Tipp");
  const verschieden = new Set(r.messages.map((m) => m.spot_id)).size;
  pruefe(verschieden >= 6, `Streuung: 30 Geräte verteilen sich auf ${verschieden} von 12 Spots (>= 6)`);
  gleich(plan(ctx, geraete, []).messages.map((m) => m.spot_id), r.messages.map((m) => m.spot_id), "Streuung: gleiche Eingabe, gleiches Ergebnis (fest)");

  const mix = [spot("in1", { traits: ["drinnen"] }), spot("in2", { traits: ["drinnen"] }), spot("out1"), spot("out2", { traits: ["aussicht"] })];
  const nass = plan(mkctx({ mode: "morning", candidates: [], spotList: mix, weatherToday: "wet" }), geraete, []);
  pruefe(nass.messages.length === 30 && nass.messages.every((m) => m.spot_id.startsWith("in")), "Regentag: nur „drinnen“-Spots");
  for (const w of ["sunny", "mixed", "dryMorning"] as const) {
    const t = plan(mkctx({ mode: "morning", candidates: [], spotList: mix, weatherToday: w }), geraete, []);
    pruefe(t.messages.length === 30 && t.messages.every((m) => m.spot_id.startsWith("out")), `Trockener Tag (${w}): nie „drinnen“-Spots`);
  }
  const nurDraussen = plan(mkctx({ mode: "morning", candidates: [], spotList: [spot("out1")], weatherToday: "wet" }), [guest("g")], []);
  gleich([nurDraussen.messages.length, nurDraussen.skipped.nichts_passt], [0, 1], "Regentag: nur Draußen-Spots -> nichts_passt");
  const sonne = plan(mkctx({ mode: "morning", candidates: [], spotList: [spot("plain"), spot("aus", { traits: ["aussicht"] }), spot("bad", { traits: ["baden"] })], weatherToday: "sunny" }), geraete, []);
  pruefe(sonne.messages.every((m) => m.spot_id === "aus"), "Sonnentag im Dezember: Aussichts-Spot hat Vorrang (Baden passt nicht zur Saison)");
  const sommer = plan(mkctx({ mode: "morning", today: "2026-07-15", candidates: [], spotList: [spot("plain"), spot("aus", { traits: ["aussicht"] }), spot("bad", { traits: ["baden"] })], weatherToday: "sunny" }), geraete.map((g) => ({ ...g, tripFrom: "2026-07-15", tripUntil: "2026-07-18" })), []);
  pruefe(sommer.messages.length === 30 && sommer.messages.every((m) => m.spot_id !== "plain"), "Sonnentag im Juli: Spots mit passendem Merkmal vor dem ohne");
  const saison = plan(mkctx({ mode: "morning", candidates: [], spotList: [spot("nur-sommer", { seasons: ["summer"] }), spot("w", { seasons: ["winter"] })], weatherToday: "mixed" }), geraete, []);
  pruefe(saison.messages.every((m) => m.spot_id === "w"), "Tipp im Dezember: Sommer-Spots sind draußen");
  const gesperrtMix = mkctx({ mode: "morning", candidates: [], spotList: [spot("fr"), spot("pr", { isPro: true })], weatherToday: "mixed" });
  gleich(plan(gesperrtMix, [guest("g")], []).messages[0].spot_locked, false, "Tipp, Gratis: erste Mitteilung frei");
  gleich(plan(gesperrtMix, [guest("g")], [his("g", shiftDay(D, -2), { kind: "trip", spotLocked: false })]).messages[0].spot_locked, false, "Tipp, Gratis: an Reisetagen nie gesperrt, auch nach einem freien");
}

// ═══ 4. texts ════════════════════════════════════════════════════════════════════════════
abschnitt("4. texts");
{
  const kinds: PushKind[] = ["fog", "clear", "swim", "snow", "trip"];
  const lang3 = PUSH_LANGS;
  const data = { abStunde: 10, sonneH: 6, wasserC: 22.4, luftMaxC: 27.6, neuschneeMm: 23 };
  const base = (kind: PushKind, lang: string, locked: boolean, o: Partial<TextInput> = {}): TextInput => ({
    kind, lang, locked, spotTitle: "Zistelalm", area: "Gaisberg", lake: "Fuschlsee", data, weather: "sunny", ...o,
  });
  const lang300 = "Z".repeat(300);
  const dash = /[–—]/;
  for (const kind of kinds) {
    for (const lang of lang3) {
      for (const locked of [false, true]) {
        const t = pushText(base(kind, lang, locked));
        pruefe(t.title.length > 0 && t.body.length > 0, `${kind}/${lang}/${locked ? "gesperrt" : "frei"}: Titel und Text nicht leer`);
        pruefe(!dash.test(t.title + t.body), `${kind}/${lang}/${locked ? "gesperrt" : "frei"}: kein Gedankenstrich`);
        const lang_ = pushText(base(kind, lang, locked, { spotTitle: lang300, lake: lang300 }));
        pruefe(lang_.title.length <= 120 && lang_.body.length <= 240, `${kind}/${lang}/${locked ? "gesperrt" : "frei"}: 300 Zeichen Name -> Titel ${lang_.title.length} <= 120, Text ${lang_.body.length} <= 240`);
        const strich = pushText(base(kind, lang, locked, { spotTitle: "Gaisberg – Zistelalm — Gipfel", area: "Gaisberg – Nord", lake: "See – Nord", weather: "wet" }));
        pruefe(!dash.test(strich.title + strich.body), `${kind}/${lang}/${locked ? "gesperrt" : "frei"}: Gedankenstrich im Spotnamen/Gegend wird entfernt`);
        if (lang !== "en") pruefe(JSON.stringify(pushText(base(kind, lang, locked))) !== JSON.stringify(pushText(base(kind, "en", locked))), `${kind}/${lang}/${locked ? "gesperrt" : "frei"}: eigener Text, nicht Englisch`);
        gleich(pushText(base(kind, "xx", locked)), pushText(base(kind, "en", locked)), `${kind}/${locked ? "gesperrt" : "frei"}: unbekannte Sprache fällt auf Englisch zurück`);
        pruefe(!/[ ]{2}/.test(strich.title + strich.body) && strich.title === strich.title.trim() && strich.body === strich.body.trim(), `${kind}/${lang}/${locked ? "gesperrt" : "frei"}: keine doppelten oder Rand-Leerzeichen`);
      }
    }
  }
  gleich(pushText(base("fog", "pt-BR", false)), pushText(base("fog", "en", false)), "Unbekannter Sprachcode fällt auf Englisch zurück");
  // Andere Sprachen: Wortlaut an Stellen mit Grammatik (Mehrzahl, Fall, Artikel, Satzzeichen).
  gleich(pushText(base("fog", "it", false)).body, "Grigio a Salisburgo. Zistelalm: sole dalle 10:00.", "fog IT frei: Wortlaut");
  gleich(pushText(base("fog", "fr", false)).body, "Gris à Salzbourg. Zistelalm\u00a0: soleil dès 10\u00a0h.", "fog FR: Leerzeichen vor dem Doppelpunkt");
  gleich(pushText(base("fog", "zh", true)).body, "Gaisberg一带：云海之上的山间地点。", "fog ZH gesperrt: volle Breite");
  gleich(pushText(base("clear", "pl", false)).body, "Zistelalm: 6 godzin słońca i daleki widok.", "clear PL: 6 godzin");
  gleich(pushText(base("clear", "pl", false, { data: { sonneH: 3 } })).body, "Zistelalm: 3 godziny słońca i daleki widok.", "clear PL: 3 godziny");
  gleich(pushText(base("clear", "cs", false, { data: { sonneH: 1 } })).body, "Zistelalm: 1 hodina slunce a daleký výhled.", "clear CS: 1 hodina");
  gleich(pushText(base("clear", "sk", false, { data: { sonneH: 12 } })).body, "Zistelalm: 12 hodín slnka a ďaleký výhľad.", "clear SK: 12 hodín");
  gleich(pushText(base("fog", "pl", true)).body, "Na Gaisbergu: spot w górach nad mgłą.", "fog PL gesperrt: Na Gaisbergu");
  gleich(pushText(base("fog", "hu", false)).body, "Salzburgban szürke idő. Zistelalm: napsütés 10 órától.", "fog HU: „10 órától“, nie „10:00 órától“");
  gleich(pushText(base("fog", "hu", true)).body, "A Gaisbergen: egy hegyi hely a köd felett.", "fog HU gesperrt: A Gaisbergen");
  gleich(pushText(base("swim", "hu", true, { lake: "Obertrumer See" })).body, "Fürdőhely az Obertrumer See partján, 22\u00a0°C a víz.", "swim HU gesperrt: „az“ vor Selbstlaut");
  gleich(pushText(base("swim", "it", false)).title, "Fuschlsee: acqua a 22\u00a0°C", "swim IT: Seename wie vor Ort");
  gleich(pushText(base("trip", "es", true, { weather: "wet" })).body, "En el Gaisberg: bien también con lluvia.", "trip ES gesperrt: Wetter klein nach Doppelpunkt");
  gleich(pushText(base("fog", "", false)), pushText(base("fog", "en", false)), "Leere Sprache fällt auf Englisch zurück");
  pruefe(pushText(base("fog", "de", false)).title !== pushText(base("fog", "en", false)).title, "DE und EN unterscheiden sich");
  gleich(pushText(base("fog", "de", false)), { title: "Morgen Sonne über dem Nebel", body: "In Salzburg grau. Zistelalm: Sonne ab 10\u00a0Uhr." }, "fog DE frei: Wortlaut");
  gleich(pushText(base("fog", "en", false)), { title: "Sun above the fog tomorrow", body: "Grey in Salzburg. Zistelalm: sun from 10\u00a0am." }, "fog EN frei: Wortlaut");
  gleich(pushText(base("fog", "en", false, { data: { abStunde: 12 } })).body, "Grey in Salzburg. Zistelalm: sun from noon.", "fog EN: 12 Uhr = noon");
  gleich(pushText(base("fog", "en", false, { data: { abStunde: 13 } })).body, "Grey in Salzburg. Zistelalm: sun from 1\u00a0pm.", "fog EN: 13 Uhr = 1 pm");
  gleich(pushText(base("fog", "de", false, { data: {} })).body, "In Salzburg grau. Zistelalm: viel Sonne.", "fog DE ohne Startstunde: viel Sonne");
  gleich(pushText(base("fog", "de", true)).body, "Am Gaisberg: ein Spot am Berg über dem Nebel.", "fog DE gesperrt: Gegend statt Name");
  gleich(pushText(base("fog", "de", true, { area: null })).body, "Ein Spot am Berg über dem Nebel.", "fog DE gesperrt ohne Gegend: großer Anfangsbuchstabe");
  gleich(pushText(base("fog", "de", true)).title, "🤫 Geheimtipp für morgen", "gesperrt DE: Titel Geheimtipp");
  gleich(pushText(base("fog", "en", true)).title, "🤫 Secret spot for tomorrow", "gesperrt EN: Titel Secret spot");
  gleich(pushText(base("clear", "de", false)).body, "Zistelalm: 6 Stunden Sonne und weite Sicht.", "clear DE frei: Stunden Sonne");
  gleich(pushText(base("snow", "de", false)).title, "25\u00a0cm Neuschnee", "snow DE: 23 mm -> 25 cm");
  gleich(pushText(base("snow", "en", false)).title, "25\u00a0cm of fresh snow", "snow EN: 25 cm");
  gleich(pushText(base("trip", "de", false)), { title: "Tipp für heute: Zistelalm", body: "Sonnig bis in den Nachmittag." }, "trip DE frei: Wortlaut");
  gleich(pushText(base("trip", "en", false, { weather: "wet" })).body, "Good on a rainy day.", "trip EN bei Regen");
  gleich(pushText(base("trip", "de", false, { weather: "unknown" })).body, "Unser Tipp.", "trip DE ohne Wetter: Standardtext");
  gleich(pushText(base("trip", "de", true)), { title: "🤫 Geheimtipp für heute", body: "Am Gaisberg: sonnig bis in den Nachmittag." }, "trip DE gesperrt: Gegend und Wetter");
  gleich(pushText(base("trip", "de", true, { area: null, weather: "unknown" })).body, "Ein Spot aus Pro.", "trip DE gesperrt ohne alles: Rückfalltext");

  // Seename
  gleich(pushText(base("swim", "de", false)).title, "Der Fuschlsee hat 22\u00a0Grad", "swim DE: Name auf „see“ -> „Der … hat N Grad“");
  gleich(pushText(base("swim", "de", false, { lake: "Obertrumer See" })).title, "Der Obertrumer See hat 22\u00a0Grad", "swim DE: „… See“ (groß) endet auch auf see");
  gleich(pushText(base("swim", "de", false, { lake: "Waldbad Lehen" })).title, "Waldbad Lehen: 22\u00a0Grad Wasser", "swim DE: Name ohne „see“ -> „Name: N Grad Wasser“");
  gleich(pushText(base("swim", "de", false, { lake: "Hintersee (Faistenau)" })).title, "Der Hintersee hat 22\u00a0Grad", "swim DE: „Hintersee (Faistenau)“ -> „Der Hintersee …“");
  gleich(pushText(base("swim", "en", false, { lake: "Hintersee (Faistenau)" })).title, "Lake Hintersee is at 22\u00a0°C", "swim EN: Klammer entfernt");
  gleich(pushText(base("swim", "de", false, { lake: null })).title, "Zistelalm: 22\u00a0Grad Wasser", "swim DE ohne Seename: Spotname");
  gleich(pushText(base("swim", "de", false)).body, "Morgen ist Badewetter.", "swim DE: Text ohne zweite Gradzahl");
  gleich(pushText(base("swim", "de", false, { data: { luftMaxC: 28 } as TextInput["data"] })).body, "Morgen scheint die Sonne.", "swim DE ohne Wassertemperatur: Text wiederholt „Badewetter“ nicht");
  gleich(pushText(base("swim", "de", true, { lake: "Hintersee (Faistenau)" })).body, "Ein Badeplatz am Hintersee, 22\u00a0Grad im Wasser.", "swim DE gesperrt: Seename bereinigt");
  // Prüfer-Runde 05.12.2026: Gegend als Ortsangabe, englische Seen, fehlende Zahlen nie erfinden.
  {
    const areas = ["Stadt Salzburg", "Bad Gastein", "Altstadt", "Bad Hofgastein", "Neustadt", "Werfen", "Abtenau", "Hallein", "St. Gilgen",
      "Kleinarl", "Großarl", "Hellbrunn", "Goldegg im Pongau", "Golling an der Salzach", "Scheffau am Tennengebirge", "Weißbach bei Lofer",
      "Mönchsberg", "Wolfgangsee-Region", "Dorfgastein", "Zell am See", "Saalbach-Hinterglemm", "Kapuzinerberg", "Saalfelden am Steinernen Meer",
      "Mittersill", "Maishofen", "Mühlbach am Hochkönig", "Bergheim", "Fusch an der Großglocknerstraße", "Koppl", "Kaprun", "Flachau", "Aigen",
      "Lofer", "Leogang", "Gaisberg", "Unken", "Hof bei Salzburg", "Krimml", "Region Obertauern", "Leopoldskron", "Salzburg-Süd",
      "St. Martin bei Lofer", "Maria Alm am Steinernen Meer"];
    for (const a of areas) for (const lang of PUSH_LANGS) {
      const p = areaPhrase(a, lang) ?? "";
      pruefe(!/^Bei .* bei /.test(p) && !/-Region|^Bei (Stadt|Altstadt|Neustadt|Gaisberg|Region)/.test(p) && p.length > 3, `Gegend ${a}/${lang}: „${p}“ liest sich natürlich`);
    }
    gleich(areaPhrase("St. Gilgen", "de"), "Bei St. Gilgen", "Gegend: Ort -> Bei");
    gleich(areaPhrase("Stadt Salzburg", "de"), "In Salzburg", "Gegend: Stadtteil -> In Salzburg");
    gleich(areaPhrase("Wolfgangsee-Region", "de"), "Am Wolfgangsee", "Gegend: See-Region -> Am See");
    gleich(areaPhrase("Wolfgangsee-Region", "en"), "Near Lake Wolfgang", "Gegend EN: See-Region -> Near Lake");
    gleich(areaPhrase("Weißbach bei Lofer", "de"), "Rund um Weißbach bei Lofer", "Gegend: nie „Bei … bei …“");
    gleich(areaPhrase("Region Obertauern", "de"), "Bei Obertauern", "Gegend: Region X -> Bei X");
    gleich(lakeName("Fuschlsee", "en"), "Lake Fuschl", "See EN: Fuschlsee -> Lake Fuschl");
    gleich(lakeName("Zeller See", "en"), "Lake Zell", "See EN: Zeller See -> Lake Zell");
    gleich(lakeName("Waldbad Lehen", "en"), "Waldbad Lehen", "See EN: kein See -> Name bleibt");
    gleich(pushText(base("swim", "en", false)).title, "Lake Fuschl is at 22\u00a0°C", "swim EN: englischer Seename, °C mit Leerzeichen");
    gleich(pushText(base("clear", "de", false, { data: {} })).body, "Zistelalm: Sonne und weite Sicht.", "clear ohne Sonnenstunden: keine erfundene Zahl");
    gleich(pushText(base("swim", "de", false, { data: {} })).title, "Fuschlsee: Badewetter", "swim ohne Wassertemperatur: keine 0 Grad");
    gleich(pushText(base("snow", "de", false)).body, "Zistelalm: morgen Sonne.", "snow: Ort im Text vorn");
    gleich(pushText(base("trip", "de", true, { area: "St. Gilgen", weather: "wet" })).body, "Bei St. Gilgen: geht auch bei Regen.", "trip gesperrt: Gegend mit Doppelpunkt");
  }
  gleich(cleanLake("Hintersee (Faistenau)"), "Hintersee", "cleanLake: Klammer weg");
  gleich(cleanLake("Hintersee(Faistenau)"), "Hintersee", "cleanLake: Klammer ohne Leerzeichen");
  gleich(cleanLake("Wolfgangsee"), "Wolfgangsee", "cleanLake: ohne Klammer unverändert");
  gleich([cleanLake(null), cleanLake(undefined), cleanLake(""), cleanLake("  (Nur Klammer) ")], [null, null, null, null], "cleanLake: leer -> null");
  gleich([snowCm(12), snowCm(22.4), snowCm(22.5), snowCm(23), snowCm(100), snowCm(0), snowCm(null), snowCm(Number.NaN), snowCm("x"), snowCm(7)],
    [10, 20, 25, 25, 100, 10, 10, 10, 10, 10], "snowCm: auf 5 gerundet, nie unter 10, Unsinn -> 10");
}

// ═══ 5. device-input ═════════════════════════════════════════════════════════════════════
abschnitt("5. device-input");
{
  const TODAY = "2026-12-08";
  const ID = "9c1d7a3e-0000-4000-8000-000000000001";
  const TOKEN = "ab".repeat(32);
  const ok = { installationId: ID, token: TOKEN, env: "production", isLocal: false, tripFrom: "2026-12-10", tripUntil: "2026-12-15", wantsConditions: true, wantsTrip: false };
  const p = (o: Record<string, unknown>) => parseDeviceInput({ ...ok, ...o }, TODAY);
  gleich(p({}), { installationId: ID, token: TOKEN, env: "production", isLocal: false, tripFrom: "2026-12-10", tripUntil: "2026-12-15", wantsConditions: true, wantsTrip: false, wantsNews: false }, "gültige Eingabe wird vollständig übernommen");
  gleich(p({ installationId: ID.toUpperCase(), token: "AB".repeat(32) })?.token, TOKEN, "Token in Großbuchstaben wird klein");
  gleich(p({ installationId: ID.toUpperCase() })?.installationId, ID, "UUID in Großbuchstaben wird klein");
  gleich(p({ env: "sandbox" })?.env, "sandbox", "env sandbox ist gültig");
  gleich(p({ installationId: "nope" }), null, "ungültige UUID -> null");
  gleich(p({ installationId: undefined }), null, "fehlende UUID -> null");
  gleich(p({ installationId: 5 }), null, "UUID als Zahl -> null");
  gleich(p({ token: "ab".repeat(31) }), null, "zu kurzer Token (62 Zeichen) -> null");
  gleich(p({ token: "ab".repeat(32) })?.token.length, 64, "Token mit genau 64 Zeichen ist gültig");
  gleich(p({ token: "ab".repeat(100) })?.token.length, 200, "Token mit 200 Zeichen ist gültig");
  gleich(p({ token: "ab".repeat(101) }), null, "Token mit 202 Zeichen -> null");
  gleich(p({ token: `${"ab".repeat(31)}zz` }), null, "Token nicht hexadezimal -> null");
  gleich(p({ token: undefined }), null, "fehlender Token -> null");
  gleich(p({ env: "staging" }), null, "ungültige env -> null");
  gleich(p({ env: "Production" }), null, "env in Großbuchstaben -> null");
  gleich(p({ env: undefined }), null, "fehlende env -> null");
  gleich(p({ isLocal: "true" }), null, "isLocal als Text -> null");
  gleich(p({ wantsConditions: 1 }), null, "wantsConditions als Zahl -> null");
  gleich(p({ wantsTrip: "no" }), null, "wantsTrip als Text -> null");
  gleich(p({ isLocal: null }), null, "isLocal null -> null (nicht boolean)");
  gleich(p({ tripUntil: undefined }), null, "nur tripFrom -> null");
  gleich(p({ tripFrom: undefined }), null, "nur tripUntil -> null");
  gleich(p({ tripUntil: null }), null, "tripFrom ohne tripUntil (null) -> null");
  gleich(p({ tripFrom: "2026-02-31", tripUntil: "2026-03-02" }), null, "ungültiges Datum 2026-02-31 -> null");
  gleich(p({ tripFrom: "10.12.2026" }), null, "falsches Datumsformat -> null");
  gleich(p({ tripFrom: 20261210 }), null, "Datum als Zahl -> null");
  gleich(p({ tripFrom: "2026-12-15", tripUntil: "2026-12-14" }), null, "tripUntil vor tripFrom -> null");
  gleich(p({ tripFrom: "2026-12-15", tripUntil: "2026-12-15" })?.tripUntil, "2026-12-15", "ein Reisetag (von = bis) ist gültig");
  gleich(p({ tripFrom: "2026-12-10", tripUntil: "2027-02-08" })?.tripUntil, "2027-02-08", "genau 60 Tage Reise ist gültig");
  gleich(p({ tripFrom: "2026-12-10", tripUntil: "2027-02-09" }), null, "61 Tage Reise -> null");
  gleich(p({ tripFrom: shiftDay(TODAY, 400), tripUntil: shiftDay(TODAY, 405) })?.tripFrom, shiftDay(TODAY, 400), "Reise in genau 400 Tagen ist gültig");
  gleich(p({ tripFrom: shiftDay(TODAY, 401), tripUntil: shiftDay(TODAY, 405) }), null, "Reise in 401 Tagen -> null");
  const vorbei = p({ tripFrom: "2026-12-01", tripUntil: "2026-12-05" });
  gleich([vorbei?.tripFrom, vorbei?.tripUntil, vorbei?.token], [null, null, TOKEN], "Reise ganz in der Vergangenheit: angenommen, Reisetage null");
  gleich([p({ tripFrom: "2026-12-05", tripUntil: "2026-12-08" })?.tripUntil], ["2026-12-08"], "Reise endet heute: bleibt erhalten");
  gleich(p({ tripFrom: "2026-12-05", tripUntil: "2026-12-07" })?.tripUntil, null, "Reise endete gestern: verworfen");
  gleich(p({ tripFrom: null, tripUntil: null })?.tripFrom, null, "beide Reisetage null -> gültig ohne Reise");
  const min = parseDeviceInput({ installationId: ID, token: TOKEN, env: "sandbox" }, TODAY);
  gleich(min, { installationId: ID, token: TOKEN, env: "sandbox", isLocal: false, tripFrom: null, tripUntil: null, wantsConditions: false, wantsTrip: false, wantsNews: false }, "Standardwerte: fehlende Schalter = aus (nie stille Zustimmung), isLocal false, keine Reise");
  gleich([p({ wantsNews: true })?.wantsNews, p({ wantsNews: "true" }), p({})?.wantsNews], [true, null, false], "wantsNews: nur echtes true an, Text abgelehnt, fehlt = aus (alte App)");
  gleich([p({ wantsConditions: true })?.wantsConditions, p({ wantsTrip: true })?.wantsTrip, p({ wantsConditions: "true" })?.wantsConditions], [true, true, null], "Schalter nur bei echtem true an, Text \"true\" wird abgelehnt");
  gleich(p({ isLocal: true })?.isLocal, true, "isLocal true wird übernommen");
  gleich(p({ wantsConditions: false })?.wantsConditions, false, "wantsConditions false wird übernommen");
  gleich([validDay("2026-02-31"), validDay("2026-02-29"), validDay("2028-02-29"), validDay("2026-2-3"), validDay(123), validDay(null), validDay("2026-13-01"), validDay("2026-12-08")],
    [false, false, true, false, false, false, false, true], "validDay: Kalendertage, Schaltjahr, Format");
  gleich(parseInstallationId({ installationId: ID }), ID, "parseInstallationId: gültig");
  gleich(parseInstallationId({ installationId: ID.toUpperCase() }), ID, "parseInstallationId: Großbuchstaben -> klein");
  gleich([parseInstallationId({ installationId: "x" }), parseInstallationId({}), parseInstallationId({ installationId: 1 })], [null, null, null], "parseInstallationId: Unsinn -> null");
  gleich(parseMessageId({ id: ID }), ID, "parseMessageId: gültig");
  gleich([parseMessageId({ id: "x" }), parseMessageId({ installationId: ID }), parseMessageId({})], [null, null, null], "parseMessageId: liest nur `id`");
}

// ═══ 6. apns ═════════════════════════════════════════════════════════════════════════════
abschnitt("6. apns");
{
  // apns.ts nutzt Parameter-Properties (nicht strip-types-fähig): echten Quelltext transformieren und laden.
  const src = stripTypeScriptTypes(readFileSync(new URL("../src/lib/push/apns.ts", import.meta.url), "utf8"), { mode: "transform" });
  const apns = (await import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}`)) as typeof import("@/lib/push/apns");
  const { classify, apnsBody, apnsConfig, apnsJwt } = apns;

  gleich(classify(200, null, "abc"), { kind: "sent", apnsId: "abc" }, "classify 200 -> sent mit apns-id");
  gleich(classify(200, null, null), { kind: "sent", apnsId: null }, "classify 200 ohne apns-id -> sent");
  // App gelöscht: gewöhnlicher Schwund, immer abschalten, zählt nie zur „Welle".
  gleich(classify(410, null, null).kind, "unregistered", "classify 410 -> unregistered");
  gleich(classify(410, "Unregistered", null), { kind: "unregistered", reason: "Unregistered" }, "classify 410 Unregistered -> unregistered");
  gleich(classify(400, "Unregistered", null).kind, "unregistered", "classify 400 Unregistered -> unregistered");
  gleich(classify(400, "BadDeviceToken", null), { kind: "bad_token", reason: "BadDeviceToken" }, "classify 400 BadDeviceToken -> bad_token");
  // Falscher Schlüssel, Team oder APNS_TOPIC ist unser Fehler: Lauf abbrechen, nie ein Gerät abschalten.
  gleich(classify(400, "DeviceTokenNotForTopic", null).kind, "bad_token", "classify DeviceTokenNotForTopic -> bad_token (eine Kennung; falsches Topic fängt die Welle)");
  for (const r of ["BadTopic", "TopicDisallowed", "InvalidProviderToken", "MissingProviderToken"]) {
    gleich(classify(r === "InvalidProviderToken" || r === "MissingProviderToken" ? 403 : 400, r, null), { kind: "fatal", reason: r }, `classify ${r} -> fatal`);
  }
  gleich(classify(429, "TooManyRequests", null).kind, "retry", "classify 429 -> retry");
  gleich(classify(500, "InternalServerError", null).kind, "retry", "classify 500 -> retry");
  gleich(classify(503, "ServiceUnavailable", null).kind, "retry", "classify 503 -> retry");
  gleich(classify(500, null, null), { kind: "retry", reason: "http_500" }, "classify 500 ohne Grund -> retry mit http_500");
  gleich(classify(403, "ExpiredProviderToken", null), { kind: "retry", reason: "ExpiredProviderToken" }, "classify 403 ExpiredProviderToken -> retry");
  gleich(classify(413, "PayloadTooLarge", null).kind, "failed", "classify 413 PayloadTooLarge -> failed");
  gleich(classify(404, null, null), { kind: "failed", reason: "http_404" }, "classify 404 ohne Grund -> failed mit http_404");

  const msg = (lvl: "active" | "passive", img: string | null) => ({
    messageId: "m-1", title: "Titel", body: "Text",
    payload: { k: lvl === "active" ? "fog" : "trip", id: "spot-1", s: img ? "slug-1" : null, img, lvl },
  });
  const aktiv = JSON.parse(apnsBody(msg("active", "https://img.example/a.jpg")));
  gleich([aktiv.aps.sound, aktiv.aps["interruption-level"]], ["default", "active"], "apnsBody aktiv: Ton default, interruption-level active");
  gleich(aktiv.aps.alert, { title: "Titel", body: "Text" }, "apnsBody: alert mit Titel und Text");
  gleich(aktiv.aps["mutable-content"], 1, "apnsBody mit Bild: mutable-content 1");
  gleich(aktiv.sg, { m: "m-1", k: "fog", id: "spot-1", s: "slug-1", img: "https://img.example/a.jpg" }, "apnsBody: Schlüssel sg trägt m/k/id/s/img");
  const leise = JSON.parse(apnsBody(msg("passive", null)));
  gleich([leise.aps.sound, leise.aps["interruption-level"]], [undefined, "passive"], "apnsBody leise: kein Ton, interruption-level passive");
  gleich("mutable-content" in leise.aps, false, "apnsBody ohne Bild: kein mutable-content");
  gleich(leise.sg, { m: "m-1", k: "trip", id: "spot-1", s: null, img: null }, "apnsBody ohne Bild: sg mit null");
  pruefe(!apnsBody(msg("active", "x")).includes("time-sensitive") && !apnsBody(msg("passive", null)).includes("time-sensitive"), "apnsBody: nie time-sensitive");
  const leiseMitBild = JSON.parse(apnsBody(msg("passive", "https://img.example/a.jpg")));
  gleich([leiseMitBild.aps.sound, leiseMitBild.aps["mutable-content"]], [undefined, 1], "apnsBody leise mit Bild: kein Ton, aber mutable-content");
  // Testmitteilung aus dem Admin: ohne Art und Kennung. Die App (PushCenter.handle) öffnet dann nur sich selbst;
  // mit Art, aber ohne Spot zeigte sie das Pro-Fenster, mit Kennung meldete sie „geöffnet" für eine fremde ID.
  const test = JSON.parse(
    apnsBody({ messageId: null, title: "Testmitteilung", body: "x", payload: { k: null, id: null, s: null, img: null, lvl: "active" } }),
  );
  gleich(test.sg, { m: null, k: null, id: null, s: null, img: null }, "apnsBody Test: sg ganz leer (App öffnet nur sich)");
  const news = JSON.parse(apnsBody({ messageId: "m-9", title: "T", body: "B", payload: { k: "news", id: null, s: null, img: null, lvl: "active", ev: "ev-1" } }));
  gleich([news.sgEvent, news.aps["thread-id"], news.sg.k], ["ev-1", "news", "news"], "apnsBody Neuigkeit mit Event: sgEvent oben (wie Event-Erinnerung), eigener Stapel");
  gleich("sgEvent" in JSON.parse(apnsBody(msg("active", null))), false, "apnsBody ohne Event: kein sgEvent");
  const newsBare = JSON.parse(apnsBody({ messageId: "m-8", title: "T", body: "B", payload: { k: "news", id: null, s: null, img: null, lvl: "active", ev: null } }));
  gleich([newsBare.sg.k, newsBare.sg.m, newsBare.aps["thread-id"]], [null, "m-8", "news"], "apnsBody Neuigkeit ohne Ziel: ohne Art (App öffnet nur sich, kein Pro-Fenster), meldet geöffnet");
  const newsSpot = JSON.parse(apnsBody({ messageId: "m-7", title: "T", body: "B", payload: { k: "news", id: "sp", s: "slug", img: null, lvl: "active", ev: null } }));
  gleich([newsSpot.sg.k, newsSpot.sg.s], ["news", "slug"], "apnsBody Neuigkeit mit Spot: Slug bleibt");
  gleich([test.aps["thread-id"], test.aps.sound], ["test", "default"], "apnsBody Test: eigener Stapel, mit Ton");

  const voll = { APNS_KEY_ID: "KEY123", APNS_TEAM_ID: "TEAM456", APNS_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----" };
  const cfg = apnsConfig(voll);
  gleich(cfg, { keyId: "KEY123", teamId: "TEAM456", privateKey: "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----", topic: "com.salzguide.app" }, "apnsConfig: vollständig, \\n wird Zeilenumbruch, Standard-Topic");
  gleich(apnsConfig({ ...voll, APNS_TOPIC: "com.x.y" })?.topic, "com.x.y", "apnsConfig: eigenes Topic");
  gleich(apnsConfig({ ...voll, APNS_TOPIC: "  " })?.topic, "com.salzguide.app", "apnsConfig: leeres Topic -> Standard");
  for (const k of ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY"]) {
    gleich(apnsConfig({ ...voll, [k]: undefined }), null, `apnsConfig: ${k} fehlt -> null`);
    gleich(apnsConfig({ ...voll, [k]: "  " }), null, `apnsConfig: ${k} leer -> null`);
  }
  gleich(apnsConfig({}), null, "apnsConfig: nichts gesetzt -> null");

  // JWT mit Wegwerf-Schlüssel
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const c = apnsConfig({ APNS_KEY_ID: "KEY123", APNS_TEAM_ID: "TEAM456", APNS_PRIVATE_KEY: pem.replace(/\n/g, "\\n") });
  pruefe(c !== null && c.privateKey === pem.trim(), "apnsConfig: PEM mit „\\n“ als Text kommt wieder als PEM heraus");
  const now = Date.parse("2026-12-08T10:00:00.999Z");
  const jwt = apnsJwt({ keyId: "KEY123", teamId: "TEAM456", privateKey: pem, topic: "t" }, now);
  const teile = jwt.split(".");
  gleich(teile.length, 3, "apnsJwt: drei Teile");
  const kopf = JSON.parse(Buffer.from(teile[0], "base64url").toString());
  const inhalt = JSON.parse(Buffer.from(teile[1], "base64url").toString());
  gleich(kopf, { alg: "ES256", kid: "KEY123" }, "apnsJwt: Kopf alg ES256 und kid");
  gleich(inhalt, { iss: "TEAM456", iat: Math.floor(now / 1000) }, "apnsJwt: iss = Team, iat in ganzen Sekunden");
  const sig = Buffer.from(teile[2], "base64url");
  gleich(sig.length, 64, "apnsJwt: Signatur ist r||s mit 64 Byte (ieee-p1363)");
  const pub = publicKey;
  const pruefer = (input: string) => createVerify("SHA256").update(input).verify({ key: pub, dsaEncoding: "ieee-p1363" }, sig);
  pruefe(pruefer(`${teile[0]}.${teile[1]}`), "apnsJwt: Signatur stimmt mit dem öffentlichen Schlüssel überein");
  pruefe(!pruefer(`${teile[0]}.${teile[1]}x`), "apnsJwt: veränderter Inhalt -> Signatur ungültig (Gegenprobe)");
  pruefe(!teile.join("").includes("="), "apnsJwt: base64url ohne Auffüllzeichen");
}

// ═══ 6b. Fahrplan (Migration 0093) ══════════════════════════════════════════════════════
abschnitt("6b. Fahrplan und Einmal-Tickets");
{
  const abends = new Date("2026-12-29T17:30:00Z"); // 18:30 Wien
  gleich([planTooLate(new Date("2026-12-29T17:10:00Z"), abends), planTooLate(new Date("2026-12-29T19:29:59Z"), abends)], [false, false], "planTooLate: bis zwei Stunden nach der Sendezeit wird geplant");
  gleich([planTooLate(new Date("2026-12-29T19:30:00Z"), abends), planTooLate(new Date("2026-12-29T21:51:00Z"), abends)], [true, true], "planTooLate: danach nicht mehr (Lauf um 22:51 am 29.12.2026)");

  // Nachfrage kurz vor der Sendezeit: Lief die Planung dieser Hälfte, und kam das Wetter?
  const um = (z: string) => new Date(z);
  const beat = (last: string, wetterUm: string | null = last) => ({ last_run_at: last, detail: { wetterUm } });
  gleich(planProblem(um("2026-12-30T07:20:05Z"), beat("2026-12-30T07:10:09Z")), null, "planProblem: 8:20, Planung um 8:10 mit Wetter -> gut");
  gleich(planProblem(um("2026-12-30T07:20:05Z"), beat("2026-12-30T07:12:00Z", "2026-12-30T06:10:30Z")), null, "planProblem: letzter Lauf ohne Wetter, der erste hatte es -> gut");
  gleich(planProblem(um("2026-12-30T07:20:05Z"), beat("2026-12-29T17:10:00Z")), "missed", "planProblem: Vormittag ganz ausgefallen");
  gleich(planProblem(um("2026-12-30T17:20:05Z"), beat("2026-12-30T07:10:00Z")), "missed", "planProblem: Abend ganz ausgefallen");
  gleich(planProblem(um("2026-12-30T17:20:05Z"), beat("2026-12-30T17:13:00Z", "2026-12-30T07:10:00Z")), "no_weather", "planProblem: Abend dreimal ohne Wetter");
  gleich(planProblem(um("2026-12-30T17:20:05Z"), beat("2026-12-30T17:13:00Z", null)), "no_weather", "planProblem: noch nie Wetter");
  gleich([planProblem(um("2026-12-30T07:20:05Z"), null), planProblem(um("2027-07-15T06:20:00Z"), beat("2027-07-15T06:10:00Z"))], ["missed", null], "planProblem: noch nie gelaufen; Sommerzeit stimmt");
  gleich(["2026-12-30T07:10:05Z", "2026-12-30T07:30:05Z", "2026-12-30T11:00:00Z", "2026-12-30T17:10:00Z", "2026-12-30T17:40:00Z"].map((z) => planProblem(um(z), null)), [null, null, null, null, null], "planProblem: fragt nur im einen Lauf vor der Sendezeit");

  // Der Wächter: Ticket nur für die zwei Push-Läufe, nur in Ticketform, nur wenn die Datenbank ja sagt.
  const vorher = { fetch: globalThis.fetch, env: { ...process.env } };
  process.env.CRON_SECRET = "pruef-geheimnis";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://pruefung.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "pruef-schluessel";
  const gefragt: unknown[] = [];
  let antwortet: () => Response = () => new Response("false", { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const adresse = String(url instanceof Request ? url.url : url);
    if (!adresse.includes("/rpc/claim_cron_ticket")) return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    gefragt.push(JSON.parse(String(init?.body)));
    return antwortet();
  }) as typeof fetch;
  const ja = () => new Response("true", { status: 200, headers: { "content-type": "application/json" } });
  const darf = async (job: string, token?: string) =>
    (await guardCron(new Request(`https://x.invalid/api/cron/${job}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }), job)).ok;
  const ticket = "ab".repeat(32);
  try {
    gleich([await darf("push-plan", "pruef-geheimnis"), gefragt.length], [true, 0], "Wächter: CRON_SECRET gilt weiter, ohne die Datenbank zu fragen");
    gleich([await darf("push-plan"), await darf("push-plan", "falsch"), await darf("push-plan", ticket.toUpperCase()), await darf("push-plan", ticket + "0"), gefragt.length], [false, false, false, false, 0], "Wächter: ohne Ticketform kein Zugang und keine Abfrage");
    antwortet = ja;
    gleich([await darf("cleanup", ticket), await darf("events", ticket), gefragt.length], [false, false, 0], "Wächter: Tickets öffnen nur die Push-Läufe");
    gleich([await darf("push-send", ticket), gefragt], [true, [{ p_job: "push-send", p_ticket: ticket }]], "Wächter: gültiges Ticket öffnet genau seinen Lauf");
    antwortet = () => new Response("false", { status: 200, headers: { "content-type": "application/json" } });
    gleich(await darf("push-send", ticket), false, "Wächter: verbrauchtes Ticket wird abgelehnt");
    antwortet = () => new Response(JSON.stringify({ code: "PGRST202", message: "fehlt" }), { status: 404, headers: { "content-type": "application/json" } });
    gleich(await darf("push-send", ticket), false, "Wächter: fehlt die Migration, bleibt zu");
    antwortet = () => { throw new Error("Netz weg"); };
    gleich(await darf("push-send", ticket), false, "Wächter: Datenbank weg, bleibt zu");
    antwortet = ja;
    delete process.env.CRON_SECRET;
    gleich(await darf("push-send", ticket), false, "Wächter: ohne CRON_SECRET kommt niemand durch, auch kein Ticket");

    // Verfall wird gemeldet, auch wenn der Lauf danach wegen der Ruhezeit endet (22 Uhr).
    process.env.PUSH_MODE = "live";
    const zeilen: string[] = [];
    const konsole = console.error;
    console.error = (...a: unknown[]) => void zeilen.push(a.join(" "));
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      const adresse = String(url instanceof Request ? url.url : url);
      const verfall = init?.method === "PATCH" && String(init.body).includes("expired");
      return new Response("[]", { status: 200, headers: { "content-type": "application/json", "content-range": verfall && adresse.includes("push_messages") ? "0-2/3" : "*/0" } });
    }) as typeof fetch;
    const lauf = await runSend(new Date("2026-12-29T21:00:00Z"));
    console.error = konsole;
    gleich([lauf.expired, lauf.outOfHours, zeilen.filter((z) => z.includes("app/push_expired")).length], [3, true, 1], "runSend: Verfall wird auch in der Ruhezeit gemeldet, genau einmal");
  } finally {
    globalThis.fetch = vorher.fetch;
    process.env = vorher.env;
  }
}

// ═══ 7. geosphere ════════════════════════════════════════════════════════════════════════
abschnitt("7. geosphere");
{
  const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `p${i}`, lat: 47 + i * 0.001, lng: 13 + i * 0.001 }));
  const stamps = ["2026-12-08T09:00+00:00", "2026-12-08T10:00+00:00", "2026-12-08T11:00+00:00"];
  const feature = (i: number) => ({
    properties: { parameters: { sund: { data: [i, 4000, null] }, tcc: { data: [i, i, i] }, "2t": { data: [-1, 0, 1] }, "2r": { data: [50, 60, 70] }, tp: { data: [-0.5, 0.2, 0.3] }, sf: { data: [0, 0.1, null] } } },
  });
  const body = (n: number) => ({ reference_time: "2026-12-08T06:00+00:00", timestamps: stamps, features: Array.from({ length: n }, (_, i) => feature(i)) });

  const r = parseGeoJson(body(2), pts(2));
  pruefe(r !== null, "parseGeoJson: gültige Antwort wird angenommen");
  gleich(r?.referenceTime, "2026-12-08T06:00+00:00", "parseGeoJson: referenceTime");
  const s1 = r?.series.get("p1");
  gleich(s1?.tcc, [1, 1, 1], "parseGeoJson: Features gehören in Reihenfolge zu den Punkten");
  gleich(s1?.t, stamps.map((x) => Date.parse(x)), "parseGeoJson: Zeitstempel als ms");
  gleich(s1?.sund, [1, 3600, 0], "parseGeoJson: Sonne auf 0..3600 begrenzt, null -> 0");
  gleich(s1?.tp, [0, 0.2, 0.3], "parseGeoJson: negativer Niederschlag -> 0");
  gleich([s1?.t2, s1?.rh, s1?.sf], [[-1, 0, 1], [50, 60, 70], [0, 0.1, 0]], "parseGeoJson: 2t, 2r, sf zugeordnet (null -> 0)");
  gleich(parseGeoJson(body(3), pts(2)), null, "parseGeoJson: falsche Anzahl Features -> null");
  gleich(parseGeoJson(body(1), pts(2)), null, "parseGeoJson: zu wenige Features -> null");
  gleich([parseGeoJson(null, pts(1)), parseGeoJson("x", pts(1)), parseGeoJson({}, pts(1)), parseGeoJson({ timestamps: [], features: "x" }, pts(1))], [null, null, null, null], "parseGeoJson: Unsinn -> null");
  gleich(parseGeoJson({ timestamps: ["kaputt"], features: [feature(0)] }, pts(1)), null, "parseGeoJson: unlesbarer Zeitstempel -> null");
  gleich(parseGeoJson({ timestamps: stamps, features: [{}] }, pts(1))?.series.get("p0")?.t, [], "parseGeoJson: Feature ohne Werte -> keine Stunde (nie Nullen, die nach klarer Sicht aussehen)");
  const luecke = { properties: { parameters: { sund: { data: [3600, 3600, 3600] }, tcc: { data: [0, null, 10] }, "2t": { data: [5, 5, null] }, "2r": { data: [40, 40, 40] }, tp: { data: [0, 0, 0] }, sf: { data: [0, 0, 0] } } } };
  const sl = parseGeoJson({ timestamps: stamps, features: [luecke] }, pts(1))?.series.get("p0");
  gleich([sl?.t, sl?.tcc, sl?.sund], [[Date.parse(stamps[0])], [0], [3600]], "parseGeoJson: Stunde ohne Wolken oder Temperatur fällt ganz weg");
  const w = windowStats(sl!, Date.parse(stamps[0]) - 3_600_000, Date.parse(stamps[2]));
  gleich(w.hours, 1, "windowStats zählt nur Stunden mit Werten (Fenster mit Lücken gilt als zu dünn)");
  gleich(parseGeoJson({ timestamps: stamps, features: [feature(0)] }, pts(1))?.referenceTime, null, "parseGeoJson: ohne reference_time -> null");

  const u = new URL(forecastUrl(pts(3)));
  gleich(u.origin + u.pathname, "https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/nwp-v2-1h-1km", "forecastUrl: Basis-URL");
  gleich(u.searchParams.get("parameters"), "sund,tcc,2t,2r,tp,sf", "forecastUrl: Parameter");
  gleich(u.searchParams.getAll("lat_lon"), ["47.0000,13.0000", "47.0010,13.0010", "47.0020,13.0020"], "forecastUrl: ein lat_lon je Punkt, 4 Nachkommastellen, Reihenfolge");
  gleich(u.searchParams.get("output_format"), "geojson", "forecastUrl: geojson");

  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  /** Fake-fetch: antwortet mit so vielen Features, wie lat_lon in der URL stehen; tcc = Index aus der Breite. */
  const antwort = (url: string) => {
    const ll = new URL(url).searchParams.getAll("lat_lon");
    return { reference_time: "2026-12-08T06:00+00:00", timestamps: stamps, features: ll.map((s) => feature(Math.round((Number(s.split(",")[0]) - 47) * 1000))) };
  };
  const mitZaehler = (handler: (n: number, url: string) => Response) => {
    const urls: string[] = [];
    const f = async (url: string) => handler(urls.push(url), url);
    return { f, urls };
  };

  {
    const { f, urls } = mitZaehler((_n, url) => json(antwort(url)));
    const res = await fetchForecast(pts(3), f);
    gleich([urls.length, res.series.size, res.missing, res.referenceTime], [1, 3, [], "2026-12-08T06:00+00:00"], "fetchForecast Erfolg: 1 Abruf, 3 Reihen, nichts fehlt");
    gleich(res.series.get("p2")?.tcc[0], 2, "fetchForecast: Reihe dem richtigen Schlüssel zugeordnet");
  }
  {
    const { f, urls } = mitZaehler((n, url) => (n === 1 ? json({}, 429) : json(antwort(url))));
    const res = await fetchForecast(pts(2), f);
    gleich([urls.length, res.series.size, res.missing], [2, 2, []], "fetchForecast: 429, dann Erfolg -> 2 Abrufe, alles da");
  }
  {
    const { f, urls } = mitZaehler(() => json({}, 500));
    const res = await fetchForecast(pts(2), f);
    gleich([urls.length, res.series.size, res.missing], [3, 0, ["p0", "p1"]], "fetchForecast: immer 500 -> 3 Abrufe, beide Punkte in missing, wirft nicht");
  }
  {
    const { f, urls } = mitZaehler((n, url) => (n < 3 ? json({}, 503) : json(antwort(url))));
    const res = await fetchForecast(pts(2), f);
    gleich([urls.length, res.missing], [3, []], "fetchForecast: zweimal 503, dann Erfolg -> alles da");
  }
  {
    // Zeitbudget: Antwortet niemand, endet der Lauf nach dem Budget und fragt nicht weiter.
    const urls: string[] = [];
    const haengt = (url: string, init?: RequestInit) => {
      urls.push(url);
      return new Promise<Response>((_, nein) => init?.signal?.addEventListener("abort", () => nein(new Error("Zeit um"))));
    };
    const t0 = Date.now();
    const halt = setInterval(() => {}, 50); // AbortSignal.timeout allein hält Node nicht am Leben
    const res = await fetchForecast(pts(POINTS_PER_REQUEST + 1), haengt, 300);
    clearInterval(halt);
    gleich([urls.length, res.missing.length], [1, POINTS_PER_REQUEST + 1], "fetchForecast: Budget um -> kein weiterer Abruf, alles in missing");
    pruefe(Date.now() - t0 < 4_000, "fetchForecast: Budget begrenzt die Dauer");
    pruefe(FORECAST_BUDGET_MS <= 200_000, "Budget lässt dem Planer Zeit (maxDuration 300 s)");
  }
  {
    const { f, urls } = mitZaehler(() => json({}, 400));
    const res = await fetchForecast(pts(1), f);
    gleich([urls.length, res.missing], [1, ["p0"]], "fetchForecast: 400 wird nicht wiederholt");
  }
  {
    const { f, urls } = mitZaehler((_n, url) => json({ ...antwort(url), features: antwort(url).features.slice(1) }));
    const res = await fetchForecast(pts(3), f);
    gleich([urls.length, res.series.size, res.missing], [1, 0, ["p0", "p1", "p2"]], "fetchForecast: falsche Feature-Anzahl -> alles missing, kein Wiederholen");
  }
  {
    const { f } = mitZaehler(() => { throw new Error("Netz weg"); });
    const res = await fetchForecast(pts(1), f as unknown as (u: string) => Promise<Response>);
    gleich(res.missing, ["p0"], "fetchForecast: fetch wirft -> missing, kein Absturz");
  }
  {
    const n = POINTS_PER_REQUEST * 2 + 5;
    const { f, urls } = mitZaehler((_c, url) => json(antwort(url)));
    const res = await fetchForecast(pts(n), f);
    gleich(urls.map((u) => new URL(u).searchParams.getAll("lat_lon").length), [POINTS_PER_REQUEST, POINTS_PER_REQUEST, 5], `fetchForecast: ${n} Punkte werden in Stücke zu ${POINTS_PER_REQUEST} geteilt`);
    gleich([res.series.size, res.missing.length, res.series.get(`p${n - 1}`)?.tcc[0]], [n, 0, n - 1], "fetchForecast: Chunking: alle Reihen da, letzte richtig zugeordnet");
  }
  {
    const { f } = mitZaehler((c, url) => (c === 2 ? json({}, 400) : json(antwort(url))));
    const res = await fetchForecast(pts(POINTS_PER_REQUEST + 3), f);
    gleich([res.series.size, res.missing], [POINTS_PER_REQUEST, ["p40", "p41", "p42"]], "fetchForecast: zweites Stück scheitert -> nur dessen Punkte in missing");
  }
  {
    const { f, urls } = mitZaehler((_c, url) => json(antwort(url)));
    const res = await fetchForecast([...pts(2), { key: "bad", lat: Number.NaN, lng: 13 }], f);
    gleich([urls.length, res.series.size, res.missing], [1, 2, ["bad"]], "fetchForecast: Punkt mit NaN wird nicht abgerufen, steht in missing");
  }
  gleich((await fetchForecast([], async () => json({}))).series.size, 0, "fetchForecast: keine Punkte -> leeres Ergebnis");
}

// ── Neuigkeiten: Texte und Übersetzungen (news-config, Server und Admin prüfen gleich) ──────────────────
{
  const de = { title: "Krampuslauf heute", body: "Heute um 18:00 im Zentrum." };
  const ok = (l: string, title: string, body: string) => ({ [l]: { title, body } });
  const all: Record<string, { title: string; body: string }> = { de };
  for (const l of NEWS_LANGS) if (l !== "de") all[l] = { title: `T ${l}`, body: `Text ${l}` };
  all.zh = { title: "今天克朗普斯游行", body: "今天18:00市中心。" };
  all.ko = { title: "오늘 크람푸스 행렬", body: "오늘 18:00 중심가." };
  pruefe(checkNewsTexts(all, NEWS_LANGS).ok, "Neuigkeit: alle 13 Sprachen passend = ok");
  const { en: _en, ...ohneEn } = all;
  void _en;
  const r1 = checkNewsTexts(ohneEn, NEWS_LANGS);
  gleich(!r1.ok && r1.problems.en, "fehlt", "Neuigkeit: fehlende Sprache sperrt das Senden (kein stiller Rückfall)");
  const r2 = checkNewsTexts({ ...all, ...ok("it", "T", de.body) }, NEWS_LANGS);
  gleich(!r2.ok && r2.problems.it, "noch Deutsch", "Neuigkeit: deutscher Text in einer Übersetzung wird erkannt");
  gleich(checkNewsTexts({ ...all, de: { title: "Krampus", body: "Residenzplatz, 18:00" }, ...ok("it", "Krampus oggi", "Residenzplatz, 18:00") }, NEWS_LANGS).ok, true, "Neuigkeit: kurzer gleicher Text (Ort, Uhrzeit) ist kein Fehler");
  const r3 = checkNewsTexts({ ...all, ...ok("zh", "Krampus today", "Today 18:00") }, NEWS_LANGS);
  gleich(!r3.ok && r3.problems.zh, "keine chinesische Schrift", "Neuigkeit: Chinesisch ohne chinesische Schrift");
  const r4 = checkNewsTexts({ ...all, ...ok("ko", "Krampus", "Heute") }, NEWS_LANGS);
  gleich(!r4.ok && !!r4.problems.ko, true, "Neuigkeit: Koreanisch ohne Hangul");
  const r5 = checkNewsTexts({ ...all, ...ok("fr", "今天", "今天18:00") }, NEWS_LANGS);
  gleich(!r5.ok && r5.problems.fr, "fremde Schrift", "Neuigkeit: chinesische Zeichen im Französischen");
  const r6 = checkNewsTexts({ ...all, xx: { title: "a", body: "b" } }, NEWS_LANGS);
  gleich(!r6.ok && r6.problems.xx, "unbekannte Sprache", "Neuigkeit: unbekannte Sprache abgelehnt");
  gleich(cleanNewsText({ title: "A\nB", body: "x" }), null, "Neuigkeit: Zeilenumbruch im Titel abgelehnt");
  gleich(cleanNewsText({ title: "**Fett**", body: "x" }), null, "Neuigkeit: Markdown abgelehnt");
  gleich(cleanNewsText({ title: "  Titel ", body: " Text " }), { title: "Titel", body: "Text" }, "Neuigkeit: Leerraum wird abgeschnitten");
  gleich(cleanNewsText({ title: "", body: "x" }), null, "Neuigkeit: leerer Titel abgelehnt");
  gleich(displayWidth("Abc"), 3, "Breite: lateinisch 1 je Zeichen");
  gleich(displayWidth("今天"), 4, "Breite: Chinesisch doppelt");
  gleich(displayWidth("오늘"), 4, "Breite: Koreanisch doppelt");
  gleich(displayWidth("🎧 A"), 4, "Breite: Emoji doppelt");
  gleich(cleanNewsText({ title: "今".repeat(25), body: "x" }) !== null, true, "Neuigkeit: 25 chinesische Zeichen Titel = Breite 50, erlaubt");
  gleich(cleanNewsText({ title: "今".repeat(26), body: "x" }), null, "Neuigkeit: 26 chinesische Zeichen Titel = zu breit");
  gleich(cleanNewsText({ title: "T", body: "가".repeat(76) }), null, "Neuigkeit: 76 koreanische Zeichen Text = zu breit");
  gleich(cleanNewsText({ title: "T".repeat(50), body: "x".repeat(150) }) !== null, true, "Neuigkeit: 50/150 lateinisch erlaubt");
  gleich(cleanNewsText({ title: "T".repeat(51), body: "x" }), null, "Neuigkeit: 51 Zeichen Titel abgelehnt");
}

console.log(`\n${gesamt - fehler} von ${gesamt} Prüfungen bestanden.`);
if (fehler > 0) {
  console.log(`${fehler} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
