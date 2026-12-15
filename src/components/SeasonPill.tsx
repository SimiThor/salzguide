"use client";

import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import type { Season } from "@/lib/season";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Sommer/Winter, als schwebende Pille auf der Karte.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Vorher war das ein iOS-Segmented-Control und stand in der Zeile, in der jetzt die
// Kategorie-Pillen stehen. Die Zeile ist das, was im eingefahrenen Sheet sichtbar bleibt,
// also der wertvollste Platz der Seite — und die Saison ist nicht das, wonach jemand als
// Erstes greift. Sie wird ein- oder zweimal im Jahr gebraucht, und die App stellt sie von
// selbst richtig ein (lib/season.ts).
//
// SIE ZEIGT DEN IST-ZUSTAND, NICHT DAS ZIEL. Ein nacktes ❄️ auf einem Knopf lässt genau
// offen, was man wissen will: heisst es „du bist im Winter" oder „hier gehts zum Winter"?
// Das Wort daneben räumt die Frage weg, und die Pille liest sich damit wie ein Etikett,
// das man umlegen kann. Wohin es geht, steht im aria-label — dort ist Platz für den
// ganzen Satz.
//
// Sie sitzt links oben in der Karte und nicht rechts: Rechts steht schon die Knopfsäule
// (Zoom, Zentrieren, Standort). Ein vierter Knopf dort sähe aus wie ein Karten-Werkzeug,
// ist aber ein Inhalts-Schalter.

const FACE: Record<Season, string> = { summer: "☀️", winter: "❄️" };

export default function SeasonPill({
  season,
  onToggle,
  labels,
  className = "",
}: {
  season: Season;
  onToggle: () => void;
  /** `switchTo` ist der fertige Satz für die ANDERE Saison ("Auf Winter umschalten").
   *  Fertig und nicht mit Platzhalter zusammengesetzt: "Passer à l’été" und "Passer à
   *  l’hiver" unterscheiden sich in mehreren Sprachen nicht nur im eingesetzten Wort. */
  labels: { summer: string; winter: string; switchTo: string };
  className?: string;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <button
      type="button"
      onClick={onToggle}
      // Der sichtbare Text sagt, wo man IST. Der Screenreader-Name sagt, was der Tipp
      // tut — sonst hiesse der Knopf schlicht „Sommer" und niemand wüsste, wozu er da ist.
      aria-label={labels.switchTo}
      // Glas-Optik der Karten-Overlays (siehe SpotMap.tsx, Vollbild-Hinweis): heller
      // Blur-Grund, Haarrand, weicher Schatten. Auf einer Karte muss ein Bedienelement
      // vom Untergrund abheben, ohne ihn zuzudecken.
      // Gleiche Höhe und Schrift wie das Suchfeld daneben und „Liste" auf der Karte (44 px, 15 px halbfett):
      // Nebeneinander stehende Knöpfe einer Zeile sind gleich gross (Anton 14.12.2026).
      className={`sg-native-tap sg-glass flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full pl-3.5 pr-4 text-[15px] font-semibold text-ink transition active:scale-95 max-[359px]:w-11 max-[359px]:justify-center max-[359px]:px-0 ${className}`}
    >
      {/* Das Symbol wechselt als kleine Blende statt hart umzuspringen: Der Wechsel baut
          die ganze Karte um (andere Pins, anderer Ausschnitt), und ein Knopf, der dabei
          erkennbar mitgeht, sagt „das kam von hier". mode="wait" verhindert, dass Sonne
          und Schneeflocke kurz übereinanderliegen. */}
      <span className="relative flex h-5 w-5 items-center justify-center">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={season}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.6, rotate: -30 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.6, rotate: 30 }}
            transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
            // inset-0 + flex: Das Emoji ist breiter als sein 20-px-Kasten (Apple-Emoji 23 px). Ohne Zentrierung im ganzen
            // Kasten lag die Schneeflocke im runden Knopf am iPhone sichtbar rechts unten (15.12.2026, WebKit gemessen).
            // sg-own-layer: Safari zeichnet in einer Fläche mit backdrop-filter eine reine Deckkraft-/Dreh-Animation
            // sonst nicht neu, und das Symbol bliebe halb gedreht stehen (Erinnerung safari-blur-neuzeichnen).
            className="sg-own-layer absolute inset-0 flex items-center justify-center text-[17px] leading-none"
          >
            {FACE[season]}
          </motion.span>
        </AnimatePresence>
      </span>
      {/* aria-hidden, weil der Knopf seinen Namen schon aus dem aria-label bezieht:
          sonst läse ein Screenreader „Auf Winter umschalten, Sommer". */}
      {/* Unter 360 px nur das Symbol: Sonst bleibt dem Suchfeld daneben zu wenig Platz für seinen Text. */}
      <span aria-hidden className="max-[359px]:hidden">{labels[season]}</span>
    </button>
  );
}
