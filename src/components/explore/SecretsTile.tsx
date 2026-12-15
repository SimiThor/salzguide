"use client";

// Die Geheimtipps als EINE stille Kachel (Gäste): eine Zahl und drei unscharfe Vorschaubilder, kein Titel, kein
// Foto, kein Ort. Ein Tipp öffnet den einen Pro-Hinweis (ProGate, Messpunkt explore_secrets / explore_region /
// explore_idea). Die Pins (locked-N) zeigen die Karte ab md nur grob, wie überall.

import LockedMedia from "@/components/LockedMedia";
import { useProGate } from "@/components/ProGate";
import type { ProGateSurface } from "@/lib/pro-gate-track";

export default function SecretsTile({
  title,
  line,
  lockedLabel,
  previews,
  pins,
  from,
  gate: context,
}: {
  title: string;
  line: string;
  lockedLabel: string;
  previews: (string | null)[];
  pins: string[];
  from: ProGateSurface;
  /** Ort und Satz für den Pro-Hinweis auf Region- und Ideen-Seiten (wie FeedSpotCard). */
  gate?: { label: string; subtitle: string; von?: string };
}) {
  const gate = useProGate();
  const preview = previews.find((p) => p != null) ?? null;
  return (
    <div className="px-4 md:px-6" data-pins={pins.length ? pins.join(" ") : undefined}>
      {/* Ein großes verschwommenes Motiv statt drei Daumennägeln (Prüfung 15.12.2026): Das Bild verkauft, die Zahl
          sagt, wie viel dahinter liegt. aspect-ratio wächst mit, wenn der Text in einer langen Sprache nicht in die
          Fläche passt (min-height auto), darum steht der Text im Fluss und nie über dem Rand. Dafür overflow-clip,
          nicht overflow-hidden: hidden macht den Knopf zum Scroll-Container, dann wächst er nicht mit und der Text
          lief oben aus dem Bild (Ungarisch bei 320 px). */}
      <button
        type="button"
        onClick={() => gate.show({
          previewUrl: preview,
          label: context?.label ?? lockedLabel,
          subtitle: context?.subtitle,
          von: context?.von,
          from,
        })}
        className="sg-tap-card relative isolate flex aspect-[16/9] w-full transform-gpu cursor-pointer flex-col justify-end overflow-clip rounded-[22px] bg-ink text-left text-white md:aspect-[21/9]"
      >
        <LockedMedia previewUrl={preview} className="absolute! inset-0 h-full w-full" />
        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/5" />
        <span className="relative block p-4 pt-10 md:p-5 md:pt-12">
          <span className="block text-[22px] font-bold leading-tight tracking-tight [overflow-wrap:break-word]">
            🤫 {title}
          </span>
          <span className="mt-1 block max-w-[30rem] text-[14px] leading-snug text-white/85 [overflow-wrap:break-word]">
            {line}
          </span>
        </span>
      </button>
    </div>
  );
}
