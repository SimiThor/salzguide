// Client-sichere Typen für den KI-Assistenten (KEIN Server-Import) -> dürfen im
// Browser-Bundle landen (Chat-Sheet, Verlauf). EventItem kommt aus events-format
// (ebenfalls client-sicher).
import type { EventItem } from "./events-format";
import type { AiOrigin } from "./ai-origin";

export type AiSpotCard = {
  slug: string;
  title: string;
  shortDesc: string | null;
  emoji: string | null;
  imageUrl: string | null;
  // KI-Herkunft des Fotos (Art. 50 KI-VO, docs/39 §5a): auch die Spot-Karten IM Chat
  // können die erste Exposition des Bilds sein und tragen dann das Label.
  imageAiOrigin: AiOrigin | null;
  type: "activity" | "food";
  /**
   * Gesperrter Pro-Spot (nur für Betrachter ohne Pro). Dann ist NICHTS daran echt: `slug` ist
   * `locked-<i>`, `title` das Wort „Geheimtipp“ der Sprache, Text, Emoji und Foto sind leer.
   * Gezeigt wird nur `previewUrl`, die winzige Blur-Vorschau, wie bei den gesperrten Pins der
   * Karte (lib/spots.ts). Ein Tipp darauf öffnet den Pro-Hinweis, nie eine Spot-Seite.
   */
  locked?: boolean;
  previewUrl?: string | null;
};

// Aktuelle Wassertemperatur eines Sees (aus unseren offiziellen Datenquellen).
export type WaterReading = { name: string; slug: string; tempC: number; at: string };

// Anfahrts-Widget: fertige Google-Maps-Links (Auto/Öffis) zu einem Spot.
export type AiDirections = {
  slug: string;
  name: string;
  recommendation: "auto" | "oeffis" | "beides";
  carUrl: string | null;
  transitUrl: string | null;
};

// Wetter-Widget: nur die relevanten Tage (heute/morgen) für einen Spot.
export type AiWeatherDay = {
  date: string;
  code: number; // WMO-Wettercode
  maxC: number;
  minC: number;
  rainProbPct: number;
};
export type AiWeather = { slug: string | null; name: string; days: AiWeatherDay[] };

// Öffnungszeiten-Widget: aktueller Status + heutige Zeiten (gecacht). source =
// 'google' -> „Powered by Google"-Attribution nötig; 'manual' -> ohne.
export type AiOpening = {
  slug: string;
  name: string;
  openNow: boolean;
  todayHours: string;
  source: "google" | "manual";
};

/**
 * Thema der App-Karte unter einer Toni-Antwort (nur im Web, lib/ai-assistant.ts › appNote):
 * Wanderung mit Führung, Audio-Tour, offline allgemein, direkte Frage nach der App.
 */
export const AI_APP_TOPICS = ["hike", "audio", "offline", "app"] as const;
export type AiAppTopic = (typeof AI_APP_TOPICS)[number];
export function isAiAppTopic(v: unknown): v is AiAppTopic {
  return typeof v === "string" && (AI_APP_TOPICS as readonly string[]).includes(v);
}

// Karten/Widgets, die Toni zu einer Antwort zeigt.
export type AiCards = {
  spots: AiSpotCard[];
  events: EventItem[];
  water?: WaterReading[];
  directions?: AiDirections;
  weather?: AiWeather;
  opening?: AiOpening;
  /** App-Karte (SalzGuide fürs iPhone), höchstens eine je Gespräch, nur im Web. */
  app?: AiAppTopic;
};

// Eine reine Textnachricht (Verlauf an die KI geschickt).
export type AiChatMessage = { role: "user" | "assistant"; content: string };

// Eine Nachricht, wie sie das UI rendert (Text + zugehörige Karten).
export type AiUiMessage = {
  role: "user" | "assistant";
  text: string;
  cards: AiCards;
};

// Gespeicherter Verlauf (lib/ai-history.ts). Hier und nicht dort, weil der Chat im Client die
// Typen braucht und ai-history.ts "server-only" ist: Ein Import von dort in eine
// Client-Komponente bricht jede Seite, obwohl tsc grün bleibt.
export type AiConversationMeta = { id: string; title: string; updatedAt: string };

export type AiHistory = {
  conversationId: string | null;
  messages: AiUiMessage[];
};

// Merk-Status + Callbacks, die der Chat an die Karten reicht (nur clientseitig,
// nie serialisiert) -> Karten zeigen den ECHTEN Speicher-Zustand, auch nach Reopen.
export type SavedApi = {
  spots: Set<string>;
  events: Set<string>;
  onSpot: (slug: string, saved: boolean) => void;
  onEvent: (id: string, saved: boolean) => void;
};
