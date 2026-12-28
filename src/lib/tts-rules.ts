import { hashTexts } from "./spot-hash";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Die Regeln der Stimmen. Reine Funktionen, keine Server-Imports.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Hier steht, was PointForm, TourForm, die Server-Actions und `npm run voice:check` gemeinsam
// wissen müssen: Wann ist eine Datei aktuell, welche Stimmen braucht ein Punkt, wann darf
// eine Runde live gehen, welche Stimme bekommt eine KI-Runde. Client-sicher, damit das
// Formular dieselbe Regel anzeigt, die der Server beim Speichern anwendet, und das
// Prüf-Skript die echte Regel importiert statt eines Nachbaus.
//
// Das Modell dahinter (Migration 0068): Text je Punkt und Sprache, Dateien je Punkt, Sprache
// UND Stimme, und die Runde trägt genau eine Stimme.

export type VoiceKind = "synthetic" | "cloned" | "human";
export const VOICE_KINDS: readonly VoiceKind[] = ["synthetic", "cloned", "human"];

/**
 * Sprech-Einstellungen einer Stimme (ElevenLabs voice_settings). Je Stimme, weil ElevenLabs
 * selbst je Stimme eine Empfehlung fuehrt und ein Klon nur mit seinen eigenen Werten wie
 * das Original klingt (Migration 0069).
 */
export type VoiceSettings = {
  stability: number;
  similarity: number;
  style: number;
  speed: number;
  speakerBoost: boolean;
  /** Das ElevenLabs-Modell dieser Stimme (Migration 0092). */
  model: TtsModel;
  /**
   * Nur eleven_v4 mit einem Profi-Klon, der auf v4 trainiert ist (0..1). null = nicht
   * mitschicken. ElevenLabs empfiehlt 0; Antons Stimme spricht mit 1 (Hoervergleich 28.12.2026).
   */
  cloneStrength: number | null;
};

/**
 * Das Modell gehoert zur STIMME, nicht zum ganzen System (Migration 0092). Toni ist Standard-
 * und Navi-Stimme mit hunderten fertigen v2-Dateien; eine globale Umstellung haette alte und
 * neue Dateien in einer Runde hoerbar gemischt. Bestehende Stimmen bleiben auf v2, bis Anton
 * nach einer Hoerprobe umstellt.
 *
 * eleven_v4 kennt nur Stabilitaet und Aehnlichkeit (dazu Clone Strength bei Profi-Klonen);
 * Stil, Tempo und SSML gibt es dort nicht. Die Werte bleiben in der Zeile stehen, werden fuer
 * v4 aber nicht geschickt.
 */
export type TtsModel = "eleven_multilingual_v2" | "eleven_v4";
export const TTS_MODELS: readonly TtsModel[] = ["eleven_multilingual_v2", "eleven_v4"];
export const TTS_MODEL_DEFAULT: TtsModel = "eleven_multilingual_v2";

/** Kennt das Modell Stil, Tempo und Speaker Boost? (v4 nicht.) */
export function modelHasStyleAndSpeed(model: TtsModel): boolean {
  return model === "eleven_multilingual_v2";
}

/** ElevenLabs' Standard fuer neue Stimmen. Tempo 1,0 = so, wie die Stimme wirklich spricht. */
export const ELEVEN_DEFAULT_SETTINGS: VoiceSettings = {
  stability: 0.5,
  similarity: 0.75,
  style: 0,
  speed: 1.0,
  speakerBoost: true,
  model: TTS_MODEL_DEFAULT,
  cloneStrength: null,
};

export const VOICE_SETTING_RANGE = {
  stability: [0, 1],
  similarity: [0, 1],
  style: [0, 1],
  speed: [0.7, 1.2],
  cloneStrength: [0, 1],
} as const;

const clamp = (v: unknown, fallback: number, [lo, hi]: readonly [number, number]) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)) : fallback;
};

/** Eingaben (Formular, DB, ElevenLabs-Antwort) in gueltige Einstellungen zwingen. */
export function cleanVoiceSettings(raw: Partial<Record<keyof VoiceSettings, unknown>> | null | undefined): VoiceSettings {
  const d = ELEVEN_DEFAULT_SETTINGS;
  const model = TTS_MODELS.includes(raw?.model as TtsModel) ? (raw?.model as TtsModel) : d.model;
  return {
    stability: clamp(raw?.stability, d.stability, VOICE_SETTING_RANGE.stability),
    similarity: clamp(raw?.similarity, d.similarity, VOICE_SETTING_RANGE.similarity),
    style: clamp(raw?.style, d.style, VOICE_SETTING_RANGE.style),
    speed: clamp(raw?.speed, d.speed, VOICE_SETTING_RANGE.speed),
    speakerBoost: typeof raw?.speakerBoost === "boolean" ? raw.speakerBoost : d.speakerBoost,
    model,
    // Nur v4 kennt Clone Strength; bei v2 bleibt die Anfrage exakt die alte.
    cloneStrength: model === "eleven_v4" ? cleanCloneStrength(raw?.cloneStrength) : null,
  };
}

/** Leer heisst "nicht schicken" (null), nicht 0: 0 ist ein echter Wert (ElevenLabs' Empfehlung). */
function cleanCloneStrength(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return null;
  const n = clamp(v, NaN, VOICE_SETTING_RANGE.cloneStrength);
  return Number.isFinite(n) ? n : null;
}

export type VoiceRow = {
  id: string;
  key: string;
  name: string;
  kind: VoiceKind;
  elevenVoiceId: string | null;
  personName: string | null;
  isDefault: boolean;
  sortOrder: number;
  settings: VoiceSettings;
};

/** Was der Player über die Stimme einer Runde wissen darf: Name und Art, nie die ID. */
export type VoiceInfo = { name: string; kind: VoiceKind; personName: string | null };

export const ELEVEN_VOICE_ID_RE = /^[A-Za-z0-9]{10,40}$/;

export type AudioKind = "voll" | "kostprobe";

/**
 * Der Hash, den eine Datei trägt: NUR der Text.
 *
 * Nicht die Stimme (die ist der Schlüssel voice_id) und nicht Modell oder Settings (die
 * stehen informativ in tts_profile). Sonst würde ein geändertes Sprechtempo in der ENV 228
 * Dateien für veraltet erklären und zu einer 228-Dateien-Rechnung einladen. Derselbe
 * Em-Dash-Strip wie beim Speichern, sonst gälte jeder gespeicherte Text als geändert.
 */
export function ttsTextHash(text: string): string {
  return hashTexts([text]);
}

/**
 * Welche ElevenLabs-ID eine Stimme spricht. KEIN hart kodierter Fallback mehr: Eine still
 * falsche Stimme ist genau der Fehler, gegen den das Feature gebaut ist. Die ENV gilt nur
 * noch als Brücke für den Standard, bis seine ID im Admin steht.
 */
export function elevenIdOf(
  v: Pick<VoiceRow, "elevenVoiceId" | "isDefault" | "kind">,
  env: { ELEVENLABS_VOICE_ID?: string },
): string | null {
  if (v.kind === "human") return null;
  const own = v.elevenVoiceId?.trim();
  if (own) return own;
  const bridge = v.isDefault ? env.ELEVENLABS_VOICE_ID?.trim() : "";
  return bridge || null;
}

/** Der Standard, mit Netz für das Fenster zwischen „alten Standard löschen" und „neuen setzen". */
export function pickDefaultVoice(voices: VoiceRow[]): VoiceRow | null {
  return (
    voices.find((v) => v.isDefault) ??
    voices.find((v) => v.key === "toni") ??
    [...voices].sort((a, b) => a.sortOrder - b.sortOrder)[0] ??
    null
  );
}

// ── Zustand einer Datei ────────────────────────────────────────────────────────────────
export type FileState = "ok" | "missing" | "text_changed" | "object_missing" | "unhashed";

export function fileState(
  f: { url: string | null; hash: string | null; objectExists: boolean },
  wantHash: string,
): FileState {
  if (!f.url) return "missing";
  if (!f.objectExists) return "object_missing";
  // Altbestand und manuelle Uploads tragen keinen Hash. Sie gelten als aktuell: Wer sie
  // neu vertonen will, sagt das ausdrücklich (force), nie der Sammel-Knopf.
  if (f.hash === null) return "unhashed";
  return f.hash === wantHash ? "ok" : "text_changed";
}

/** Aktuell heißt: kein Aufruf nötig. */
export function fileCurrent(s: FileState): boolean {
  return s === "ok" || s === "unhashed";
}

/** Was „Prüfen" an der Runde zurückgibt: je fehlender oder veralteter Datei ein Eintrag. */
export type PlanReason = Exclude<FileState, "ok" | "unhashed">;
export type PlanItem = { pointId: string; lang: string; kind: AudioKind; chars: number; reason: PlanReason };
export type VoicePlan = {
  items: PlanItem[];
  /** Zahl der Dateien, die es für diese Stimme geben sollte (Texte vorhanden). */
  wanted: number;
  chars: number;
};

/** Wo eine Stimme in Gebrauch ist (Löschen nur, wenn beides 0). */
export type VoiceUsage = { tours: number; files: number };

// ── Welche Stimmen ein Punkt braucht ───────────────────────────────────────────────────
/**
 * Die Stimmen der VERÖFFENTLICHTEN Runden, in denen ein Punkt steckt. Entwürfe zählen erst
 * beim Veröffentlichen der Runde: Sonst blockierte eine Giro-Vorbereitung mit Antons
 * Stimme jede Tippfehler-Korrektur an einem Punkt, der bei Route 66 längst live ist.
 */
export function requiredVoiceIds(publishedTourVoiceIds: (string | null | undefined)[]): string[] {
  return [...new Set(publishedTourVoiceIds.filter((v): v is string => Boolean(v)))];
}

export type VoiceFileRef = { url: string | null; hash: string | null };

/**
 * Darf ein Punkt live gehen? Für jede Pflicht-Stimme braucht jede Sprache eine Volldatei;
 * steckt er in keiner veröffentlichten Runde, reicht EINE Stimme komplett (keine
 * Toni-Kosten für einen Punkt, der für Antons Runde vorbereitet wird).
 */
export function pointVoicesPublishable(input: {
  required: string[];
  langs: readonly string[];
  /** voiceId -> lang -> Datei */
  files: Record<string, Record<string, VoiceFileRef>>;
}): boolean {
  const complete = (voiceId: string) =>
    input.langs.every((l) => Boolean(input.files[voiceId]?.[l]?.url));
  if (input.required.length) return input.required.every(complete);
  return Object.keys(input.files).some(complete);
}

// ── Darf eine Runde live gehen? ────────────────────────────────────────────────────────
export type TourGateStop = {
  pointId: string;
  /** lang -> Sprechtext (leer/fehlend = keine Sprache) */
  textByLang: Record<string, string>;
  /** lang -> Datei der RUNDEN-Stimme */
  files: Record<string, VoiceFileRef>;
};
export type TourGateMiss = { pointId: string; lang: string; reason: "missing" | "text_changed" };

const FALLBACK_LANG = "de";

/**
 * Das Gate sichert die EINE Stimme, nicht die Übersetzungs-Vollständigkeit:
 *
 *   - Jede Station braucht die DEUTSCHE Volldatei der Runden-Stimme. Deutsch ist die
 *     Sprache, auf die der Player zurückfällt; ohne sie wäre die Station stumm.
 *   - Keine vorhandene Datei darf einen älteren Text sprechen (text_changed).
 *   - Fehlt eine andere Sprache, blockiert das NICHT: Der Player spielt dann wie bisher
 *     die deutsche Datei (voiced(locale) ?? voiced(de)), also weiterhin dieselbe Stimme.
 *     „Prüfen" an der Runde zeigt diese Lücken trotzdem, mit Zeichen und Kosten.
 *
 * Kostproben blockieren nie (fehlt eine, zeigt der Player das Schloss). Die Existenz im
 * Bucket prüft „Prüfen", nicht das Gate: Das Gate ist eine reine Datenbank-Frage.
 */
export function tourVoiceGate(stops: TourGateStop[], langs: readonly string[]): TourGateMiss[] {
  const out: TourGateMiss[] = [];
  for (const s of stops) {
    for (const lang of langs) {
      const f = s.files[lang];
      const text = (s.textByLang[lang] ?? "").trim();
      if (!f?.url) {
        if (lang === FALLBACK_LANG) out.push({ pointId: s.pointId, lang, reason: "missing" });
        continue;
      }
      if (f.hash !== null && text && f.hash !== ttsTextHash(text))
        out.push({ pointId: s.pointId, lang, reason: "text_changed" });
    }
  }
  return out;
}

// ── KI- und gespeicherte Runden ────────────────────────────────────────────────────────
/**
 * Die eine Stimme einer Runde, die nicht kuratiert ist: die mit der größten Abdeckung über
 * die Punkte, bei Gleichstand der Standard, danach die kleinste ID (deterministisch).
 * null, wenn kein Punkt eine Datei hat.
 */
export function pickRoundVoice(
  points: { voiceIds: string[] }[],
  defaultId: string | null,
): string | null {
  const count = new Map<string, number>();
  for (const p of points) for (const v of new Set(p.voiceIds)) count.set(v, (count.get(v) ?? 0) + 1);
  if (!count.size) return null;
  const best = Math.max(...count.values());
  const tied = [...count.entries()].filter(([, n]) => n === best).map(([v]) => v);
  if (defaultId && tied.includes(defaultId)) return defaultId;
  return tied.sort()[0];
}

// ── Offenlegung ────────────────────────────────────────────────────────────────────────
export type DisclosureKey = "aiVoice" | "aiVoiceClone" | "humanVoice";

/** Welcher Satz unter dem Play-Knopf steht (docs/39 §2). */
export function disclosureOf(
  v: VoiceInfo | null | undefined,
): { key: DisclosureKey; name: string | null } {
  if (!v || v.kind === "synthetic") return { key: "aiVoice", name: null };
  const name = v.personName ?? v.name;
  return { key: v.kind === "cloned" ? "aiVoiceClone" : "humanVoice", name };
}

/** Stimme -> Zahl der Sprachen mit Volldatei, aus eingebetteten Datei-Zeilen (Listen im Admin). */
export function countVoicedLangs(
  rows: { lang: string; voice_id: string; audio_url: string | null }[] | null | undefined,
): Record<string, number> {
  const langs = new Map<string, Set<string>>();
  for (const r of rows ?? []) {
    if (!r.audio_url) continue;
    if (!langs.has(r.voice_id)) langs.set(r.voice_id, new Set());
    langs.get(r.voice_id)!.add(r.lang);
  }
  return Object.fromEntries([...langs].map(([v, s]) => [v, s.size]));
}

/** Dauer aus der Dateigröße: mp3_44100_96 ist konstante Bitrate, 96 kbit/s. */
export function durationFromBytes(bytes: number): number {
  return Math.max(1, Math.round((bytes * 8) / 96000));
}
