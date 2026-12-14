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
}: {
  title: string;
  line: string;
  lockedLabel: string;
  previews: (string | null)[];
  pins: string[];
  from: ProGateSurface;
}) {
  const gate = useProGate();
  const shown = previews.slice(0, 3);
  return (
    <div className="px-4 md:px-6" data-pins={pins.length ? pins.join(" ") : undefined}>
      <button
        type="button"
        onClick={() => gate.show({ previewUrl: shown[0] ?? null, label: lockedLabel, from })}
        className="sg-tap-card flex w-full cursor-pointer items-center gap-4 rounded-[22px] bg-ink p-3 pr-4 text-left text-white"
      >
        {shown.length > 0 && (
          <span className="flex shrink-0 -space-x-6" aria-hidden>
            {shown.map((p, i) => (
              <LockedMedia
                key={i}
                previewUrl={p}
                className="h-[72px] w-[56px] rounded-[12px] ring-2 ring-ink"
              />
            ))}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold leading-tight">🤫 {title}</span>
          <span className="mt-1 block text-[13px] leading-snug text-white/70">{line}</span>
        </span>
        <span aria-hidden className="text-[22px] leading-none text-white/50">
          ›
        </span>
      </button>
    </div>
  );
}
