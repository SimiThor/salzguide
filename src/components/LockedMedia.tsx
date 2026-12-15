// Einheitliche Darstellung gesperrter Pro-Spots: Karussell-Karte, Spot-Sheet (mobil),
// Desktop-Panel und Paywall-Seite. EINE Komponente, damit "gesperrt" überall dieselbe
// visuelle Sprache spricht (vorher: an jeder Stelle eine eigene Behandlung).
//
// Zeigt die ~160px-Vorschau (siehe lib/blur-preview.ts) formatfüllend. Sie soll das
// Motiv WIRKEN lassen – die Fotos sind das Verkaufsargument. Geheim bleiben Name und
// Lage, nicht das Bild: Titel sind geschwärzt, Koordinaten auf ~1 km gerundet.
// Fehlt die Vorschau (kein Foto oder noch nicht erzeugt), fällt die Anzeige auf einen
// ruhigen Farbverlauf mit Emoji zurück.
//
// Erscheint mit demselben Schimmer und derselben Blende wie ein normales Foto
// (useImageReveal). Sonst blitzte im Regal die gesperrte Karte hart auf, während die
// Karten daneben weich einblenden – und genau das läse sich wie ein Fehler.
"use client";

import { useImageReveal } from "@/lib/use-image-reveal";

// Erlaubt zusätzlich normale Div-Attribute (z.B. data-carousel-media der Karussell-Karte).
type LockedMediaProps = React.HTMLAttributes<HTMLDivElement> & {
  previewUrl: string | null;
  emoji?: string | null;
  // Abzeichen, z.B. "🤫 Geheimtipp". NUR setzen, wo das Bild allein steht (Karussell).
  // Wo daneben schon eine Überschrift "Geheimtipp" steht (Sheet, Desktop-Panel), bleibt
  // es weg – sonst steht dasselbe Wort zweimal übereinander.
  label?: string;
  // Bild sofort laden statt lazy, mit hoher Netz-Priorität. Für Bilder, die beim
  // Aufbau/Öffnen garantiert im Bild stehen (Sheet/Panel/Paywall, erste Karussell-Reihe)
  // – dort wäre Lazy-Loading ein sinnloser Aufschub.
  // NETZ, NICHT OPTIK: Wann die Vorschau ERSCHEINT, entscheidet allein die Welle in
  // use-image-reveal.ts, genau wie bei jedem anderen Foto. Stand hier einmal als "kein
  // Tor", dann preschte die gesperrte Karte allein vor, während die Karten daneben noch
  // gemeinsam warteten.
  eager?: boolean;
  /** Großes 🤫 mittig auf dem unscharfen Bild: die gesperrte Karte im Raster (Anton 15.12.2026, Web und App gleich).
   *  Statt eines Abzeichens; beides zusammen nie. */
  mark?: boolean;
  // Seitenverhältnis/Höhe + Radius kommen vom Aufrufer (Karte 4/3, Sheet/Panel 16/10).
  className?: string;
};

export default function LockedMedia({
  previewUrl,
  emoji,
  label,
  eager = false,
  mark = false,
  className = "",
  ...rest
}: LockedMediaProps) {
  const { ref, skeletonClassName, imageClassName, onLoad, onError } =
    useImageReveal(previewUrl);

  return (
    // transform-gpu + isolate: erzwingt in Safari das Clipping der runden Ecken,
    // obwohl ein Kind einen blur()-Filter hat (sonst blitzen eckige Kanten durch).
    <div
      {...rest}
      className={`relative isolate transform-gpu overflow-hidden ${skeletonClassName} ${className}`}
    >
      {previewUrl ? (
        // Bewusst kein next/image: Die Datei ist bereits auf ~160px gerechnet und
        // unveränderlich gecacht – der Optimizer hätte nichts zu gewinnen und würde nur
        // eine zusätzliche Verarbeitung je Bild bedeuten.
        // loading="lazy": Auf der Startseite stehen später ~65 gesperrte Spots in den
        // Karussells. Nur was ins Bild scrollt, wird geladen.
        // scale-105 überdeckt die weichen Ränder, die der Blur am Bildrand erzeugt.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={ref}
          src={previewUrl}
          alt=""
          aria-hidden
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={eager ? "high" : "low"}
          onLoad={onLoad}
          onError={onError}
          // Stimmung ja, Ort nein: Farben und grobe Form wirken (See, Berg, Wald), ein Wahrzeichen,
          // ein Wasserfall oder eine Gasse dürfen nicht erkennbar sein. 3px reichten dafür nicht,
          // seit die Geheimtipps einer Region nebeneinander im Raster stehen (Prüfung 15.12.2026).
          // scale-110 überdeckt die weicheren Ränder des stärkeren Blur.
          className={`absolute inset-0 h-full w-full scale-110 object-cover blur-[10px] saturate-110 ${imageClassName}`}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-accent/15 to-muted/15" />
      )}

      {/* Nur so viel Scrim, wie das Abzeichen zum Lesen braucht – das Foto soll
          leuchten, nicht gedimmt wirken. Ohne Abzeichen genügt ein Hauch Tiefe. */}
      <div
        className={
          label
            ? "absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/10"
            : "absolute inset-0 bg-gradient-to-t from-black/10 to-transparent"
        }
      />

      {mark ? (
        // 36 px wie in der App. sg-own-layer: eigenes Bild über dem blur()-Foto, sonst zeichnet Safari es beim
        // Einblenden des Fotos nicht sauber neu (Erinnerung safari-blur-neuzeichnen).
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="sg-own-layer text-[36px] leading-none drop-shadow-sm" aria-hidden>
            🤫
          </span>
        </div>
      ) : (
        !previewUrl && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-5xl opacity-80" aria-hidden>
              {emoji ?? "📍"}
            </span>
          </div>
        )
      )}

      {label && (
        <span className="absolute left-2 top-2 rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-md">
          {label}
        </span>
      )}
    </div>
  );
}
