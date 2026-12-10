"use server";

// Neuigkeiten aus dem Admin (docs/43). Jede Aktion beginnt mit requireAdmin: Server-Actions sind offene
// POST-Endpunkte, das Admin-Layout schützt sie nicht. Alles, was hier ankommt, ist ungeprüft und wird geprüft.

import { requireAdmin } from "./admin-guard";
import { logAdminAction, logOps } from "./ops";
import { createServiceClient } from "./supabase/service";
import { userRateLimit } from "./user-rate-limit";
import { viennaDay } from "./vienna-day";
import { draftNews, translateNews, NEWS_HARD, type NewsTargetFacts, type NewsText } from "./push/news-ai";
import { fanoutDueNews, pushLive, runSend } from "./push/run";
import { inQuietHours } from "./push/timing";
import { checkNewsTexts, cleanNewsText, NEWS_LANGS, NEWS_SCHEDULING_READY } from "./push/news-config";

export type NewsAudience = "all" | "guests" | "locals";
export type NewsTarget = { kind: "event" | "spot"; id: string } | null;
type Fail = { ok: false; error: string; stale?: true };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AUDIENCES = new Set<NewsAudience>(["all", "guests", "locals"]);
/** Erste und letzte erlaubte Sendestunde (Wien). Die Ruhezeit des Versands beginnt um 21 Uhr. */
const SEND_HOURS = { from: 9, until: 20 };
const MAX_AHEAD_DAYS = 60;

const when = new Intl.DateTimeFormat("de-AT", {
  timeZone: "Europe/Vienna",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const dayOnly = new Intl.DateTimeFormat("de-AT", { timeZone: "Europe/Vienna", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
const viennaHour = (d: Date) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Vienna", hour: "2-digit", hourCycle: "h23" }).format(d));

function cleanTarget(t: unknown): NewsTarget | "invalid" {
  if (t === null || t === undefined) return null;
  if (typeof t !== "object") return "invalid";
  const { kind, id } = t as { kind?: unknown; id?: unknown };
  if ((kind !== "event" && kind !== "spot") || typeof id !== "string" || !UUID.test(id)) return "invalid";
  return { kind, id };
}


/** Sendezeit prüfen: null = sofort. Sonst ISO-Zeit in der Zukunft, 9 bis 20 Uhr Wien, höchstens 60 Tage voraus. */
function cleanSendAt(v: unknown, now: Date): Date | null | "invalid" {
  if (v === null || v === undefined) return null;
  if (!NEWS_SCHEDULING_READY) return "invalid";
  if (typeof v !== "string") return "invalid";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "invalid";
  if (d.getTime() < now.getTime() + 60_000 || d.getTime() > now.getTime() + MAX_AHEAD_DAYS * 86_400_000) return "invalid";
  const h = viennaHour(d);
  if (h < SEND_HOURS.from || h > SEND_HOURS.until) return "invalid";
  return d;
}

/** Ziel laden und prüfen: Event veröffentlicht und nicht vorbei, Spot veröffentlicht und frei (kein Pro). */
async function loadTarget(t: NewsTarget): Promise<NewsTargetFacts | "invalid"> {
  if (!t) return null;
  const service = createServiceClient();
  if (t.kind === "event") {
    const { data } = await service
      .from("events")
      .select("title, starts_at, ends_at, all_day, location_name, status")
      .eq("id", t.id)
      .maybeSingle();
    if (!data || data.status !== "published") return "invalid";
    const end = new Date((data.ends_at as string | null) ?? (data.starts_at as string)).getTime();
    if (end < Date.now() - 12 * 3_600_000) return "invalid";
    const start = new Date(data.starts_at as string);
    return {
      kind: "event",
      title: data.title as string,
      when: data.all_day ? dayOnly.format(start) : when.format(start),
      place: (data.location_name as string | null) ?? null,
    };
  }
  const { data } = await service.from("spots").select("status, is_pro").eq("id", t.id).maybeSingle();
  if (!data || data.status !== "published" || data.is_pro) return "invalid";
  const { data: tr } = await service
    .from("spot_translations")
    .select("title, location_text")
    .eq("spot_id", t.id)
    .eq("lang", "de")
    .maybeSingle();
  return { kind: "spot", title: (tr?.title as string | undefined) ?? "Spot", area: (tr?.location_text as string | null) ?? null };
}

/** Deutscher KI-Vorschlag aus dem Anlass. */
export async function draftNewsAction(input: {
  source: unknown;
  target: unknown;
  sendAt: unknown;
}): Promise<{ ok: true; text: NewsText } | Fail> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: "Nicht mehr angemeldet." };
  if (!(await userRateLimit(gate.userId, "push-news-ai", 3600, 40))) return { ok: false, error: "Zu viele Vorschläge in einer Stunde." };
  const source = typeof input.source === "string" ? input.source.trim() : "";
  if (source.length < 3 || source.length > 2000) return { ok: false, error: "Schreib kurz, worum es geht." };
  const target = cleanTarget(input.target);
  if (target === "invalid") return { ok: false, error: "Ziel ungültig." };
  const now = new Date();
  const sendAt = cleanSendAt(input.sendAt, now);
  if (sendAt === "invalid") return { ok: false, error: "Sendezeit: zwischen 9 und 20 Uhr, in der Zukunft." };
  const facts = await loadTarget(target);
  if (facts === "invalid") return { ok: false, error: "Das Event ist vorbei oder nicht veröffentlicht, bzw. der Spot ist nicht frei." };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "KI-Schlüssel fehlt auf dem Server." };
  const text = await draftNews({ source, target: facts, sendAt: when.format(sendAt ?? now), today: dayOnly.format(now) }, key);
  if (!text) return { ok: false, error: "Die KI hat gerade nicht geantwortet. Noch einmal versuchen." };
  return { ok: true, text };
}

/** Freigegebene deutsche Fassung in alle Sprachen übersetzen. */
export async function translateNewsAction(
  de: unknown,
  only?: unknown,
): Promise<{ ok: true; texts: Record<string, NewsText>; failed: string[]; day: string } | Fail> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: "Nicht mehr angemeldet." };
  if (!(await userRateLimit(gate.userId, "push-news-ai", 3600, 40))) return { ok: false, error: "Zu viele Anfragen in einer Stunde." };
  const text = cleanNewsText(de);
  if (!text) return { ok: false, error: `Titel höchstens ${NEWS_HARD.title}, Text höchstens ${NEWS_HARD.body} Zeichen.` };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "KI-Schlüssel fehlt auf dem Server." };
  const langs = Array.isArray(only) ? only.filter((l): l is string => typeof l === "string" && NEWS_LANGS.includes(l)) : undefined;
  const out = await translateNews(text, key, langs);
  if (!out) return { ok: false, error: "Übersetzen hat nicht geklappt. Noch einmal versuchen." };
  // Der Wiener Tag der Übersetzung: „heute", „morgen" im Text gelten für diesen Tag (scheduleNewsAction prüft).
  return { ok: true, ...out, day: viennaDay() };
}

/** Wie viele Geräte bekämen sie (für die Rückfrage vor dem Senden)? */
export async function newsReachAction(input: {
  audience: unknown;
  sendAt: unknown;
}): Promise<{ ok: true; reach: number; paused: number; busy: number } | Fail> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: "Nicht mehr angemeldet." };
  const audience = input.audience as NewsAudience;
  if (!AUDIENCES.has(audience)) return { ok: false, error: "Zielgruppe ungültig." };
  const now = new Date();
  const sendAt = cleanSendAt(input.sendAt, now);
  if (sendAt === "invalid") return { ok: false, error: "Sendezeit ungültig." };
  const { data, error } = await createServiceClient().rpc("push_news_reach", {
    p_audience: audience,
    p_day: viennaDay(sendAt ?? now),
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return { ok: false, error: "Zählen ging nicht." };
  return { ok: true, reach: row.reach ?? 0, paused: row.paused ?? 0, busy: row.busy ?? 0 };
}

/**
 * Planen oder sofort senden. Prüft ALLES noch einmal (der Browser kann lügen): Texte je Sprache, Zielgruppe,
 * Ziel, Sendezeit. Sofort: verteilt gleich und startet den Versand selbst, ohne auf den Zeitplan zu warten.
 */
export async function scheduleNewsAction(input: {
  source: unknown;
  texts: unknown;
  audience: unknown;
  target: unknown;
  sendAt: unknown;
  /** Wiener Tag, an dem der Text übersetzt (freigegeben) wurde. */
  textDay: unknown;
}): Promise<{ ok: true; id: string; planned: number | null; live: boolean; sent: boolean } | Fail> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: "Nicht mehr angemeldet." };
  if (!(await userRateLimit(gate.userId, "push-news-send", 3600, 6))) return { ok: false, error: "Zu viele Neuigkeiten in einer Stunde." };

  const source = typeof input.source === "string" ? input.source.trim() : "";
  if (source.length < 1 || source.length > 2000) return { ok: false, error: "Anlass fehlt." };
  const audience = input.audience as NewsAudience;
  if (!AUDIENCES.has(audience)) return { ok: false, error: "Zielgruppe ungültig." };
  const target = cleanTarget(input.target);
  if (target === "invalid" || (await loadTarget(target)) === "invalid") {
    return { ok: false, error: "Das Event ist vorbei oder nicht veröffentlicht, bzw. der Spot ist nicht frei." };
  }
  const now = new Date();
  const sendAt = cleanSendAt(input.sendAt, now);
  if (sendAt === "invalid") return { ok: false, error: "Sendezeit: zwischen 9 und 20 Uhr, in der Zukunft." };
  if (sendAt === null && (inQuietHours(now) || viennaHour(now) < SEND_HOURS.from || viennaHour(now) > SEND_HOURS.until)) {
    return { ok: false, error: "Sofort geht nur zwischen 9 und 21 Uhr." };
  }

  // Jede App-Sprache braucht ihren eigenen, passenden Text: kein stiller Rückfall auf Englisch oder Deutsch.
  const checked = checkNewsTexts(input.texts, NEWS_LANGS);
  if (!checked.ok) {
    return { ok: false, error: `Text fehlt oder passt nicht: ${Object.keys(checked.problems).join(", ")}. Bitte neu übersetzen.` };
  }
  const texts = checked.texts;
  // „Heute", „morgen" stehen im Text: Er muss am Tag seiner Übersetzung hinausgehen, nie am Tag danach
  // (offener Tab über Nacht). Später geplante Neuigkeiten prüft das Planen selbst, sobald es das gibt.
  if (sendAt === null && input.textDay !== viennaDay(now)) {
    return { ok: false, error: "Der Text ist von einem anderen Tag. Bitte prüfen und neu übersetzen.", stale: true };
  }

  const service = createServiceClient();
  const { data, error } = await service
    .from("push_news")
    .insert({
      created_by: gate.userId,
      audience,
      // Sofort: eine halbe Minute zurück, damit eine leicht vorgehende Server-Uhr nicht an „send_at <= now()"
      // in der Datenbank scheitert (dann hinge die Neuigkeit, bis der Zeitplan sie holt).
      send_at: (sendAt ?? new Date(now.getTime() - 30_000)).toISOString(),
      spot_id: target?.kind === "spot" ? target.id : null,
      event_id: target?.kind === "event" ? target.id : null,
      source_text: source,
      texts,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: "Speichern ging nicht." };
  const id = data.id as string;
  await logAdminAction(gate.userId, "push_news_scheduled", { id, audience, sendAt: sendAt?.toISOString() ?? "now", langs: Object.keys(texts).length });

  if (sendAt !== null) return { ok: true, id, planned: null, live: pushLive(), sent: false };
  let planned: number;
  try {
    planned = await fanoutDueNews(new Date(), id);
  } catch (error) {
    await logOps("push_news_failed", { error, group: "fanout-now" });
    // Nicht verteilt: absagen, sonst holte sie der Zeitplan später doch noch, während der Admin neu sendet.
    // Ging die Absage ins Leere, ist sie schon verteilt (Antwort verloren): dann zählt die Liste.
    const { data: undone } = await service
      .from("push_news")
      .update({ status: "canceled", canceled_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "scheduled")
      .select("id");
    return {
      ok: false,
      error: undone?.length ? "Senden ging nicht, nichts verschickt. Bitte noch einmal." : "Unklar, ob sie raus ist. Bitte in der Liste nachsehen.",
    };
  }
  // Nicht verteilt (z. B. Uhren von Server und Datenbank auseinander): absagen statt still liegen lassen.
  const { data: after } = await service.from("push_news").select("status, devices_planned").eq("id", id).single();
  // Hat ein gleichzeitiger push-send sie zuerst verteilt, liefert unser Aufruf 0: die echte Zahl steht in der Zeile.
  if (after?.status === "sent" && typeof after.devices_planned === "number") planned = after.devices_planned;
  if (after?.status === "scheduled") {
    const { data: undone } = await service
      .from("push_news")
      .update({ status: "canceled", canceled_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "scheduled")
      .select("id");
    return {
      ok: false,
      error: undone?.length ? "Senden ging nicht, nichts verschickt. Bitte noch einmal." : "Unklar, ob sie raus ist. Bitte in der Liste nachsehen.",
    };
  }
  // Gleich verschicken. Scheitert das, bleiben die Zeilen geplant (nächster push-send, höchstens 2 h), der
  // Admin sieht es ehrlich: „verteilt", nicht „verschickt".
  const live = pushLive();
  let sent = false;
  if (live && planned > 0) {
    try {
      await runSend();
      sent = true;
    } catch (error) {
      await logOps("push_news_failed", { error, group: "send-now" });
    }
  }
  return { ok: true, id, planned, live, sent };
}

/** Geplante Neuigkeit absagen (nur solange sie noch nicht verteilt ist). */
export async function cancelNewsAction(id: unknown): Promise<{ ok: true } | Fail> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: "Nicht mehr angemeldet." };
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: "Unbekannt." };
  const { data, error } = await createServiceClient()
    .from("push_news")
    .update({ status: "canceled", canceled_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "scheduled")
    .select("id");
  if (error) return { ok: false, error: "Absagen ging nicht." };
  if (!data?.length) return { ok: false, error: "Schon verschickt oder abgesagt." };
  await logAdminAction(gate.userId, "push_news_canceled", { id });
  return { ok: true };
}
