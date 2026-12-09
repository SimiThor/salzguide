// Ablauf der Toni-Figur im Chat-Kopf (Web-Fassung des iOS-Plans `ToniFigurePlan.swift` in salzguide-ios).
// Die Clips beginnen und enden an festen Haltepunkten; welcher als nächster kommt, entscheidet dieser Plan. Bei der
// Arbeit wechselt Toni zwischen Karte und Block wie ein Mensch: womit er anfängt, ist Zufall, im Wechsel zur letzten
// Frage. Dauert es länger, legt er nach einigen Sekunden das eine weg und nimmt das andere, manchmal hält er dazwischen
// kurz inne. Anders als in der App gibt es hier keine Themen-Erkennung: Die Zeile sagt nur "Karte" oder "Block".

export type ToniPose = "rest" | "mapClosed" | "mapOpen" | "notepad";
export type ToniPhase = "map" | "notes";

/** Die Clips in `public/toni/toni-<name>.mp4` (168 × 168 px, H.264, ohne Ton). */
export type ToniClip =
  | "warten"
  | "karte-holen"
  | "karte-zurueck"
  | "karte-auf"
  | "karte-lesen"
  | "karte-weg"
  | "block-holen"
  | "schreiben"
  | "fertig"
  | "geheimtipp";

export const TONI_CLIPS: Record<ToniClip, { from: ToniPose; to: ToniPose; phase: ToniPhase | null }> = {
  warten: { from: "rest", to: "rest", phase: null },
  "karte-holen": { from: "rest", to: "mapClosed", phase: "map" },
  "karte-zurueck": { from: "mapClosed", to: "rest", phase: null },
  "karte-auf": { from: "mapClosed", to: "mapOpen", phase: "map" },
  "karte-lesen": { from: "mapOpen", to: "mapOpen", phase: "map" },
  "karte-weg": { from: "mapOpen", to: "rest", phase: null },
  "block-holen": { from: "rest", to: "notepad", phase: "notes" },
  schreiben: { from: "notepad", to: "notepad", phase: "notes" },
  fertig: { from: "notepad", to: "rest", phase: null },
  // Finger an den Lippen, Zwinkern: beim Antippen, bei der Arbeit als kurzes Innehalten.
  geheimtipp: { from: "rest", to: "rest", phase: null },
};

export const TONI_CLIP_NAMES = Object.keys(TONI_CLIPS) as ToniClip[];

/** Clips, die direkt auf sich selbst folgen können (Karte lesen, schreiben): brauchen zwei Video-Elemente. */
export const TONI_REPEATING: ToniClip[] = ["karte-lesen", "schreiben"];

/** So lange bleibt Toni bei Karte oder Block, bevor er wechselt (Sekunden ab dem Griff). */
const DWELL_MIN = 7;
const DWELL_MAX = 11;
/** Wie oft er zu Beginn kurz innehält und wie oft beim Wechsel. */
const PAUSE_AT_START = 0.2;
const PAUSE_BETWEEN = 0.4;

/** Der Arbeitsplan einer Frage. Zeiten in Sekunden seit dem Senden. */
export class ToniFigurePlan {
  /** Womit Toni gerade arbeitet (bzw. als nächstes, solange er noch in der Grundpose steht). */
  activity: ToniPhase = "map";
  /** Womit er bei der letzten Frage angefangen hat: bei mehreren Fragen hintereinander nicht immer dasselbe. */
  lastOpening: ToniPhase | null = null;
  private pause = false;
  private until = Number.POSITIVE_INFINITY;

  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Neue Frage: womit Toni anfängt. Rückgabe ist die Tätigkeit, die die Zeile sofort nennt. */
  start(): ToniPhase {
    let mapChance = 0.5;
    if (this.lastOpening === "map") mapChance -= 0.25;
    if (this.lastOpening === "notes") mapChance += 0.25;
    this.activity = this.random() < mapChance ? "map" : "notes";
    this.lastOpening = this.activity;
    this.pause = this.random() < PAUSE_AT_START;
    this.until = Number.POSITIVE_INFINITY;
    return this.activity;
  }

  /** Neuer Chat: die letzte Frage zählt nicht mehr. */
  forget() {
    this.lastOpening = null;
  }

  /** Der nächste Clip bei der Arbeit, wenn der laufende bei `end` am Haltepunkt `pose` endet. */
  next(pose: ToniPose, end: number): ToniClip {
    switch (pose) {
      case "rest":
        if (this.pause) {
          this.pause = false;
          return "geheimtipp";
        }
        this.until = end + DWELL_MIN + this.random() * (DWELL_MAX - DWELL_MIN);
        return this.activity === "map" ? "karte-holen" : "block-holen";
      case "mapClosed":
        return end >= this.until ? this.switchActivity("karte-zurueck") : "karte-auf";
      case "mapOpen":
        return end >= this.until ? this.switchActivity("karte-weg") : "karte-lesen";
      case "notepad":
        return end >= this.until ? this.switchActivity("fertig") : "schreiben";
    }
  }

  /** Ohne Arbeit: zurück zur Grundpose (null: Toni steht schon dort). */
  static home(pose: ToniPose): ToniClip | null {
    switch (pose) {
      case "rest":
        return null;
      case "mapClosed":
        return "karte-zurueck";
      case "mapOpen":
        return "karte-weg";
      case "notepad":
        return "fertig";
    }
  }

  private switchActivity(clip: ToniClip): ToniClip {
    this.activity = this.activity === "map" ? "notes" : "map";
    this.pause = this.random() < PAUSE_BETWEEN;
    return clip;
  }
}
