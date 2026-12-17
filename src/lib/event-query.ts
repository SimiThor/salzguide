// Zeit- und Event-Wörter in der Suche (Anton 15.12.2026: „heute sollte Events heute anzeigen“). Rein, ohne Server,
// damit Web, App-Schnittstelle und Prüf-Skript dieselben Regeln haben.
//
// Die Suche faltet den Text wie searchCacheKey (klein, ohne Akzente, ß -> ss, Satzzeichen weg). Darin suchen wir feste
// Wörter und Wendungen aus Deutsch und Englisch (das tippen Gäste aus aller Welt) und aus der Sprache der Seite:
// - Wann (hart, filtert): heute, morgen, übermorgen, heute Abend, Wochenende, diese/nächste Woche, Wochentage und
//   Monate (aus Intl, also in allen Sprachen), „abends“ allein heißt am Abend, an jedem Tag.
// - Gratis (hart): nur Events mit freiem Eintritt.
// - Kategorie und Feiertag (weich): Das Event gehört zur Kategorie ODER das Wort steht im Text. So findet „Kinder“
//   die Kinder-Events und auch das Kinderkonzert unter Kultur, „Silvester“ alles am 31.12. und die Silvesterparty.
// - Event-Wörter (Events, Veranstaltungen, was ist los …): fallen weg, zeigen aber, dass Events gemeint sind.
// - Füllwörter (am, in, the, this …) fallen nur weg, wenn oben etwas erkannt wurde. Sonst sucht alles wie bisher.
import { isoWeekdayIndex } from "./calendar";
import { EVENT_CATEGORIES, type DayRange, type EventCategory } from "./events-format";
import { weekendRange } from "./event-scopes";
import { shiftDay } from "./vienna-day";

type Kind =
  | { t: "day"; offset: number; evening?: true }
  | { t: "evening" }
  | { t: "weekend" }
  | { t: "week" }
  | { t: "nextWeek" }
  | { t: "holiday"; from: string; to: string } // "MM-DD", weich
  | { t: "month"; from: string; to: string } // "MM-DD", hart
  | { t: "free" }
  | { t: "cat"; cat: EventCategory }
  /** Andere Namen für dasselbe (weich): Ein Event passt, wenn EINES der Wörter darin steht. */
  | { t: "alias"; anyOf: string[] }
  | { t: "intent" }
  | { t: "filler" };

const day = (offset: number, evening?: true): Kind => (evening ? { t: "day", offset, evening } : { t: "day", offset });
const TODAY = day(0);
const TONIGHT = day(0, true);
const TOMORROW = day(1);
const EVENING: Kind = { t: "evening" };
const WEEKEND: Kind = { t: "weekend" };
const WEEK: Kind = { t: "week" };
const NEXT_WEEK: Kind = { t: "nextWeek" };
const FREE: Kind = { t: "free" };
const INTENT: Kind = { t: "intent" };
const FILLER: Kind = { t: "filler" };
const cat = (c: EventCategory): Kind => ({ t: "cat", cat: c });
const XMAS: Kind = { t: "holiday", from: "12-24", to: "12-26" };
const NYE: Kind = { t: "holiday", from: "12-31", to: "12-31" };
const NEW_YEAR: Kind = { t: "holiday", from: "01-01", to: "01-01" };
// Christkindlmarkt, Adventmarkt und Weihnachtsmarkt meinen dasselbe (Anton 17.12.2026: „weihnachtsmarkt“ fand die
// Christkindlmärkte nicht). Gefaltet, als Teil des Titels oder Texts gesucht (hitShort/hitLong).
const XMAS_MARKET: Kind = {
  t: "alias",
  anyOf: ["christkindlmarkt", "christkindlmarkte", "adventmarkt", "adventmarkte", "weihnachtsmarkt", "weihnachtsmarkte", "adventzauber", "sternadvent", "christmas market"],
};

/** Wörter je Sprache, schon gefaltet. Mehrwortige Wendungen mit Leerzeichen; CJK ohne, als Teil eines Wortes. */
const WORDS: Record<string, [string[], Kind][]> = {
  de: [
    [["heute", "heut", "jetzt", "gerade"], TODAY],
    [["heute abend", "heute nacht", "heut abend", "heute am abend", "heute abends"], TONIGHT],
    [["morgen"], TOMORROW],
    [["morgen abend"], day(1, true)],
    [["ubermorgen", "uebermorgen"], day(2)],
    [["abend", "abends", "nachts", "am abend"], EVENING],
    [["wochenende"], WEEKEND],
    [["woche", "diese woche", "dieser woche", "die woche", "nachste tage", "naechste tage", "die nachsten tage", "die naechsten tage"], WEEK],
    [["nachste woche", "naechste woche", "kommende woche"], NEXT_WEEK],
    [["gratis", "kostenlos", "umsonst", "eintritt frei", "freier eintritt", "ohne eintritt"], FREE],
    [["party", "partys", "feiern", "fortgehen", "ausgehen", "nachtleben", "clubbing", "disco"], cat("party")],
    [["tradition", "traditionell", "brauchtum", "volksfest"], cat("tradition")],
    [["kultur", "kulturell"], cat("kultur")],
    [["sport", "sportlich"], cat("sport")],
    [["kinder", "kind", "kids", "familie", "familien", "familienfreundlich", "mit kindern"], cat("kids")],
    [["weihnachten", "heiligabend", "heilig abend", "christtag", "stefanitag"], XMAS],
    [["weihnachtsmarkt", "weihnachtsmarkte", "weihnachtsmaerkte", "christkindlmarkt", "christkindlmarkte", "christkindlmaerkte", "adventmarkt", "adventmarkte", "adventmaerkte"], XMAS_MARKET],
    [["silvester", "jahreswechsel"], NYE],
    [["neujahr"], NEW_YEAR],
    [["event", "events", "veranstaltung", "veranstaltungen", "termine", "programm", "was ist los", "was geht", "was tun", "unternehmen"], INTENT],
    [["am", "an", "im", "in", "der", "die", "das", "den", "dem", "fur", "fuer", "und", "oder", "mit", "was", "ist", "los", "gibt", "es", "salzburg", "diese", "dieses", "nachsten", "naechsten"], FILLER],
  ],
  en: [
    [["today", "now", "right now"], TODAY],
    [["tonight", "this evening", "today evening", "tonite"], TONIGHT],
    [["tomorrow"], TOMORROW],
    [["tomorrow evening", "tomorrow night"], day(1, true)],
    [["evening", "night", "at night", "in the evening"], EVENING],
    [["weekend", "this weekend"], WEEKEND],
    [["week", "this week", "next days", "next few days", "coming days"], WEEK],
    [["next week", "coming week"], NEXT_WEEK],
    [["free", "free entry", "free admission", "for free", "no charge"], FREE],
    [["party", "parties", "nightlife", "clubbing", "going out"], cat("party")],
    [["tradition", "traditional", "folk", "customs"], cat("tradition")],
    [["culture", "cultural"], cat("kultur")],
    [["sport", "sports"], cat("sport")],
    [["kids", "children", "child", "family", "families", "family friendly"], cat("kids")],
    [["christmas", "xmas", "christmas eve", "christmas day", "boxing day"], XMAS],
    [["christmas market", "christmas markets", "xmas market", "xmas markets", "advent market", "advent markets"], XMAS_MARKET],
    [["new years eve", "new year eve", "nye"], NYE],
    [["new years day", "new year"], NEW_YEAR],
    [["event", "events", "whats on", "what is on", "things to do", "what to do"], INTENT],
    [["the", "this", "on", "at", "in", "for", "what", "whats", "is", "are", "to", "do", "and", "or", "with", "salzburg"], FILLER],
  ],
  es: [
    [["hoy", "ahora"], TODAY],
    [["esta noche", "hoy por la noche"], TONIGHT],
    [["manana"], TOMORROW],
    [["noche", "por la noche"], EVENING],
    [["fin de semana", "finde"], WEEKEND],
    [["esta semana", "semana"], WEEK],
    [["proxima semana", "semana que viene"], NEXT_WEEK],
    [["gratis", "gratuito", "gratuita", "entrada libre"], FREE],
    [["fiesta", "fiestas", "vida nocturna"], cat("party")],
    [["cultura", "cultural"], cat("kultur")],
    [["deporte", "deportes"], cat("sport")],
    [["ninos", "familia", "familias", "infantil"], cat("kids")],
    [["navidad", "nochebuena"], XMAS],
    [["nochevieja"], NYE],
    [["ano nuevo"], NEW_YEAR],
    [["evento", "eventos", "que hacer", "agenda"], INTENT],
    [["el", "la", "los", "las", "en", "de", "que", "hay", "este", "para", "y"], FILLER],
  ],
  fr: [
    [["aujourd hui", "maintenant"], TODAY],
    [["ce soir"], TONIGHT],
    [["demain"], TOMORROW],
    [["demain soir"], day(1, true)],
    [["soir", "le soir", "soiree"], EVENING],
    [["week end", "weekend", "ce week end", "ce weekend"], WEEKEND],
    [["cette semaine", "semaine"], WEEK],
    [["semaine prochaine"], NEXT_WEEK],
    [["gratuit", "gratuite", "gratuits", "entree libre"], FREE],
    [["fete", "fetes", "soirees", "vie nocturne"], cat("party")],
    [["culture", "culturel", "culturelle"], cat("kultur")],
    [["sport", "sports"], cat("sport")],
    [["enfants", "enfant", "famille", "familles"], cat("kids")],
    [["noel", "reveillon de noel"], XMAS],
    [["saint sylvestre", "reveillon", "nouvel an"], NYE],
    [["jour de l an"], NEW_YEAR],
    [["evenement", "evenements", "que faire", "sortir", "agenda"], INTENT],
    [["le", "la", "les", "ce", "cette", "de", "du", "des", "en", "quoi", "que", "pour", "et", "salzbourg"], FILLER],
  ],
  it: [
    [["oggi", "adesso"], TODAY],
    [["stasera", "stanotte", "questa sera"], TONIGHT],
    [["domani"], TOMORROW],
    [["domani sera"], day(1, true)],
    [["sera", "di sera"], EVENING],
    [["fine settimana", "weekend", "questo weekend"], WEEKEND],
    [["questa settimana", "settimana"], WEEK],
    [["prossima settimana", "settimana prossima"], NEXT_WEEK],
    [["gratis", "gratuito", "gratuita", "ingresso libero"], FREE],
    [["festa", "feste", "vita notturna"], cat("party")],
    [["tradizione", "tradizionale"], cat("tradition")],
    [["cultura", "culturale"], cat("kultur")],
    [["sport"], cat("sport")],
    [["bambini", "bimbi", "famiglia", "famiglie"], cat("kids")],
    [["natale", "vigilia di natale"], XMAS],
    [["capodanno", "san silvestro"], NYE],
    [["evento", "eventi", "cosa fare", "che fare"], INTENT],
    [["il", "la", "lo", "le", "di", "del", "che", "cosa", "questo", "questa", "per", "e", "salisburgo"], FILLER],
  ],
  nl: [
    [["vandaag", "nu"], TODAY],
    [["vanavond", "vannacht"], TONIGHT],
    [["morgen"], TOMORROW],
    [["morgenavond"], day(1, true)],
    [["overmorgen"], day(2)],
    [["avond", "s avonds"], EVENING],
    [["weekend", "dit weekend"], WEEKEND],
    [["deze week", "week"], WEEK],
    [["volgende week"], NEXT_WEEK],
    [["gratis", "kosteloos"], FREE],
    [["feest", "feesten", "uitgaan", "nachtleven"], cat("party")],
    [["traditie", "traditioneel"], cat("tradition")],
    [["cultuur", "cultureel"], cat("kultur")],
    [["sport"], cat("sport")],
    [["kinderen", "kids", "gezin", "familie"], cat("kids")],
    [["kerst", "kerstmis", "kerstavond"], XMAS],
    [["oudejaarsavond", "oud en nieuw"], NYE],
    [["nieuwjaar", "nieuwjaarsdag"], NEW_YEAR],
    [["evenement", "evenementen", "wat te doen", "agenda"], INTENT],
    [["de", "het", "dit", "deze", "wat", "te", "doen", "in", "op", "en"], FILLER],
  ],
  pl: [
    [["dzisiaj", "dzis", "teraz"], TODAY],
    [["dzis wieczorem", "dzisiaj wieczorem"], TONIGHT],
    [["jutro"], TOMORROW],
    [["wieczorem", "wieczor"], EVENING],
    [["weekend", "w weekend"], WEEKEND],
    [["w tym tygodniu", "ten tydzien", "tydzien"], WEEK],
    [["w przyszlym tygodniu", "przyszly tydzien"], NEXT_WEEK],
    [["za darmo", "darmowe", "darmowy", "bezplatne", "bezplatny", "wstep wolny"], FREE],
    [["impreza", "imprezy"], cat("party")],
    [["tradycja", "tradycyjne"], cat("tradition")],
    [["kultura", "kulturalne"], cat("kultur")],
    [["sport"], cat("sport")],
    [["dzieci", "rodzina", "rodzinne"], cat("kids")],
    [["boze narodzenie", "wigilia", "swieta"], XMAS],
    [["sylwester"], NYE],
    [["nowy rok"], NEW_YEAR],
    [["wydarzenia", "wydarzenie", "co robic"], INTENT],
    [["co", "na", "ten", "ta", "to", "dla", "salzburgu"], FILLER],
  ],
  cs: [
    [["dnes", "ted"], TODAY],
    [["dnes vecer", "dnes v noci"], TONIGHT],
    [["zitra"], TOMORROW],
    [["vecer", "vecery"], EVENING],
    [["vikend", "o vikendu"], WEEKEND],
    [["tento tyden", "tyden"], WEEK],
    [["pristi tyden"], NEXT_WEEK],
    [["zdarma", "zadarmo", "vstup volny"], FREE],
    [["party", "vecirek"], cat("party")],
    [["tradice", "tradicni"], cat("tradition")],
    [["kultura", "kulturni"], cat("kultur")],
    [["sport"], cat("sport")],
    [["deti", "rodina", "rodiny"], cat("kids")],
    [["vanoce", "stedry den"], XMAS],
    [["silvestr"], NYE],
    [["novy rok"], NEW_YEAR],
    [["akce", "udalosti", "co delat"], INTENT],
    [["co", "na", "ten", "pro", "salcburk", "salcburku"], FILLER],
  ],
  sk: [
    [["dnes", "teraz"], TODAY],
    [["dnes vecer", "dnes v noci"], TONIGHT],
    [["zajtra"], TOMORROW],
    [["vecer", "vecery"], EVENING],
    [["vikend", "cez vikend"], WEEKEND],
    [["tento tyzden", "tyzden"], WEEK],
    [["buduci tyzden"], NEXT_WEEK],
    [["zadarmo", "zdarma", "vstup volny"], FREE],
    [["party", "zabava"], cat("party")],
    [["tradicia", "tradicne"], cat("tradition")],
    [["kultura", "kulturni"], cat("kultur")],
    [["sport"], cat("sport")],
    [["deti", "rodina", "rodiny"], cat("kids")],
    [["vianoce", "stedry den"], XMAS],
    [["silvester"], NYE],
    [["novy rok"], NEW_YEAR],
    [["podujatia", "podujatie", "akcie", "co robit"], INTENT],
    [["co", "na", "ten", "pre", "salzburgu"], FILLER],
  ],
  hu: [
    [["ma", "most"], TODAY],
    [["ma este", "ma ejjel"], TONIGHT],
    [["holnap"], TOMORROW],
    [["holnap este"], day(1, true)],
    [["este", "esti"], EVENING],
    [["hetvege", "hetvegen"], WEEKEND],
    [["ezen a heten", "heten", "het"], WEEK],
    [["jovo heten", "jovo het"], NEXT_WEEK],
    [["ingyen", "ingyenes", "ingyenesen"], FREE],
    [["buli", "party", "bulik"], cat("party")],
    [["hagyomany", "hagyomanyos"], cat("tradition")],
    [["kultura", "kulturalis"], cat("kultur")],
    [["sport"], cat("sport")],
    [["gyerek", "gyerekek", "gyerekeknek", "csalad", "csaladi"], cat("kids")],
    [["karacsony", "szenteste"], XMAS],
    [["szilveszter"], NYE],
    [["ujev"], NEW_YEAR],
    [["esemeny", "esemenyek", "program", "programok", "rendezveny", "rendezvenyek"], INTENT],
    [["mi", "az", "van", "es", "salzburgban"], FILLER],
  ],
  pt: [
    [["hoje", "agora"], TODAY],
    [["hoje a noite", "esta noite", "hoje de noite"], TONIGHT],
    [["amanha"], TOMORROW],
    [["noite", "a noite", "de noite"], EVENING],
    [["fim de semana"], WEEKEND],
    [["esta semana", "semana"], WEEK],
    [["proxima semana", "semana que vem"], NEXT_WEEK],
    [["gratis", "gratuito", "gratuita", "entrada livre"], FREE],
    [["festa", "festas", "vida noturna"], cat("party")],
    [["tradicao", "tradicional"], cat("tradition")],
    [["cultura", "cultural"], cat("kultur")],
    [["esporte", "desporto"], cat("sport")],
    [["criancas", "familia", "familias", "infantil"], cat("kids")],
    [["natal", "vespera de natal"], XMAS],
    [["reveillon", "passagem de ano"], NYE],
    [["ano novo"], NEW_YEAR],
    [["evento", "eventos", "o que fazer", "agenda"], INTENT],
    [["o", "a", "os", "as", "de", "do", "da", "que", "este", "esta", "para", "em", "salzburgo"], FILLER],
  ],
  ko: [
    [["오늘", "지금"], TODAY],
    [["오늘밤", "오늘 밤", "오늘 저녁"], TONIGHT],
    [["내일"], TOMORROW],
    [["저녁", "밤"], EVENING],
    [["주말", "이번 주말"], WEEKEND],
    [["이번 주", "이번주"], WEEK],
    [["다음 주", "다음주"], NEXT_WEEK],
    [["무료"], FREE],
    [["파티"], cat("party")],
    [["전통"], cat("tradition")],
    [["문화"], cat("kultur")],
    [["스포츠"], cat("sport")],
    [["아이", "어린이", "가족"], cat("kids")],
    [["크리스마스", "성탄절"], XMAS],
    [["새해 전야", "연말"], NYE],
    [["새해"], NEW_YEAR],
    [["이벤트", "행사", "축제"], INTENT],
  ],
  zh: [
    [["今天", "现在", "現在"], TODAY],
    [["今晚", "今天晚上"], TONIGHT],
    [["明天"], TOMORROW],
    [["晚上"], EVENING],
    [["周末", "週末"], WEEKEND],
    [["这周", "本周", "這週", "本週"], WEEK],
    [["下周", "下週"], NEXT_WEEK],
    [["免费", "免費"], FREE],
    [["派对", "派對"], cat("party")],
    [["传统", "傳統"], cat("tradition")],
    [["文化"], cat("kultur")],
    [["体育", "運動", "运动"], cat("sport")],
    [["儿童", "兒童", "亲子", "親子", "家庭"], cat("kids")],
    [["圣诞", "聖誕"], XMAS],
    [["跨年", "除夕"], NYE],
    [["元旦", "新年"], NEW_YEAR],
    [["活动", "活動", "节日", "節日"], INTENT],
  ],
};

/** Wie searchCacheKey falten, aber ohne Längen- und Wortgrenze: Hier zählt jedes Wort. */
function fold(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .normalize("NFC")
    .replace(/ß/g, "ss")
    .replace(/[\u0001-/:-`{-\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Entry = { phrase: string; kind: Kind; cjk: boolean };

const MONDAY = "2026-01-05"; // ein Montag, für die Namen der Wochentage
const entryCache = new Map<string, Entry[]>();

/** Alle Wörter für eine Sprache: Deutsch, Englisch und die Sprache selbst, dazu Wochentage und Monate aus Intl. */
function entriesFor(lang: string): Entry[] {
  const hit = entryCache.get(lang);
  if (hit) return hit;
  const langs = [...new Set(["de", "en", lang])].filter((l) => WORDS[l]);
  const list: Entry[] = [];
  const add = (phrase: string, kind: Kind) => {
    const p = fold(phrase);
    // Chinesisch und Koreanisch tippt man oft ohne Leerzeichen: Diese Wörter gelten auch als Teil eines Wortes.
    if (p) list.push({ phrase: p, kind, cjk: /[\u3040-\u9fff\uac00-\ud7af]/u.test(p) });
  };
  for (const l of langs) {
    for (const [phrases, kind] of WORDS[l]) for (const p of phrases) add(p, kind);
    try {
      const wd = new Intl.DateTimeFormat(l, { weekday: "long", timeZone: "UTC" });
      for (let i = 0; i < 7; i++) {
        const name = fold(wd.format(new Date(`${shiftDay(MONDAY, i)}T12:00:00Z`)));
        add(name, { t: "day", offset: -1 - i }); // negativ = Wochentag i (0 = Montag)
        if (/^[a-z]+$/.test(name)) add(`${name}s`, { t: "day", offset: -1 - i }); // samstags, sundays
      }
      const mo = new Intl.DateTimeFormat(l, { month: "long", timeZone: "UTC" });
      for (let m = 1; m <= 12; m++) {
        const name = fold(mo.format(new Date(Date.UTC(2026, m - 1, 15))));
        add(name, { t: "month", from: `${String(m).padStart(2, "0")}-01`, to: `${String(m).padStart(2, "0")}-31` });
      }
    } catch {
      // Ohne Intl-Daten für die Sprache: dann eben ohne Wochentage und Monate
    }
  }
  if (langs.includes("de")) {
    add("janner", { t: "month", from: "01-01", to: "01-31" }); // Jänner, wie man in Österreich sagt
    add("feber", { t: "month", from: "02-01", to: "02-31" });
  }
  // Längste zuerst: „heute abend“ vor „heute“, „nächste woche“ vor „woche“.
  list.sort((a, b) => b.phrase.length - a.phrase.length);
  entryCache.set(lang, list);
  return list;
}

export interface EventQuery {
  /** Etwas Event-Typisches erkannt? Sonst sucht die Suche wie bisher, Wort für Wort. */
  active: boolean;
  /** Harter Zeitraum (Wiener Kalendertage), oder null. */
  range: DayRange | null;
  /** Nur Events am Abend (ab 18 Uhr noch im Gang). */
  evening: boolean;
  free: boolean;
  /** Weiche Wörter: Die Kategorie passt ODER eines der Wörter steht im Text. Alle müssen erfüllt sein. Mit `anyOf`
   *  (andere Namen für dasselbe) reicht eines dieser Wörter. */
  soft: { cats: EventCategory[]; range: DayRange | null; words: string[]; anyOf?: string[] }[];
  /** Was als freier Text übrig bleibt (gefaltet), muss wie bisher im Event stehen. */
  rest: string[];
  /** Übrig für die Spot-Suche: ohne Zeit-, Event- und Füllwörter. Leer = für Spots nichts zu suchen. */
  spotQuery: string;
  /** Kein freier Text, nur Zeit, Gratis oder eine Kategorie: Dann lässt sich die Auswahl auf /events zeigen. */
  pageFilter: { from: string | null; to: string | null; category: EventCategory | null; free: boolean } | null;
}

const NONE = (q: string): EventQuery => ({
  active: false,
  range: null,
  evening: false,
  free: false,
  soft: [],
  rest: [],
  spotQuery: q,
  pageFilter: null,
});

/** Ein Tag „MM-DD“ als nächster Termin ab heute: Ist er dieses Jahr schon vorbei, nächstes Jahr. */
function nextDate(md: string, todayKey: string, endMd: string): DayRange {
  let year = Number(todayKey.slice(0, 4));
  const lastOfMonth = (y: number, mmdd: string) => {
    const [m, d] = mmdd.split("-").map(Number);
    const max = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, max)).padStart(2, "0")}`;
  };
  if (lastOfMonth(year, endMd) < todayKey) year += 1;
  return { from: lastOfMonth(year, md), to: lastOfMonth(year, endMd) };
}

function union(a: DayRange | null, b: DayRange): DayRange {
  if (!a) return b;
  return { from: a.from < b.from ? a.from : b.from, to: a.to > b.to ? a.to : b.to };
}

/** Den Suchtext lesen. `todayKey` ist der Wiener Kalendertag von heute. */
export function parseEventQuery(q: string, lang: string, todayKey: string): EventQuery {
  let text = ` ${fold(q)} `;
  if (!text.trim()) return NONE(q);
  const found: { kind: Kind; phrase: string }[] = [];
  for (const { phrase, kind, cjk } of entriesFor(lang)) {
    if (cjk) {
      while (text.includes(phrase)) {
        found.push({ kind, phrase });
        text = text.replace(phrase, " ");
      }
      continue;
    }
    const pad = ` ${phrase} `;
    while (text.includes(pad)) {
      found.push({ kind, phrase });
      text = text.replace(pad, " ");
    }
  }
  if (!found.some((f) => f.kind.t !== "filler")) return NONE(q);

  let range: DayRange | null = null;
  let evening = false;
  let free = false;
  const soft: EventQuery["soft"] = [];
  const spotWords: string[] = [];
  let pageCat: EventCategory | null = null;
  let catCount = 0;
  let hasSoftRange = false;
  for (const { kind, phrase } of found) {
    switch (kind.t) {
      case "day": {
        if (kind.offset >= 0) {
          const d = shiftDay(todayKey, kind.offset);
          range = union(range, { from: d, to: d });
        } else {
          const target = -1 - kind.offset;
          const d = shiftDay(todayKey, (target - isoWeekdayIndex(todayKey) + 7) % 7);
          range = union(range, { from: d, to: d });
        }
        if (kind.t === "day" && kind.evening) evening = true;
        break;
      }
      case "evening":
        evening = true;
        break;
      case "weekend": {
        // Am Sonntag ist „Wochenende“ noch heute (weekendRange gibt für die Pille dann nichts).
        const w = weekendRange(todayKey) ?? { from: todayKey, to: todayKey };
        range = union(range, w);
        break;
      }
      case "week":
        range = union(range, { from: todayKey, to: shiftDay(todayKey, 6) });
        break;
      case "nextWeek": {
        const monday = shiftDay(todayKey, 7 - isoWeekdayIndex(todayKey));
        range = union(range, { from: monday, to: shiftDay(monday, 6) });
        break;
      }
      case "holiday": {
        const r = nextDate(kind.from, todayKey, kind.to);
        soft.push({ cats: [], range: { from: r.from < todayKey ? todayKey : r.from, to: r.to }, words: phrase.split(" ") });
        spotWords.push(phrase);
        hasSoftRange = true;
        break;
      }
      case "month": {
        const r = nextDate(kind.from, todayKey, kind.to);
        range = union(range, { from: r.from < todayKey ? todayKey : r.from, to: r.to });
        break;
      }
      case "free":
        free = true;
        spotWords.push(phrase);
        break;
      case "cat":
        soft.push({ cats: [kind.cat], range: null, words: phrase.split(" ") });
        spotWords.push(phrase);
        pageCat = kind.cat;
        catCount++;
        break;
      case "alias":
        soft.push({ cats: [], range: null, words: [], anyOf: kind.anyOf });
        spotWords.push(phrase);
        // /events kann danach nicht filtern: nie als Seiten-Filter anbieten.
        hasSoftRange = true;
        break;
      case "intent":
      case "filler":
        break;
    }
  }
  const rest = text.split(" ").filter((w) => w.length >= 2);
  spotWords.push(...rest);
  // Auf /events zeigen lässt sich nur, was die Seite auch filtern kann: ein Zeitraum, Gratis, EINE Kategorie.
  const pageFilter =
    rest.length === 0 && !hasSoftRange && catCount <= 1 && (range || free || pageCat)
      ? { from: range?.from ?? null, to: range?.to ?? null, category: pageCat, free }
      : null;
  return {
    active: true,
    range,
    evening,
    free,
    soft,
    rest,
    spotQuery: spotWords.join(" "),
    pageFilter,
  };
}

/** Prüft die Form eines Seiten-Filters aus der URL (/events?from=…&to=…&cat=…&free=1). */
export function readEventPageFilter(p: { get(name: string): string | null }): {
  range: DayRange | null;
  category: EventCategory | null;
  free: boolean;
} | null {
  const from = p.get("from");
  const to = p.get("to") ?? from;
  const c = p.get("cat");
  const free = p.get("free") === "1";
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const range = from && to && day.test(from) && day.test(to) && from <= to ? { from, to } : null;
  const category = c && (EVENT_CATEGORIES as string[]).includes(c) ? (c as EventCategory) : null;
  if (!range && !category && !free) return null;
  return { range, category, free };
}
