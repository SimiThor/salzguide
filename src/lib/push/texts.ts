// ═══════════════════════════════════════════════════════════════════════════════════════
//  Texte der Mitteilungen. EINE Stelle, reine Funktionen.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Regeln (BRAND_VOICE, doku/MITTEILUNGEN.md › Texte): Sätze aus echten Daten, nichts erfunden,
// kurz, keine Gedankenstriche, kein „losziehen", keine Beteuerungen. Gesperrte Pro-Spots nennen
// nie den Namen, nur die Gegend (die verrät die Karte als 🤫-Pin ohnehin).
//
// Spotnamen stehen nie hinter einer Präposition („am Gaisberg", „auf der Zistelalm", „in Fuschl"
// lassen sich nicht automatisch richtig bilden), sondern vor einem Doppelpunkt.
//
// Sprachen: alle 13 der App. Deutsch ist die Vorlage, Englisch und die übrigen folgen ihr Satz
// für Satz, mit den Begriffen der App (🤫-Etikett wie Explore.lockedLabel, Stadtname wie in messages/*).
// Unbekannte Sprache: Englisch (wie die App bei fehlenden Texten).

import type { ConditionKind, DayWeather } from "./conditions";

export type PushKind = ConditionKind | "trip";
export const PUSH_LANGS = ["de", "en", "it", "nl", "ko", "fr", "zh", "es", "pt", "pl", "cs", "hu", "sk"] as const;
type Lang = (typeof PUSH_LANGS)[number];

export type TextInput = {
  kind: PushKind;
  lang: string;
  locked: boolean;
  /** Spotname in der Sprache des Geräts (bei gesperrten Spots ungenutzt). */
  spotTitle: string;
  /** Gegend (spots.area), bei gesperrten Spots statt des Namens. */
  area: string | null;
  /** Seename (spots.lake_name), fürs Baden. */
  lake?: string | null;
  data: Record<string, number | string | null>;
  weather?: DayWeather;
};

export type PushText = { title: string; body: string };

const pick = (lang: string): Lang => ((PUSH_LANGS as readonly string[]).includes(lang) ? (lang as Lang) : "en");
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const NB = " ";

/** „Hintersee (Faistenau)" → „Hintersee". */
export function cleanLake(name: string | null | undefined): string | null {
  const s = (name ?? "").replace(/\s*\(.*?\)\s*/g, " ").trim();
  return s || null;
}

/** Englische Seenamen, wie Gäste sie kennen. Sonst „Lake <Name>". */
const LAKE_EN: Record<string, string> = {
  Fuschlsee: "Lake Fuschl",
  Wolfgangsee: "Lake Wolfgang",
  "Zeller See": "Lake Zell",
  "Goldegger See": "Lake Goldegg",
  Böndlsee: "Lake Böndl",
  Ritzensee: "Lake Ritzen",
};
/** Seename in der Sprache: Englisch übersetzt, alle anderen behalten den Namen vor Ort (so steht er auf den Schildern). */
export function lakeName(name: string | null | undefined, l: Lang): string | null {
  const s = cleanLake(name);
  if (!s || l !== "en") return s;
  return LAKE_EN[s] ?? (/see$/i.test(s) ? `Lake ${s}` : s);
}

/** Neuschnee in cm, auf 5 gerundet und nie unter 10 (Modellwert, keine Messung). */
export function snowCm(mm: unknown): number {
  const v = typeof mm === "number" && Number.isFinite(mm) ? mm : 0;
  return Math.max(10, Math.round(v / 5) * 5);
}

/** Uhrzeit mit geschütztem Leerzeichen, damit „9 Uhr" nie getrennt wird. */
function hourLabel(h: number, l: Lang): string {
  switch (l) {
    case "de":
      return `${h}${NB}Uhr`;
    case "en":
      return h === 12 ? "noon" : h < 12 ? `${h}${NB}am` : `${h - 12}${NB}pm`;
    case "fr":
      return `${h}${NB}h`;
    case "pt":
      return `${h}h`;
    case "ko":
      return `${h}시`;
    case "zh":
      return `${h}点`;
    case "hu":
      return `${h}`;
    default:
      return `${h}:00`;
  }
}

/** „6 Stunden" in Sprachen mit mehreren Mehrzahlformen (pl, cs, sk: 1 / 2 bis 4 / 5 und mehr). */
function slavic(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const t = n % 10;
  const h = n % 100;
  return t >= 2 && t <= 4 && !(h >= 12 && h <= 14) ? few : many;
}

/** Ungarisch: Artikel „az" vor Selbstlaut („az Obertrumer See"), sonst „a". */
const huArt = (w: string) => (/^[aáeéiíoóöőuúüű]/i.test(w) ? "az" : "a");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Alles, was eine Sprache braucht. Funktionen bekommen fertige Namen, Zahlen und Uhrzeiten. */
type Phr = {
  /** Trennzeichen nach Ort oder Spotname und Satzende (Chinesisch: volle Breite). */
  sep: string;
  end: string;
  secretTomorrow: string;
  secretToday: string;
  /** Ortsangaben für gesperrte Spots (nie der Name, nur die Gegend). */
  city: string;
  mountain: (a: string) => string;
  lake: (lake: string) => string;
  near: (a: string) => string;
  /** „Weißbach bei Lofer": nie „Bei … bei …". */
  around?: (a: string) => string;
  deg: (n: number) => string;
  fogTitle: string;
  fogBody: (spot: string, hour: string | null) => string;
  fogLocked: string;
  clearTitle: string;
  clearBody: (spot: string, hours: number | null) => string;
  clearLocked: string;
  swimTitle: (name: string, water: string | null, isLake: boolean) => string;
  /** Mit Wassertemperatur im Titel: Badewetter; ohne: nur die Sonne (sonst stünde „Badewetter" doppelt). Keine zweite Zahl: zwei Grad-Werte in einer Mitteilung liest man falsch. */
  swimBody: (hasWater: boolean) => string;
  swimLocked: (lake: string | null, water: string | null) => string;
  snowTitle: (cm: number) => string;
  snowBody: (spot: string) => string;
  snowLocked: string;
  tripTitle: (spot: string) => string;
  tripFallback: string;
  tripLockedFallback: string;
  weather: Record<DayWeather, string>;
};

const P: Record<Lang, Phr> = {
  de: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Geheimtipp für morgen", secretToday: "🤫 Geheimtipp für heute",
    city: "In Salzburg", mountain: (a) => `Am ${a}`, lake: (n) => `Am ${n}`, near: (a) => `Bei ${a}`, around: (a) => `Rund um ${a}`,
    deg: (n) => `${n}${NB}Grad`,
    fogTitle: "Morgen Sonne über dem Nebel",
    fogBody: (s, h) => (h ? `In Salzburg grau. ${s}: Sonne ab ${h}.` : `In Salzburg grau. ${s}: viel Sonne.`),
    fogLocked: "ein Spot am Berg über dem Nebel.",
    clearTitle: "Morgen klare Sicht",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} Stunden Sonne und weite Sicht.` : `${s}: Sonne und weite Sicht.`),
    clearLocked: "ein Aussichtsplatz mit klarer Sicht.",
    swimTitle: (n, w, isLake) => (w === null ? `${n}: Badewetter` : isLake ? `Der ${n} hat ${w}` : `${n}: ${w} Wasser`),
    swimBody: (w) => (w ? "Morgen ist Badewetter." : "Morgen scheint die Sonne."),
    swimLocked: (l, w) => `Ein Badeplatz${l ? ` am ${l}` : ""}${w ? `, ${w} im Wasser` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm Neuschnee`,
    snowBody: (s) => `${s}: morgen Sonne.`,
    snowLocked: "ein Spot mit Neuschnee und Sonne.",
    tripTitle: (s) => `Tipp für heute: ${s}`, tripFallback: "Unser Tipp.", tripLockedFallback: "Ein Spot aus Pro.",
    weather: { sunny: "Sonnig bis in den Nachmittag.", dryMorning: "Bis Mittag trocken.", mixed: "Meist trocken.", wet: "Geht auch bei Regen.", unknown: "" },
  },
  en: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Secret spot for tomorrow", secretToday: "🤫 Secret spot for today",
    city: "In Salzburg", mountain: (a) => `On the ${a}`, lake: (n) => `Near ${n}`, near: (a) => `Near ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Sun above the fog tomorrow",
    fogBody: (s, h) => (h ? `Grey in Salzburg. ${s}: sun from ${h}.` : `Grey in Salzburg. ${s}: lots of sun.`),
    fogLocked: "a mountain spot above the fog.",
    clearTitle: "Clear views tomorrow",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} hours of sun and views for miles.` : `${s}: sunshine and views for miles.`),
    clearLocked: "a viewpoint with clear skies.",
    swimTitle: (n, w) => (w === null ? `${n}: swimming weather` : `${n} is at ${w}`),
    swimBody: (w) => (w ? "Swimming weather tomorrow." : "Sunny tomorrow."),
    swimLocked: (l, w) => `A swimming spot${l ? ` on ${l}` : ""}${w ? `, water at ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm of fresh snow`,
    snowBody: (s) => `${s}: sunshine tomorrow.`,
    snowLocked: "a spot with fresh snow and sunshine.",
    tripTitle: (s) => `Today's tip: ${s}`, tripFallback: "Our pick.", tripLockedFallback: "A Pro spot.",
    weather: { sunny: "Sunny into the afternoon.", dryMorning: "Dry until noon.", mixed: "Mostly dry.", wet: "Good on a rainy day.", unknown: "" },
  },
  it: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Spot segreto per domani", secretToday: "🤫 Spot segreto per oggi",
    city: "A Salisburgo", mountain: (a) => `Sul ${a}`, lake: (n) => `Al ${n}`, near: (a) => `Vicino a ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Domani sole sopra la nebbia",
    fogBody: (s, h) => (h ? `Grigio a Salisburgo. ${s}: sole dalle ${h}.` : `Grigio a Salisburgo. ${s}: tanto sole.`),
    fogLocked: "uno spot in montagna sopra la nebbia.",
    clearTitle: "Domani cielo limpido",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} ${n === 1 ? "ora" : "ore"} di sole e vista a perdita d’occhio.` : `${s}: sole e vista a perdita d’occhio.`),
    clearLocked: "un belvedere con il cielo limpido.",
    swimTitle: (n, w) => (w === null ? `${n}: tempo da bagno` : `${n}: acqua a ${w}`),
    swimBody: (w) => (w ? "Domani è tempo da bagno." : "Domani sole."),
    swimLocked: (l, w) => `Un posto per fare il bagno${l ? ` al ${l}` : ""}${w ? `, acqua a ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm di neve fresca`,
    snowBody: (s) => `${s}: domani sole.`,
    snowLocked: "uno spot con neve fresca e sole.",
    tripTitle: (s) => `Consiglio di oggi: ${s}`, tripFallback: "Il nostro consiglio.", tripLockedFallback: "Uno spot di Pro.",
    weather: { sunny: "Sole fino al pomeriggio.", dryMorning: "Asciutto fino a mezzogiorno.", mixed: "Per lo più asciutto.", wet: "Bello anche con la pioggia.", unknown: "" },
  },
  nl: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Geheime tip voor morgen", secretToday: "🤫 Geheime tip voor vandaag",
    city: "In Salzburg", mountain: (a) => `Op de ${a}`, lake: (n) => `Aan de ${n}`, near: (a) => `Bij ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Morgen zon boven de mist",
    fogBody: (s, h) => (h ? `Grijs in Salzburg. ${s}: zon vanaf ${h}.` : `Grijs in Salzburg. ${s}: veel zon.`),
    fogLocked: "een plek op de berg boven de mist.",
    clearTitle: "Morgen helder zicht",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} uur zon en ver uitzicht.` : `${s}: zon en ver uitzicht.`),
    clearLocked: "een uitzichtpunt met helder zicht.",
    swimTitle: (n, w) => (w === null ? `${n}: zwemweer` : `${n}: water van ${w}`),
    swimBody: (w) => (w ? "Morgen is het zwemweer." : "Morgen zon."),
    swimLocked: (l, w) => `Een zwemplek${l ? ` aan de ${l}` : ""}${w ? `, water van ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm verse sneeuw`,
    snowBody: (s) => `${s}: morgen zon.`,
    snowLocked: "een plek met verse sneeuw en zon.",
    tripTitle: (s) => `Tip voor vandaag: ${s}`, tripFallback: "Onze tip.", tripLockedFallback: "Een spot uit Pro.",
    weather: { sunny: "Zonnig tot in de middag.", dryMorning: "Droog tot 12 uur.", mixed: "Meestal droog.", wet: "Ook leuk bij regen.", unknown: "" },
  },
  ko: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 내일의 비밀 스팟", secretToday: "🤫 오늘의 비밀 스팟",
    city: "잘츠부르크 시내", mountain: (a) => a, lake: (n) => `${n} 호숫가`, near: (a) => `${a} 근처`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "내일 안개 위로 햇살",
    fogBody: (s, h) => (h ? `잘츠부르크는 흐림. ${s}: ${h}부터 햇살.` : `잘츠부르크는 흐림. ${s}: 햇살 가득.`),
    fogLocked: "안개 위 산속 스팟.",
    clearTitle: "내일 맑고 탁 트인 전망",
    clearBody: (s, n) => (n !== null ? `${s}: 햇살 ${n}시간, 멀리까지 보이는 전망.` : `${s}: 햇살과 멀리까지 보이는 전망.`),
    clearLocked: "맑은 하늘의 전망 스팟.",
    swimTitle: (n, w) => (w === null ? `${n}: 물놀이 날씨` : `${n} 수온 ${w}`),
    swimBody: (w) => (w ? "내일은 물놀이하기 좋은 날씨." : "내일 맑음."),
    swimLocked: (l, w) => `${l ? `${l}의 ` : ""}수영 스팟${w ? `, 수온 ${w}` : ""}.`,
    snowTitle: (cm) => `신설 ${cm}${NB}cm`,
    snowBody: (s) => `${s}: 내일 맑음.`,
    snowLocked: "신설과 햇살이 있는 스팟.",
    tripTitle: (s) => `오늘의 추천: ${s}`, tripFallback: "저희 추천.", tripLockedFallback: "Pro 스팟.",
    weather: { sunny: "오후까지 맑음.", dryMorning: "정오까지 비 없음.", mixed: "대체로 비 없음.", wet: "비 오는 날에도 좋은 곳.", unknown: "" },
  },
  fr: {
    sep: `${NB}: `, end: ".",
    secretTomorrow: "🤫 Spot secret pour demain", secretToday: "🤫 Spot secret pour aujourd’hui",
    city: "À Salzbourg", mountain: (a) => `Sur le ${a}`, lake: (n) => `Au bord du ${n}`, near: (a) => `Près de ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Demain, soleil au-dessus du brouillard",
    fogBody: (s, h) => (h ? `Gris à Salzbourg. ${s}${NB}: soleil dès ${h}.` : `Gris à Salzbourg. ${s}${NB}: beaucoup de soleil.`),
    fogLocked: "un spot en montagne au-dessus du brouillard.",
    clearTitle: "Demain, vue dégagée",
    clearBody: (s, n) => (n !== null ? `${s}${NB}: ${n}${NB}${n === 1 ? "heure" : "heures"} de soleil et vue à perte de vue.` : `${s}${NB}: soleil et vue à perte de vue.`),
    clearLocked: "un point de vue par ciel dégagé.",
    swimTitle: (n, w) => (w === null ? `${n}${NB}: temps de baignade` : `${n}${NB}: eau à ${w}`),
    swimBody: (w) => (w ? "Demain, temps de baignade." : "Soleil demain."),
    swimLocked: (l, w) => `Un coin baignade${l ? ` au bord du ${l}` : ""}${w ? `, eau à ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm de neige fraîche`,
    snowBody: (s) => `${s}${NB}: soleil demain.`,
    snowLocked: "un spot avec neige fraîche et soleil.",
    tripTitle: (s) => `Conseil du jour${NB}: ${s}`, tripFallback: "Notre conseil.", tripLockedFallback: "Un spot de Pro.",
    weather: { sunny: "Ensoleillé jusqu’à l’après-midi.", dryMorning: "Sec jusqu’à midi.", mixed: "Plutôt sec.", wet: "Idéal aussi par temps de pluie.", unknown: "" },
  },
  zh: {
    sep: "：", end: "。",
    secretTomorrow: "🤫 明日秘密地点", secretToday: "🤫 今日秘密地点",
    city: "萨尔茨堡市区", mountain: (a) => `${a}一带`, lake: (n) => `${n}湖畔`, near: (a) => `${a}附近`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "明天云海之上有阳光",
    fogBody: (s, h) => (h ? `萨尔茨堡阴天。${s}：${h}起出太阳。` : `萨尔茨堡阴天。${s}：阳光充足。`),
    fogLocked: "云海之上的山间地点。",
    clearTitle: "明天能见度高",
    clearBody: (s, n) => (n !== null ? `${s}：${n}小时日照，视野开阔。` : `${s}：阳光明媚，视野开阔。`),
    clearLocked: "晴空下的观景点。",
    swimTitle: (n, w) => (w === null ? `${n}：适合游泳` : `${n}水温${w}`),
    swimBody: (w) => (w ? "明天适合游泳。" : "明天晴。"),
    swimLocked: (l, w) => `${l ? `${l}的` : "一处"}游泳地点${w ? `，水温${w}` : ""}。`,
    snowTitle: (cm) => `新雪${cm}${NB}厘米`,
    snowBody: (s) => `${s}：明天晴。`,
    snowLocked: "有新雪和阳光的地点。",
    tripTitle: (s) => `今日推荐：${s}`, tripFallback: "我们的推荐。", tripLockedFallback: "一处Pro地点。",
    weather: { sunny: "晴到下午。", dryMorning: "中午前无雨。", mixed: "大致无雨。", wet: "雨天也适合。", unknown: "" },
  },
  es: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Secreto para mañana", secretToday: "🤫 Secreto para hoy",
    city: "En Salzburgo", mountain: (a) => `En el ${a}`, lake: (n) => `En el ${n}`, near: (a) => `Cerca de ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Mañana sol sobre la niebla",
    fogBody: (s, h) => (h ? `Gris en Salzburgo. ${s}: sol desde las ${h}.` : `Gris en Salzburgo. ${s}: mucho sol.`),
    fogLocked: "un sitio en la montaña sobre la niebla.",
    clearTitle: "Mañana vistas despejadas",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} ${n === 1 ? "hora" : "horas"} de sol y vistas a lo lejos.` : `${s}: sol y vistas a lo lejos.`),
    clearLocked: "un mirador con el cielo despejado.",
    swimTitle: (n, w) => (w === null ? `${n}: tiempo de baño` : `${n}: agua a ${w}`),
    swimBody: (w) => (w ? "Mañana hace tiempo de baño." : "Mañana sol."),
    swimLocked: (l, w) => `Un sitio para bañarse${l ? ` en el ${l}` : ""}${w ? `, agua a ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm de nieve nueva`,
    snowBody: (s) => `${s}: mañana sol.`,
    snowLocked: "un sitio con nieve nueva y sol.",
    tripTitle: (s) => `Consejo para hoy: ${s}`, tripFallback: "Nuestro consejo.", tripLockedFallback: "Un sitio de Pro.",
    weather: { sunny: "Soleado hasta la tarde.", dryMorning: "Seco hasta mediodía.", mixed: "Casi todo seco.", wet: "Bien también con lluvia.", unknown: "" },
  },
  pt: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Dica secreta para amanhã", secretToday: "🤫 Dica secreta para hoje",
    city: "Em Salzburgo", mountain: (a) => `No ${a}`, lake: (n) => `No ${n}`, near: (a) => `Perto de ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Amanhã sol acima do nevoeiro",
    fogBody: (s, h) => (h ? `Cinzento em Salzburgo. ${s}: sol a partir das ${h}.` : `Cinzento em Salzburgo. ${s}: muito sol.`),
    fogLocked: "um sítio na montanha acima do nevoeiro.",
    clearTitle: "Amanhã vista desimpedida",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} ${n === 1 ? "hora" : "horas"} de sol e vista ao longe.` : `${s}: sol e vista ao longe.`),
    clearLocked: "um miradouro com céu limpo.",
    swimTitle: (n, w) => (w === null ? `${n}: tempo de banhos` : `${n}: água a ${w}`),
    swimBody: (w) => (w ? "Amanhã está bom para nadar." : "Amanhã sol."),
    swimLocked: (l, w) => `Um sítio para nadar${l ? ` no ${l}` : ""}${w ? `, água a ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm de neve fresca`,
    snowBody: (s) => `${s}: amanhã sol.`,
    snowLocked: "um sítio com neve fresca e sol.",
    tripTitle: (s) => `Dica para hoje: ${s}`, tripFallback: "A nossa dica.", tripLockedFallback: "Um sítio do Pro.",
    weather: { sunny: "Sol até à tarde.", dryMorning: "Seco até ao meio-dia.", mixed: "Quase sempre seco.", wet: "Bom também com chuva.", unknown: "" },
  },
  pl: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Sekretny spot na jutro", secretToday: "🤫 Sekretny spot na dziś",
    // Die Berge der Gegenden enden alle auf „berg": Ortsfall mit „-u" (na Gaisbergu).
    city: "W Salzburgu", mountain: (a) => `Na ${a}u`, lake: (n) => `Nad jeziorem ${n}`, near: (a) => `W okolicy ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Jutro słońce nad mgłą",
    fogBody: (s, h) => (h ? `W Salzburgu szaro. ${s}: słońce od ${h}.` : `W Salzburgu szaro. ${s}: dużo słońca.`),
    fogLocked: "spot w górach nad mgłą.",
    clearTitle: "Jutro dobra widoczność",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} ${slavic(n, "godzina", "godziny", "godzin")} słońca i daleki widok.` : `${s}: słońce i daleki widok.`),
    clearLocked: "punkt widokowy przy czystym niebie.",
    swimTitle: (n, w) => (w === null ? `${n}: pogoda na kąpiel` : `${n}: woda ${w}`),
    swimBody: (w) => (w ? "Jutro pogoda na kąpiel." : "Jutro słońce."),
    swimLocked: (l, w) => `Miejsce do kąpieli${l ? ` nad jeziorem ${l}` : ""}${w ? `, woda ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm świeżego śniegu`,
    snowBody: (s) => `${s}: jutro słońce.`,
    snowLocked: "spot ze świeżym śniegiem i słońcem.",
    tripTitle: (s) => `Propozycja na dziś: ${s}`, tripFallback: "Nasza propozycja.", tripLockedFallback: "Spot z Pro.",
    weather: { sunny: "Słonecznie do popołudnia.", dryMorning: "Sucho do południa.", mixed: "Przeważnie sucho.", wet: "Dobre też na deszcz.", unknown: "" },
  },
  cs: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Tajný tip na zítra", secretToday: "🤫 Tajný tip na dnešek",
    city: "V Salcburku", mountain: (a) => `Na ${a}u`, lake: (n) => `U jezera ${n}`, near: (a) => `Nedaleko ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Zítra slunce nad mlhou",
    fogBody: (s, h) => (h ? `V Salcburku šedivo. ${s}: slunce od ${h}.` : `V Salcburku šedivo. ${s}: hodně slunce.`),
    fogLocked: "spot v horách nad mlhou.",
    clearTitle: "Zítra dobrá viditelnost",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} ${slavic(n, "hodina", "hodiny", "hodin")} slunce a daleký výhled.` : `${s}: slunce a daleký výhled.`),
    clearLocked: "vyhlídka za jasného počasí.",
    swimTitle: (n, w) => (w === null ? `${n}: počasí na koupání` : `${n}: voda ${w}`),
    swimBody: (w) => (w ? "Zítra počasí na koupání." : "Zítra slunce."),
    swimLocked: (l, w) => `Místo ke koupání${l ? ` u jezera ${l}` : ""}${w ? `, voda ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm čerstvého sněhu`,
    snowBody: (s) => `${s}: zítra slunce.`,
    snowLocked: "spot s čerstvým sněhem a sluncem.",
    tripTitle: (s) => `Tip na dnešek: ${s}`, tripFallback: "Náš tip.", tripLockedFallback: "Spot z Pro.",
    weather: { sunny: "Slunečno až do odpoledne.", dryMorning: "Do poledne sucho.", mixed: "Většinou sucho.", wet: "Dobré i za deště.", unknown: "" },
  },
  hu: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Titkos hely holnapra", secretToday: "🤫 Titkos hely mára",
    // Die Berge enden auf „berg": „a Gaisbergen" (Felület-rag -en).
    city: "Salzburgban", mountain: (a) => `${cap(huArt(a))} ${a}en`, lake: (n) => `${cap(huArt(n))} ${n} partján`, near: (a) => `${a} közelében`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Holnap napsütés a köd felett",
    fogBody: (s, h) => (h ? `Salzburgban szürke idő. ${s}: napsütés ${h} órától.` : `Salzburgban szürke idő. ${s}: sok napsütés.`),
    fogLocked: "egy hegyi hely a köd felett.",
    clearTitle: "Holnap tiszta kilátás",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} óra napsütés és messzi kilátás.` : `${s}: napsütés és messzi kilátás.`),
    clearLocked: "egy kilátópont tiszta égbolttal.",
    swimTitle: (n, w) => (w === null ? `${n}: strandidő` : `${n}: ${w} a víz`),
    swimBody: (w) => (w ? "Holnap strandidő." : "Holnap napsütés."),
    swimLocked: (l, w) => `${l ? `Fürdőhely ${huArt(l)} ${l} partján` : "Egy fürdőhely"}${w ? `, ${w} a víz` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm friss hó`,
    snowBody: (s) => `${s}: holnap napsütés.`,
    snowLocked: "egy hely friss hóval és napsütéssel.",
    tripTitle: (s) => `Mai tipp: ${s}`, tripFallback: "A mi tippünk.", tripLockedFallback: "Egy Pro hely.",
    weather: { sunny: "Napos délutánig.", dryMorning: "Délig száraz.", mixed: "Többnyire száraz.", wet: "Esőben is jó.", unknown: "" },
  },
  sk: {
    sep: ": ", end: ".",
    secretTomorrow: "🤫 Tajný tip na zajtra", secretToday: "🤫 Tajný tip na dnes",
    city: "V Salzburgu", mountain: (a) => `Na ${a}u`, lake: (n) => `Pri jazere ${n}`, near: (a) => `Neďaleko ${a}`,
    deg: (n) => `${n}${NB}°C`,
    fogTitle: "Zajtra slnko nad hmlou",
    fogBody: (s, h) => (h ? `V Salzburgu šedo. ${s}: slnko od ${h}.` : `V Salzburgu šedo. ${s}: veľa slnka.`),
    fogLocked: "spot v horách nad hmlou.",
    clearTitle: "Zajtra dobrá viditeľnosť",
    clearBody: (s, n) => (n !== null ? `${s}: ${n} ${slavic(n, "hodina", "hodiny", "hodín")} slnka a ďaleký výhľad.` : `${s}: slnko a ďaleký výhľad.`),
    clearLocked: "vyhliadka pri jasnej oblohe.",
    swimTitle: (n, w) => (w === null ? `${n}: počasie na kúpanie` : `${n}: voda ${w}`),
    swimBody: (w) => (w ? "Zajtra počasie na kúpanie." : "Zajtra slnko."),
    swimLocked: (l, w) => `Miesto na kúpanie${l ? ` pri jazere ${l}` : ""}${w ? `, voda ${w}` : ""}.`,
    snowTitle: (cm) => `${cm}${NB}cm čerstvého snehu`,
    snowBody: (s) => `${s}: zajtra slnko.`,
    snowLocked: "spot s čerstvým snehom a slnkom.",
    tripTitle: (s) => `Tip na dnes: ${s}`, tripFallback: "Náš tip.", tripLockedFallback: "Spot z Pro.",
    weather: { sunny: "Slnečno až do popoludnia.", dryMorning: "Do obeda sucho.", mixed: "Väčšinou sucho.", wet: "Dobré aj v daždi.", unknown: "" },
  },
};

/** Stadtteile von Salzburg (spots.area): für Gäste einfach „Salzburg". */
const CITY = new Set(["Stadt Salzburg", "Altstadt", "Neustadt", "Salzburg-Süd", "Aigen", "Leopoldskron", "Hellbrunn"]);
const MOUNTAIN = new Set(["Gaisberg", "Mönchsberg", "Kapuzinerberg"]);

/**
 * Die Gegend eines gesperrten Spots als Ortsangabe: „Bei St. Gilgen", „In Salzburg", „Am Gaisberg", „Am Wolfgangsee".
 * Nie „St. Gilgen: ein Platz über dem Nebel": Die Gegend ist meist ein Ort im Tal, der Spot liegt darüber (Anton
 * 05.12.2026). Deckt alle Werte von spots.area ab (Prüfskript); Unbekanntes bekommt „Bei …".
 */
export function areaPhrase(area: string | null, l: Lang): string | null {
  const a = (area ?? "").trim();
  if (!a) return null;
  const p = P[l];
  if (CITY.has(a)) return p.city;
  if (MOUNTAIN.has(a)) return p.mountain(a);
  const lake = /^(.+?)-Region$/.exec(a);
  if (lake) return p.lake(lakeName(lake[1], l) ?? lake[1]);
  // „Weißbach bei Lofer", „Hof bei Salzburg": nie „Bei … bei …".
  if (/ bei /.test(a)) return (p.around ?? p.near)(a);
  const region = /^Region (.+)$/.exec(a);
  if (region) return p.near(region[1]);
  return p.near(a);
}

/** „Bei St. Gilgen: ein Spot …" oder ohne Gegend „Ein Spot …". */
function withArea(area: string | null, text: string, l: Lang): string {
  const where = areaPhrase(area, l);
  return where ? `${where}${P[l].sep}${text}` : cap(text);
}

function build(i: TextInput): PushText {
  const l = pick(i.lang);
  const p = P[l];
  const spot = i.spotTitle.trim();

  switch (i.kind) {
    case "fog": {
      if (i.locked) return { title: p.secretTomorrow, body: withArea(i.area, p.fogLocked, l) };
      // Gemessen wird der Nebel im Tal bei der Stadt Salzburg (run.ts › VALLEY), darum „In Salzburg".
      const h = int(i.data.abStunde);
      return { title: p.fogTitle, body: p.fogBody(spot, h !== null ? hourLabel(h, l) : null) };
    }
    case "clear": {
      if (i.locked) return { title: p.secretTomorrow, body: withArea(i.area, p.clearLocked, l) };
      // Fehlt die Zahl, lieber ohne als erfunden.
      return { title: p.clearTitle, body: p.clearBody(spot, int(i.data.sonneH)) };
    }
    case "swim": {
      const water = int(i.data.wasserC);
      const lake = lakeName(i.lake, l);
      const w = water !== null ? p.deg(water) : null;
      // Gesperrt nie den Spotnamen: ohne Seename nur die Wassertemperatur.
      if (i.locked) return { title: p.secretTomorrow, body: p.swimLocked(lake, w) };
      const name = lake ?? spot;
      return { title: p.swimTitle(name, w, /see$/i.test(name)), body: p.swimBody(w !== null) };
    }
    case "snow": {
      if (i.locked) return { title: p.secretTomorrow, body: withArea(i.area, p.snowLocked, l) };
      // Der Ort steht im Text vorn: Der Titel bleibt kurz, auch bei langen Spotnamen.
      return { title: p.snowTitle(snowCm(i.data.neuschneeMm)), body: p.snowBody(spot) };
    }
    case "trip": {
      const w = p.weather[i.weather ?? "unknown"];
      if (i.locked) {
        const where = areaPhrase(i.area, l);
        const lower = w ? w.charAt(0).toLowerCase() + w.slice(1) : "";
        return {
          title: p.secretToday,
          body: where && lower ? `${where}${p.sep}${lower}` : where ? `${where}${p.end}` : w || p.tripLockedFallback,
        };
      }
      return { title: p.tripTitle(spot), body: w || p.tripFallback };
    }
  }
}

/** Fertiger Text, gekürzt auf die Grenzen der Tabelle, ohne Gedankenstriche. */
export function pushText(i: TextInput): PushText {
  const t = build(i);
  const clean = (s: string, max: number) => {
    const x = s.replace(/\s*[–—]\s*/g, ", ").replace(/[^\S\u00a0]+/g, " ").trim();
    return x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x;
  };
  return { title: clean(t.title, 120), body: clean(t.body, 240) };
}
