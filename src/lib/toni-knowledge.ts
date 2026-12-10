import { getHomeTexts } from "./home-content";
import { getProPrice, formatProPrice } from "./pro";
import { getSpotCount } from "./spots";
import { EMERGENCY_MORE, EMERGENCY_PRIMARY, getTravelInfo } from "./travel-info";
import { FREE_LIMIT, GUEST_LIMIT, PRO_LIMIT } from "./ai-chat-core";
import { LOCALES, TARGET_LOCALES } from "@/i18n/locales";
import { TONI_PAGES } from "./ai-links";

/**
 * Was Toni über SalzGuide selbst weiss (Plan „Toni soll SalzGuide kennen“, 10.12.2026).
 *
 * Toni holt das über das Werkzeug `get_salzguide_info` nur, wenn eine Frage SalzGuide betrifft. Spot-Antworten
 * bleiben dadurch, wie sie sind, und der feste Teil der Anleitung wächst kaum.
 *
 * EINE QUELLE, NICHTS ABGETIPPT: Was sich ändern kann, wird live gelesen: Preis (Stripe), Spot-Zahl, Fragen-Grenzen
 * (ai-chat-core), Sprachen (i18n), die Texte über Anton und Simon (Startseite, im Admin gepflegt), Reiseinfos
 * (Gut zu wissen). Die festen Sätze unten geben nur wieder, was auf salzguide.com veröffentlicht ist: Pro-Seite,
 * Datenschutz d) und e), „Mit Liebe und KI gemacht“, AGB und Widerruf. Ändert sich dort etwas, gehört es auch hierher.
 *
 * Antons Entscheidungen (10.12.2026): über die beiden nur der Startseiten-Text plus Link zu „Über uns“; Vorschläge für
 * Spots und Events zur Support-Seite, ohne etwas zu versprechen; SalzburgerLand und Gastein als Partner nennen, mit
 * „Tipps wählen wir selbst, niemand zahlt für einen Platz“; als Zahlen nur Spot-Zahl und Preis, keine Besucherzahlen.
 *
 * Die Fakten sind deutsch; Toni antwortet in der Sprache des Users (wie bei den Spot-Daten). Startseite und Reiseinfos
 * kommen schon übersetzt.
 */
export const SALZGUIDE_TOPICS = [
  "about",
  "pro",
  "app",
  "toni",
  "content",
  "account",
  "contact",
  "languages",
  "travel",
] as const;
export type SalzguideTopic = (typeof SALZGUIDE_TOPICS)[number];

export function isSalzguideTopic(v: unknown): v is SalzguideTopic {
  return typeof v === "string" && (SALZGUIDE_TOPICS as readonly string[]).includes(v);
}

/** Eigene Seiten, die Toni verlinken darf: die eine Liste steht in lib/ai-links.ts (Server und Client). */
export const KNOWLEDGE_PAGES = TONI_PAGES;

/**
 * Was die iPhone-App kann, genau wie die Store-Version 1.2 es kann. Eine Quelle für die App-Karte (ai-assistant.ts)
 * und dieses Wissen. BEIM RELEASE VON 1.3 NACHZIEHEN: dann kommen Mitteilungen dazu, „Keine Mitteilungen“ wird falsch.
 */
export const APP_FACTS =
  "SalzGuide gibt es als App fürs iPhone (App Store, gratis zu laden, nicht für Android). Sie kann: Wanderungen und Audio-Touren vorher aufs Handy laden und dann ohne Netz gehen, mit Führung auf der Route bzw. zum Hören unterwegs; Spots mit Fotos und Karte offline speichern; mit demselben Konto die Merkliste und Pro nutzen; dich (Toni) gibt es dort auch. Keine Mitteilungen, keine Erinnerungen.";

type Ctx = { locale: string; isPro: boolean; inApp: boolean };
type Link = { label: string; href: string };
export type SalzguideInfo = { topic: SalzguideTopic; facts: string[]; links?: Link[]; note?: string };

const LINK_NOTE_WEB =
  "Passt ein Link, setz ihn GENAU so wie in 'links' als [Beschriftung](Pfad), höchstens zwei je Antwort.";
const LINK_NOTE_APP =
  "Du läufst in der iPhone-App: setz KEINE Links, nenn die Stelle in Worten (z. B. „im Profil“, „auf salzguide.com unter Datenschutz“).";

async function about(ctx: Ctx): Promise<SalzguideInfo> {
  const t = await getHomeTexts(ctx.locale);
  const parts = [t.foundersTitle, t.foundersBody].filter(Boolean).join(" ");
  return {
    topic: "about",
    facts: [
      parts,
      `${t.antonName ?? "Anton"}: ${t.antonBody ?? ""}`.trim(),
      `${t.simonName ?? "Simon"}: ${t.simonBody ?? ""}`.trim(),
      "Mehr über die beiden steht auf der Seite „Über uns“. Sag nichts über sie, was hier nicht steht (kein Alter, keine Nachnamen, keine Social-Media-Konten).",
      "Toni (du) ist die KI von SalzGuide, kein Mensch. Anton und Simon sind die Menschen dahinter.",
      "Anton und Simon entwickeln SalzGuide gemeinsam. Sag nie, einer allein habe die Karte, die Website oder die App gebaut, und erfinde keine Details zur Entwicklung.",
    ],
    links: [{ label: "Über uns", href: KNOWLEDGE_PAGES.about }],
  };
}

async function pro(ctx: Ctx): Promise<SalzguideInfo> {
  const facts = [
    "SalzGuide ist gratis nutzbar: Karte, viele Spots, Events, Wassertemperaturen, Toni. Ein Teil der Spots sind Pro-Geheimtipps.",
    "SalzGuide Pro schaltet frei: alle gesperrten Spots (unsere besten Geheimtipps) mit Insider-Tipp dazu, alle Audio-Touren ganz (viele Touren sind ganz gratis, bei Pro-Touren die ersten Stationen) und eigene Audio-Runden, die die KI aus unseren Spots baut.",
    "Pro kauft man einmal, kein Abo, es verlängert sich nicht.",
    "Nenn Toni NIE als Pro-Vorteil und verkauf nicht. Offline ist KEIN Pro-Vorteil (das macht die iPhone-App).",
  ];
  if (ctx.inApp) {
    // App-Review 3.1.1: in der App keinen anderen Kaufweg nennen, auch nicht beiläufig.
    facts.push(
      "In der App kauft man Pro über den App Store, den Preis zeigt der App Store. Nenn keinen Preis und keinen anderen Kaufweg (auch nicht die Website).",
      "Rückerstattung: Käufe in der App laufen über Apple, dort fragt man nach. Versprich keine Rückerstattung.",
    );
  } else {
    facts.push(
      "Pro gilt mit demselben Konto auf salzguide.com und in der iPhone-App.",
      "Rückgabe und Widerruf: Beim Kauf auf salzguide.com stimmt man der sofortigen Freischaltung zu, damit erlischt das Rücktrittsrecht für die Inhalte (§ 18 Abs. 1 Z 11 FAGG). Versprich keine Rückerstattung; verweis auf AGB und Widerrufsbelehrung, bei Problemen auf die Hilfe-Seite. Käufe in der iPhone-App laufen über Apple.",
    );
    const price = formatProPrice(await getProPrice().catch(() => null), ctx.locale);
    facts.push(
      price
        ? `Preis auf salzguide.com: ${price}, einmalig. Bezahlt wird sicher über Stripe.`
        : "Den Preis gerade nicht nennen (nicht verfügbar), auf die Pro-Seite verweisen.",
    );
  }
  if (ctx.isPro) facts.push("Der User hat Pro schon.");
  return {
    topic: "pro",
    facts,
    links: [
      { label: "Pro ansehen", href: KNOWLEDGE_PAGES.pro },
      { label: "AGB", href: KNOWLEDGE_PAGES.terms },
      { label: "Widerrufsbelehrung", href: KNOWLEDGE_PAGES.withdrawal },
    ],
  };
}

function app(): SalzguideInfo {
  return { topic: "app", facts: [APP_FACTS], links: [{ label: "SalzGuide fürs iPhone", href: KNOWLEDGE_PAGES.iphone }] };
}

function toni(): SalzguideInfo {
  return {
    topic: "toni",
    facts: [
      "Toni ist ein KI-Chat auf Basis von Claude (Anthropic). Er arbeitet nur mit den geprüften SalzGuide-Spots, Events und Daten und sagt offen, dass er eine KI ist. Sein Gesicht ist KI-generiert, Toni ist eine Figur, kein Mensch. Er kann Fehler machen, Details wie Öffnungszeiten kurz checken.",
      "Chats: Fragen gehen zum Beantworten an Anthropic. Angemeldet speichern wir den Verlauf, damit man ihn später wieder öffnen kann, bis man ihn löscht, spätestens 24 Monate nach der letzten Aktivität. Als Gast wird kein Verlauf auf unseren Servern gespeichert. Keine sensiblen persönlichen Daten eingeben.",
      "Angemeldet nutzt Toni die Art der gemerkten Spots (z. B. Seen, Wanderungen) für passendere Vorschläge, ein Werbeprofil entsteht nicht. Gespeichert werden sonst nur anonyme Auswertungen (Themen), ohne Bezug zur Person.",
      `Fragen am Tag: als Gast ${GUEST_LIMIT}, angemeldet ${FREE_LIMIT}, mit Pro ${PRO_LIMIT}. Sag nie „ohne Limit“ und nenn das nicht als Grund für Pro.`,
    ],
    links: [
      { label: "Datenschutz", href: KNOWLEDGE_PAGES.privacy },
      { label: "Mit Liebe und KI gemacht", href: KNOWLEDGE_PAGES.ai },
    ],
  };
}

async function content(): Promise<SalzguideInfo> {
  const count = await getSpotCount().catch(() => null);
  return {
    topic: "content",
    facts: [
      count
        ? `Spots im Katalog: ${count.rounded ? `über ${count.value}` : count.value} (gratis und Pro zusammen). Andere Zahlen (Besucher, Nutzer) nennst du nicht.`
        : "Die Spot-Zahl gerade nicht nennen. Andere Zahlen (Besucher, Nutzer) nennst du nicht.",
      `Jeder Spot ist von uns besucht, fotografiert und aufgeschrieben. KI hilft bei Entwürfen und übersetzt in ${TARGET_LOCALES.length} weitere Sprachen; veröffentlicht wird nichts ungeprüft.`,
      "Die Fotos sind echt, Anton hat sie selbst aufgenommen (nicht Simon). Einzelne Bilder sind an den Rändern mit KI erweitert und tragen dann ein kleines Label. Die Flug-Videos über den Spots sind 3D-Kartenaufnahmen.",
      "Audio-Touren: Runden zu Fuss oder mit dem Rad, unsere geprüften Texte erzählt eine KI-Stimme (ElevenLabs), manche mit der KI-Kopie der Stimme eines Teammitglieds (mit Zustimmung).",
      "Fotos und Videos sind teils in Kooperation mit SalzburgerLand Tourismus und Gasteinertal Tourismus entstanden. Die Tipps wählen wir selbst, niemand zahlt für einen Platz.",
    ],
    links: [
      { label: "Mit Liebe und KI gemacht", href: KNOWLEDGE_PAGES.ai },
      { label: "Touren", href: KNOWLEDGE_PAGES.tours },
    ],
  };
}

function account(ctx: Ctx): SalzguideInfo {
  return {
    topic: "account",
    facts: [
      "Merken: bei einem Spot oder Event auf das Lesezeichen tippen, alles Gemerkte steht unter „Gespeichert“. Angemeldet ist die Merkliste auf allen Geräten gleich, auch in der iPhone-App.",
      "Anmelden geht per Code an die E-Mail-Adresse oder mit Apple, je nach Gerät auch mit Google.",
      ctx.inApp
        ? "Konto löschen: im Profil unter „Konto löschen“. Löschen entfernt das Konto und alle Daten unwiderruflich."
        : "Daten exportieren oder Konto löschen: Profil › Deine Daten & Datenschutz. Löschen entfernt das Konto und alle Daten unwiderruflich.",
    ],
    links: [
      { label: "Gespeichert", href: KNOWLEDGE_PAGES.saved },
      { label: "Profil", href: KNOWLEDGE_PAGES.profile },
    ],
  };
}

function contact(): SalzguideInfo {
  return {
    topic: "contact",
    facts: [
      "Fehler, Fragen, ein Spot stimmt nicht: über die Hilfe-Seite schreiben, wir antworten per E-Mail, meist in ein bis zwei Tagen.",
      "Vorschläge für Spots oder Events nehmen wir über die Hilfe-Seite gern an. Versprich nicht, dass etwas aufgenommen wird: Wir zeigen nur Orte, an denen wir selbst waren.",
    ],
    links: [{ label: "Hilfe", href: KNOWLEDGE_PAGES.support }],
  };
}

function languages(): SalzguideInfo {
  return {
    topic: "languages",
    facts: [
      `SalzGuide gibt es in ${LOCALES.length} Sprachen: ${LOCALES.map((l) => l.name).join(", ")}. Umstellen lässt sich die Sprache im Menü bzw. in der App im Profil.`,
      "Es gibt eine Sommer- und eine Winter-Ansicht, Spots und Tipps passen sich der Saison an.",
    ],
  };
}

async function travel(ctx: Ctx): Promise<SalzguideInfo> {
  const t = await getTravelInfo(ctx.locale);
  const facts: string[] = [];
  const numbers = [...EMERGENCY_PRIMARY, ...EMERGENCY_MORE]
    .map((n) => `${n.number} ${t.emergency.labels[n.key] ?? n.key}`)
    .join(", ");
  facts.push(`${t.emergency.title}: ${numbers}. ${t.emergency.note}`.trim());
  for (const it of Object.values(t.glance.items)) facts.push(`${it.label}: ${it.value}`);
  for (const block of Object.values(t.blocks)) {
    for (const it of Object.values(block.items)) facts.push(`${it.q} ${it.a}`);
  }
  return {
    topic: "travel",
    facts,
    links: [{ label: t.title || "Gut zu wissen", href: KNOWLEDGE_PAGES.travel }],
    note: "Nur aus diesen Fakten antworten, keine Linien, Preise oder Zeiten dazuerfinden.",
  };
}

/** Das Wissen zu einem Thema, fertig für das Werkzeug-Ergebnis. */
export async function salzguideInfo(topic: SalzguideTopic, ctx: Ctx): Promise<SalzguideInfo> {
  const info =
    topic === "about"
      ? await about(ctx)
      : topic === "pro"
        ? await pro(ctx)
        : topic === "app"
          ? app()
          : topic === "toni"
            ? toni()
            : topic === "content"
              ? await content()
              : topic === "account"
                ? account(ctx)
                : topic === "contact"
                  ? contact()
                  : topic === "languages"
                    ? languages()
                    : await travel(ctx);
  const linkNote = ctx.inApp ? LINK_NOTE_APP : LINK_NOTE_WEB;
  return {
    ...info,
    links: ctx.inApp ? undefined : info.links,
    note: [info.note, linkNote].filter(Boolean).join(" "),
  };
}
