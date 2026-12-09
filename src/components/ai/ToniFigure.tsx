"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  TONI_CLIPS,
  TONI_CLIP_NAMES,
  TONI_REPEATING,
  ToniFigurePlan,
  type ToniClip,
  type ToniPhase,
  type ToniPose,
} from "@/lib/toni-figure-plan";

// Toni als bewegte Figur im Kopf des Toni-Chats (Web-Fassung der iOS-Figur, doku/TONI_FIGUR.md in salzguide-ios).
//
// Warum so gebaut: In der App flackerte die Figur am Gerät beim Clip-Wechsel, weil der Player das erste Bild eines
// neuen Clips zu spät lieferte. Hier liegt darum jeder Clip als eigenes <video> übereinander, ist vorab geladen und
// steht pausiert auf seinem ersten Bild. Am Clip-Ende wird nur der nächste sichtbar geschaltet und gestartet: Sein erstes
// Bild ist schon da und gleicht dem letzten des alten Clips (alle Clips beginnen und enden an festen Haltepunkten). Ist
// der nächste noch nicht bereit, bleibt der alte auf seinem letzten Bild stehen; es wird nie etwas Leeres gezeigt.
//
// Geladen wird erst, wenn der Chat zum ersten Mal aufgeht (AiAssistant kommt per dynamic import), zusammen rund 360 KB.
// Ohne Bewegung (prefers-reduced-motion) oder wenn der Browser stumme Videos nicht abspielt (Stromsparmodus am
// iPhone), bleibt das Standbild.

const IDLE_MIN = 4; // In Ruhe: so lange steht Toni still, bevor er sich wieder umschaut (dazu 4 s Umschauen).
const IDLE_MAX = 8;
const HOME_RATE = 1.6; // Antwort da, Toni noch unterwegs: der Rückweg zur Grundpose läuft schneller (ab dem nächsten Clip).

type Slot = { clip: ToniClip; el: HTMLVideoElement; ready: boolean };

const SLOT_KEYS: { key: string; clip: ToniClip }[] = TONI_CLIP_NAMES.flatMap((clip) =>
  (TONI_REPEATING.includes(clip) ? [0, 1] : [0]).map((n) => ({ key: `${clip}#${n}`, clip })),
);

class ToniFigureEngine {
  private plan = new ToniFigurePlan();
  private current: Slot | null = null; // spielt gerade
  private shown: Slot | null = null; // ist sichtbar (auch stehend am Ende eines Clips)
  private next: ToniClip | null = null;
  private waitingFor: ToniClip | null = null; // soll starten, sobald ein Video dafür bereit ist
  private pose: ToniPose = "rest";
  private working = false;
  private workingSince = 0;
  private active = false;
  private disabled = false;
  private phase: ToniPhase | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private abort = new AbortController();

  private readonly slots: Slot[];
  private readonly onPhase: (phase: ToniPhase | null) => void;

  constructor(slots: Slot[], onPhase: (phase: ToniPhase | null) => void) {
    this.slots = slots;
    this.onPhase = onPhase;
    for (const slot of slots) this.prepare(slot);
  }

  destroy() {
    this.abort.abort();
    this.clearIdle();
    for (const { el } of this.slots) el.pause();
  }

  // ── Eingaben ────────────────────────────────────────────────────────────────

  /** Chat offen oder zu: Zu spielt nichts (kein Akku für eine Figur, die keiner sieht). */
  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    if (!on) {
      this.clearIdle();
      this.current?.el.pause();
      return;
    }
    if (this.current) void this.current.el.play().catch(() => this.disable());
    else this.resume();
  }

  setWorking(on: boolean) {
    if (on === this.working) return;
    this.working = on;
    if (on) {
      this.workingSince = performance.now();
      this.setPhase(this.plan.start());
    } else {
      this.setPhase(null);
    }
    this.replan();
  }

  /** Antippen: der Geheimtipp (Finger an den Lippen), nur wenn Toni gerade nichts zu tun hat. */
  tap() {
    if (this.working || !this.active || this.disabled) return;
    if (!this.current && this.pose === "rest") this.start("geheimtipp");
    else if (this.current?.clip === "warten") this.next = "geheimtipp";
  }

  /** Neuer Chat: die letzte Frage zählt nicht mehr. */
  forget() {
    this.plan.forget();
  }

  // ── Videos vorbereiten ──────────────────────────────────────────────────────

  /** Lädt ein Video und stellt es pausiert auf sein erstes Bild. Einmal kurz abspielen zwingt auch Safari am iPhone,
   *  das Bild wirklich zu entschlüsseln (sonst bleibt ein nie gespieltes Video dort leer). */
  private prepare(slot: Slot) {
    const { el } = slot;
    const signal = this.abort.signal;
    el.muted = true;
    el.defaultMuted = true;
    el.addEventListener("ended", () => this.ended(slot), { signal });
    el.addEventListener(
      "seeked",
      () => {
        if (el.paused && el.currentTime === 0 && slot !== this.current && slot !== this.shown) this.markReady(slot);
      },
      { signal },
    );
    const prime = () => {
      el.play()
        .then(() => {
          el.pause();
          if (el.currentTime === 0) this.markReady(slot);
          else el.currentTime = 0; // -> seeked -> bereit
        })
        .catch((e: unknown) => {
          // NotAllowedError: Der Browser spielt keine Videos ab (Stromsparmodus). AbortError: kam dazwischen, harmlos.
          if (e instanceof DOMException && e.name === "NotAllowedError") this.disable();
        });
    };
    if (el.readyState >= 2) prime();
    else el.addEventListener("loadeddata", prime, { once: true, signal });
  }

  private markReady(slot: Slot) {
    slot.ready = true;
    if (this.waitingFor === slot.clip) {
      this.waitingFor = null;
      this.start(slot.clip);
    }
  }

  /** Videos gehen nicht: alles ausblenden, darunter liegt das Standbild. */
  private disable() {
    if (this.disabled) return;
    this.disabled = true;
    this.clearIdle();
    for (const { el } of this.slots) {
      el.pause();
      el.style.visibility = "hidden";
    }
  }

  // ── Abspielen ───────────────────────────────────────────────────────────────

  private start(clip: ToniClip) {
    if (this.disabled || !this.active) return;
    this.clearIdle();
    const ready = this.slots.find((s) => s.clip === clip && s.ready && s !== this.shown);
    if (ready) {
      this.show(ready);
      return;
    }
    // Derselbe Clip steht sichtbar an seinem Ende (nur aus der Ruhe: Umschauen oder Geheimtipp, Anfang = Ende):
    // zurück auf Bild 0 und weiter. Bis das Bild da ist, bleibt das letzte stehen, das gleich aussieht.
    if (this.shown && this.shown.clip === clip && !this.current) {
      const slot = this.shown;
      slot.el.currentTime = 0;
      this.begin(slot);
      return;
    }
    this.waitingFor = clip; // noch nicht geladen: starten, sobald es so weit ist
  }

  private show(slot: Slot) {
    const prev = this.shown;
    slot.el.style.zIndex = "2";
    slot.el.style.opacity = "1";
    this.shown = slot;
    this.begin(slot);
    if (prev && prev !== slot) {
      prev.el.style.zIndex = "1";
      // Erst ausblenden, wenn der neue sicher gemalt ist; dann zurück auf Bild 0 für das nächste Mal.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (prev === this.shown || prev === this.current) return;
          prev.el.style.opacity = "0";
          prev.el.pause();
          prev.el.currentTime = 0;
        }),
      );
    }
  }

  private begin(slot: Slot) {
    slot.ready = false;
    this.current = slot;
    this.pose = TONI_CLIPS[slot.clip].from;
    const phase = TONI_CLIPS[slot.clip].phase;
    if (this.working && phase) this.setPhase(phase);
    this.next = this.decide(TONI_CLIPS[slot.clip].to, this.elapsed + this.duration(slot));
    this.applyRate();
    void slot.el.play().catch((e: unknown) => {
      if (e instanceof DOMException && e.name === "NotAllowedError") this.disable();
    });
  }

  private ended(slot: Slot) {
    if (slot !== this.current) return;
    this.current = null;
    this.pose = TONI_CLIPS[slot.clip].to;
    const next = this.next;
    this.next = null;
    if (next) this.start(next);
    else this.resume();
  }

  // ── Planung ─────────────────────────────────────────────────────────────────

  private get elapsed() {
    return (performance.now() - this.workingSince) / 1000;
  }

  private duration(slot: Slot) {
    const d = Number.isFinite(slot.el.duration) ? slot.el.duration : 3;
    return d / (this.calm(slot.clip) ? 1 : HOME_RATE);
  }

  private remaining(slot: Slot) {
    const d = Number.isFinite(slot.el.duration) ? slot.el.duration : 3;
    return Math.max(0, d - slot.el.currentTime) / slot.el.playbackRate;
  }

  /** Der nächste Clip nach einem Haltepunkt (null: stehen bleiben). */
  private decide(pose: ToniPose, end: number): ToniClip | null {
    return this.working ? this.plan.next(pose, end) : ToniFigurePlan.home(pose);
  }

  /** Arbeit kam dazu oder ist vorbei: ab dem nächsten Haltepunkt neu planen. */
  private replan() {
    if (this.disabled) return;
    if (this.current) {
      // Das Tempo bleibt bis zum Clip-Ende: Safari springt beim Umstellen mitten im Clip um ein paar Bilder.
      this.next = this.decide(TONI_CLIPS[this.current.clip].to, this.elapsed + this.remaining(this.current));
    } else {
      this.resume();
    }
  }

  /** Kein Clip läuft: weiterarbeiten, heimgehen oder in Ruhe warten. */
  private resume() {
    if (!this.active || this.disabled) return;
    const next = this.decide(this.pose, this.elapsed);
    if (next) this.start(next);
    else this.scheduleIdle();
  }

  private calm(clip: ToniClip) {
    return this.working || clip === "warten" || clip === "geheimtipp";
  }

  /** Nur am Clip-Anfang (pausiert) setzen, siehe replan. */
  private applyRate() {
    if (!this.current) return;
    const rate = this.calm(this.current.clip) ? 1 : HOME_RATE;
    if (this.current.el.playbackRate !== rate) this.current.el.playbackRate = rate;
  }

  private setPhase(phase: ToniPhase | null) {
    if (phase === this.phase) return;
    this.phase = phase;
    this.onPhase(phase);
  }

  /** In Ruhe schaut Toni alle paar Sekunden um sich, dazwischen steht er still. */
  private scheduleIdle() {
    this.clearIdle();
    if (!this.active || this.working || this.disabled || this.current) return;
    const wait = (IDLE_MIN + Math.random() * (IDLE_MAX - IDLE_MIN)) * 1000;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.active && !this.working && !this.current && this.pose === "rest") this.start("warten");
    }, wait);
  }

  private clearIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export default function ToniFigure({
  size,
  active,
  working,
  resetKey,
  onPhase,
}: {
  size: number;
  /** Chat sichtbar: nur dann spielt die Figur. */
  active: boolean;
  /** Toni antwortet gerade. */
  working: boolean;
  /** Ändert sich bei einem neuen Chat: Toni fängt dann wieder frei mit Karte oder Block an. */
  resetKey?: unknown;
  onPhase: (phase: ToniPhase | null) => void;
}) {
  const reduceMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const engine = useRef<ToniFigureEngine | null>(null);
  const onPhaseRef = useRef(onPhase);
  useEffect(() => {
    onPhaseRef.current = onPhase;
  }, [onPhase]);

  useEffect(() => {
    if (reduceMotion) return;
    const slots: Slot[] = SLOT_KEYS.flatMap(({ key, clip }) => {
      const el = videos.current.get(key);
      return el ? [{ clip, el, ready: false }] : [];
    });
    const e = new ToniFigureEngine(slots, (p) => onPhaseRef.current(p));
    engine.current = e;
    return () => {
      e.destroy();
      engine.current = null;
      onPhaseRef.current(null);
    };
  }, [reduceMotion]);

  useEffect(() => {
    engine.current?.setActive(active);
  }, [active, reduceMotion]);

  useEffect(() => {
    engine.current?.setWorking(working);
    // Ohne Bewegung nennt die Zeile trotzdem, was Toni tut (ohne Wechsel).
    if (reduceMotion) onPhaseRef.current(working ? "map" : null);
  }, [working, reduceMotion]);

  useEffect(() => {
    engine.current?.forget();
  }, [resetKey]);

  return (
    <div
      onClick={() => engine.current?.tap()}
      className="relative shrink-0 overflow-hidden rounded-full bg-[#f9f3e7] bg-cover ring-1 ring-black/10"
      style={{ width: size, height: size, backgroundImage: "url(/toni/toni-pose.webp)" }}
      aria-hidden
    >
      {!reduceMotion &&
        SLOT_KEYS.map(({ key, clip }) => (
          <video
            key={key}
            ref={(el) => {
              if (el) videos.current.set(key, el);
              else videos.current.delete(key);
            }}
            src={`/toni/toni-${clip}.mp4`}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            style={{ opacity: 0 }}
          />
        ))}
    </div>
  );
}
