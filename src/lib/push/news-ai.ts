import "server-only";
// KI für Neuigkeiten (docs/43): ein deutscher Vorschlag aus dem Anlass, danach die Übersetzung in alle Sprachen.
// Kein "use server": Die Admin-Aktionen (lib/push-news-actions.ts) rufen das hinter requireAdmin auf.
// Ein Mensch gibt jede Fassung frei (docs/39 §4), die KI schreibt nur Entwürfe.

import { BRAND_VOICE } from "@/lib/brand-voice";
import { fetchWithRetry } from "@/lib/ai-fetch";
import { stripEmDash } from "@/lib/em-dash";
import { localeMeta } from "@/i18n/locales";
import { routing } from "@/i18n/routing";


import { cleanNewsText, translationProblem, NEWS_HARD, NEWS_SOFT, NEWS_TITLE_LOCKSCREEN, type NewsText } from "./news-config";
export type { NewsText };
export { NEWS_HARD, NEWS_SOFT };

/** Vorschlag: neueres Modell, hält die Regeln gegen Ausschmückungen besser (Vergleich 10.12.2026). Es erlaubt keinen
 *  erzwungenen Werkzeug-Aufruf: tool_choice auto, und ohne Werkzeug-Antwort gilt der Vorschlag als gescheitert. */
const DRAFT_MODEL = "claude-sonnet-5-5";
/** Übersetzung: ebenfalls das neuere Modell. Sonnet 4.6 machte Grammatikfehler in cs/sk/pl und liess „Dom"
 *  unübersetzt (Vergleich an fünf Mitteilungen, 10.12.2026). tool_choice auto wie beim Vorschlag. */
const TRANSLATE_MODEL = "claude-sonnet-5-5";

/** Verbindliche Begriffe (Glossare cs/hu/pl/sk, lektoriert 08/2026), nur was in Mitteilungen vorkommt. */
const GLOSSARY = `GLOSSARY (binding):
- Salzburg city / Salzburg province: cs Salcburk / Salcbursko; pl Salzburg / Ziemia Salzburska; sk Salzburg / Salzbursko ("v Salzburgu" = city); hu Salzburg; all others Salzburg.
- Landmarks with an established name are translated (Salzburger Dom / "Dom" = Salzburg Cathedral; it Duomo, fr cathédrale, es/pt catedral, nl Dom, pl katedra, cs katedrála, sk Dóm, hu Dóm, ko 대성당, zh 大教堂). Names of events, huts, mountains, lakes and car parks stay as in German.
- Audio tour: cs audioprohlídka, sk audioprehliadka, pl audioprzewodnik, hu audiotúra. Event: sk podujatie (never "akcia"), hu program (never "akció"). Spot stays "spot".
- Address the reader informally and consistently: cs tykání, sk tykanie, pl "ty", hu tegeződés, ko 반말 throughout (never mix with 요/니다), fr "tu", es "tú", pt "tu"/informal, it "tu", nl "je".
- Grammar and spelling must be flawless; never copy Czech forms into Slovak.`;

const HEADERS = (key: string) => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
  "content-type": "application/json",
});

/** Angaben zum Ziel der Mitteilung, damit der Vorschlag Tag, Uhrzeit und Ort richtig nennt. */
export type NewsTargetFacts =
  | { kind: "event"; title: string; when: string; place: string | null }
  | { kind: "spot"; title: string; area: string | null }
  | null;

const DRAFT_RULES = `
JETZT SCHREIBST DU ETWAS ANDERES: keinen Spot-Text, sondern EINE Mitteilung aufs Handy (Push) der SalzGuide-App.
Am Sperrbildschirm steht ein fetter Titel, darunter ein bis zwei Zeilen Text. Die Regeln oben zu Ton, verbotenen
Wörtern und Grounding gelten weiter.

FORM:
- Titel: höchstens ${NEWS_SOFT.title} Zeichen. Sagt sofort, worum es geht (was, dazu wann oder wo). Kein Punkt am Ende.
  Höchstens ein Emoji ganz vorne, und nur, wenn es etwas sagt (🎄 für einen Christkindlmarkt). Sonst keins.
- Text: höchstens ${NEWS_SOFT.body} Zeichen, ein oder zwei kurze Sätze. Das Konkrete: Tag, Uhrzeit, Ort, was man davon
  hat. Den Titel nicht wiederholen.
- Eine Botschaft. Nicht zwei Dinge in eine Mitteilung packen.
- Du-Form, wie eine Nachricht von einem Freund aus Salzburg. Deutsch, für Gäste aus Deutschland genauso verständlich.

NIE:
- Werbesprache und Druck: "Verpass nicht", "Nur heute", "Jetzt entdecken", "Sei dabei", Ausrufezeichen-Ketten.
- "Neu in der App" oder "Update" als Aufhänger. Es geht um das, was man draußen erlebt.
- Aufforderungen zum Tippen ("Tipp hier", "Mehr in der App", "Schau rein"): Das Tippen ist selbstverständlich.
- Fakten, die nicht im Anlass oder in den Angaben zum Ziel stehen. Fehlt der Tag oder die Uhrzeit, lass sie weg.
- Eigene Ratschläge oder Ausschmückungen, die nicht im Anlass stehen ("warm anziehen", "Kopfhörer rein",
  "früh dort sein", "auf eigene Faust erkunden"). Lieber ein Satz weniger.
- Namen von Personen aus dem Team.

ZEIT: Die Mitteilung kommt zu dem genannten Sendezeitpunkt an. Ist das Ereignis am selben Tag, schreib "heute",
am nächsten Tag "morgen", sonst den Wochentag. Rechne nur mit den angegebenen Daten.

Gib Titel und Text über das Werkzeug "mitteilung" zurück.`;

function toolText(data: unknown, name: string): Record<string, unknown> | null {
  // Abgeschnitten (max_tokens): lieber nichts als eine halbe Antwort.
  if ((data as { stop_reason?: string }).stop_reason === "max_tokens") return null;
  const content = (data as { content?: { type: string; name?: string; input?: unknown }[] }).content ?? [];
  const block = content.find((b) => b.type === "tool_use" && b.name === name);
  return block && typeof block.input === "object" && block.input ? (block.input as Record<string, unknown>) : null;
}

/** Deutscher Vorschlag. null = KI nicht erreichbar oder unbrauchbare Antwort. */
export async function draftNews(
  input: { source: string; target: NewsTargetFacts; sendAt: string; today: string },
  key: string,
): Promise<NewsText | null> {
  const facts =
    input.target?.kind === "event"
      ? `Ziel beim Tippen: Event "${input.target.title}", ${input.target.when}${input.target.place ? `, ${input.target.place}` : ""}.`
      : input.target?.kind === "spot"
        ? `Ziel beim Tippen: Spot "${input.target.title}"${input.target.area ? ` (${input.target.area})` : ""}.`
        : "Ziel beim Tippen: keins, die App öffnet sich.";
  try {
    const res = await fetchWithRetry(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: HEADERS(key),
        body: JSON.stringify({
          model: DRAFT_MODEL,
          max_tokens: 1000,
          system: BRAND_VOICE + "\n" + DRAFT_RULES,
          messages: [
            {
              role: "user",
              content: `Heute: ${input.today}. Sendezeitpunkt: ${input.sendAt}.\n${facts}\n\nAnlass, so wie ihn das Team eingetippt hat (kann Tippfehler haben):\n"""\n${input.source.trim()}\n"""`,
            },
          ],
          tools: [
            {
              name: "mitteilung",
              description: "Die Mitteilung auf Deutsch.",
              input_schema: {
                type: "object",
                properties: { title: { type: "string" }, body: { type: "string" } },
                required: ["title", "body"],
              },
            },
          ],
          tool_choice: { type: "auto" },
        }),
      },
      1,
      30000,
    );
    if (!res.ok) return null;
    const out = toolText(await res.json(), "mitteilung");
    const title = typeof out?.title === "string" ? stripEmDash(out.title.trim(), "de").replace(/\.$/, "") : "";
    const body = typeof out?.body === "string" ? stripEmDash(out.body.trim(), "de") : "";
    // Zu lang oder mit Umbruch: trotzdem zeigen, der Zähler im Admin sperrt das Senden, bis gekürzt ist.
    const flat = (s: string) => s.replace(/\s*\n+\s*/g, " ").replace(/\*\*|__/g, "").trim();
    return cleanNewsText({ title, body }) ?? (title && body ? { title: flat(title), body: flat(body) } : null);
  } catch {
    return null;
  }
}

/** Alle Sprachen außer Deutsch. */
export function newsTargetLocales(): string[] {
  return routing.locales.filter((l) => l !== "de");
}

/**
 * Deutsche Fassung in alle Sprachen (oder nur in `only`), ein Aufruf. Liefert die gelungenen Sprachen und die
 * gescheiterten (fehlt, leer, zu lang, falsche Schrift, noch Deutsch). Gesendet wird erst, wenn jede Sprache
 * passt (checkNewsTexts): Der Admin übersetzt die gescheiterten neu oder schreibt sie selbst.
 */
export async function translateNews(
  de: NewsText,
  key: string,
  only?: readonly string[],
): Promise<{ texts: Record<string, NewsText>; failed: string[] } | null> {
  const targets = newsTargetLocales().filter((l) => !only || only.includes(l));
  if (!targets.length) return { texts: {}, failed: [] };
  const props: Record<string, unknown> = {};
  for (const l of targets) {
    props[l] = {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string" } },
      required: ["title", "body"],
    };
  }
  const langList = targets.map((l) => `"${l}" = ${localeMeta(l).english}`).join(", ");
  try {
    const res = await fetchWithRetry(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: HEADERS(key),
        body: JSON.stringify({
          model: TRANSLATE_MODEL,
          max_tokens: 3000,
          system: `You translate ONE push notification of the SalzGuide app (Salzburg region, Austria) from German into several languages at once.
It is read on a phone lock screen: a bold title and one or two lines of text.
STYLE: casual and direct, like a message from a local friend; use the informal "you" where the language has one. Translate meaning, not word for word. Natural phrasing for a traveller, no marketing tone.
LENGTH: keep it as short as the German. The title shows on ONE line: at most ${NEWS_TITLE_LOCKSCREEN} characters (a Chinese or Korean character counts as two), shorten the wording (drop articles or "today", use the shorter word) rather than go over. Text at most ${NEWS_SOFT.body} characters. Chinese and Korean: much shorter.
KEEP: names of places, events and dishes, dates, times and numbers. Write times and weekdays the way the language writes them. Keep a leading emoji.
NEVER use the em dash ("—"); use a comma, period or colon. Only Chinese may use "——".
Translate only what is given, add nothing. Keep the time reference exact ("über Nacht" = overnight, not "tonight").
${GLOSSARY}
Return EVERY language via the tool "translations". Language keys: ${langList}.`,
          messages: [
            {
              role: "user",
              content: `Translate this German push notification:\n\n${JSON.stringify(de, null, 2)}`,
            },
          ],
          tools: [
            {
              name: "translations",
              description: "The notification in each language.",
              input_schema: { type: "object", properties: props, required: targets },
            },
          ],
          tool_choice: { type: "auto" },
        }),
      },
      1,
      90000,
    );
    if (!res.ok) return null;
    const out = toolText(await res.json(), "translations");
    if (!out) return null;
    const texts: Record<string, NewsText> = {};
    const failed: string[] = [];
    for (const l of targets) {
      const t = out[l] as { title?: unknown; body?: unknown } | undefined;
      const title = typeof t?.title === "string" ? stripEmDash(t.title.trim(), l) : "";
      const body = typeof t?.body === "string" ? stripEmDash(t.body.trim(), l) : "";
      const clean = cleanNewsText({ title, body });
      if (clean && !translationProblem(l, clean, de)) texts[l] = clean;
      else failed.push(l);
    }
    return { texts, failed };
  } catch {
    return null;
  }
}
