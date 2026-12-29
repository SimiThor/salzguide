// Neuigkeiten (docs/43): Grenzen und Schalter, die Server und Admin-Oberfläche teilen. Ohne server-only.

/** Was am Sperrbildschirm sicher ganz zu sehen ist (Richtwert für den Vorschlag und den Zähler im Admin). */
export const NEWS_SOFT = { title: 32, body: 110 } as const;
/** Übersetzte Titel: Ab hier schneidet iOS am Sperrbildschirm das Ende ab (eine Zeile neben App-Symbol und Uhrzeit).
 *  Die Übersetzung soll darunter bleiben, der Admin sieht längere markiert. */
export const NEWS_TITLE_LOCKSCREEN = 36;
/** Darüber wird nicht gesendet, in keiner Sprache (Datenbank erlaubt 120/240, Apple schneidet vorher ab). */
export const NEWS_HARD = { title: 50, body: 150 } as const;

/**
 * Planen für später erst, wenn der neue Zeitplan (Migration 0093, alle 10 Minuten von 8 bis 21 Uhr) sich live
 * bewährt hat und die übrigen Punkte aus docs/43 erledigt sind (überfällige melden, Eingabe als Wiener Zeit).
 * Bis dahin gibt es nur „Sofort", das in der Admin-Aktion selbst verteilt und verschickt.
 */
export const NEWS_SCHEDULING_READY = false;

export type NewsText = { title: string; body: string };

/** Alle Sprachen, die eine Neuigkeit braucht: jede App-Sprache, Deutsch zuerst. */
export { LOCALE_CODES as NEWS_LANGS } from "@/i18n/locales";

/** Breite am Bildschirm in „lateinischen Zeichen": Chinesisch, Koreanisch, Vollbreite und Emoji zählen doppelt.
 *  Ein Titel aus 25 chinesischen Zeichen ist so breit wie 50 lateinische. */
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += WIDE.test(ch) ? 2 : 1;
  return w;
}
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;

const CJK = /[\u3400-\u9fff]/;
const HANGUL = /[\uac00-\ud7af]/;

/**
 * Einen Text (Titel + Text) säubern und prüfen. null = unbrauchbar: leer, zu lang, Zeilenumbruch oder
 * Auszeichnung (Markdown, HTML), die am Sperrbildschirm roh dastünde.
 */
export function cleanNewsText(t: unknown): NewsText | null {
  if (!t || typeof t !== "object") return null;
  const { title, body } = t as { title?: unknown; body?: unknown };
  if (typeof title !== "string" || typeof body !== "string") return null;
  const tt = title.trim();
  const bb = body.trim();
  if (!tt || !bb || displayWidth(tt) > NEWS_HARD.title || displayWidth(bb) > NEWS_HARD.body) return null;
  if (/[\r\n]/.test(tt + bb) || /\*\*|__|<\/?[a-z]|^#/i.test(tt + " " + bb)) return null;
  return { title: tt, body: bb };
}

/**
 * Passt dieser Text zur Sprache? Ein Grund, wenn nicht. Fängt die Fehler, die man sieht: Deutsch stehen
 * gelassen, Chinesisch/Koreanisch ohne ihre Schrift, chinesische Zeichen in einer anderen Sprache.
 * Den Rest (Ton, Grammatik) prüft der Mensch, der die Liste liest.
 */
export function translationProblem(lang: string, t: NewsText, de: NewsText): string | null {
  const all = `${t.title} ${t.body}`;
  if (lang === "de") return null;
  // Gleicher Text wie Deutsch, aber nur bei einem ganzen Satz: „Residenzplatz, 18:00" darf gleich bleiben.
  if (t.body === de.body && de.body.split(/\s+/).length >= 4) return "noch Deutsch";
  if (lang === "zh" && !CJK.test(all)) return "keine chinesische Schrift";
  if (lang === "ko" && !HANGUL.test(all)) return "keine koreanische Schrift";
  if (lang !== "zh" && lang !== "ko" && (CJK.test(all) || HANGUL.test(all))) return "fremde Schrift";
  return null;
}

/**
 * Alle Sprachen einer Neuigkeit prüfen (Server vor dem Speichern, Admin vor dem Senden). Gesendet wird nur,
 * wenn JEDE App-Sprache einen eigenen, passenden Text hat: kein stiller Rückfall auf Englisch oder Deutsch.
 */
export function checkNewsTexts(
  raw: unknown,
  langs: readonly string[],
): { ok: true; texts: Record<string, NewsText> } | { ok: false; problems: Record<string, string> } {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const texts: Record<string, NewsText> = {};
  const problems: Record<string, string> = {};
  const de = cleanNewsText(src.de);
  if (!de) return { ok: false, problems: { de: "fehlt oder zu lang" } };
  for (const l of langs) {
    const t = l === "de" ? de : cleanNewsText(src[l]);
    if (!t) {
      problems[l] = src[l] === undefined ? "fehlt" : "leer, zu lang oder mit Zeilenumbruch";
      continue;
    }
    const p = translationProblem(l, t, de);
    if (p) problems[l] = p;
    else texts[l] = t;
  }
  for (const k of Object.keys(src)) if (!langs.includes(k)) problems[k] = "unbekannte Sprache";
  return Object.keys(problems).length ? { ok: false, problems } : { ok: true, texts };
}
