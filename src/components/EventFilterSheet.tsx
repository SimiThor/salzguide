"use client";

import { useTranslations } from "next-intl";
import type { EventCategory } from "@/lib/events-format";
import BottomSheet from "./BottomSheet";

// Kategorie und „Gratis" hinter einem Knopf (Anton 15.12.2026): Über der Liste steht nur das Wann, damit der Kopf ruhig
// bleibt. Dieselbe Aufteilung hat die App (Filter-Menü in EventsSheet). Wirkt sofort, ohne „Anwenden": Die Liste
// dahinter ändert sich, wie bei einem iOS-Menü.

function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

const ROW =
  "cursor-pointer sg-native-tap flex min-h-[48px] w-full items-center justify-between gap-3 px-4 text-left text-[16px] text-ink active:bg-black/[0.04]";

export default function EventFilterSheet({
  open,
  onClose,
  categories,
  category,
  onCategory,
  hasFree,
  freeOnly,
  onFreeOnly,
}: {
  open: boolean;
  onClose: () => void;
  categories: EventCategory[];
  category: EventCategory | null;
  onCategory: (c: EventCategory | null) => void;
  hasFree: boolean;
  freeOnly: boolean;
  onFreeOnly: (v: boolean) => void;
}) {
  const t = useTranslations("Events");
  const options: { key: EventCategory | null; label: string }[] = [
    { key: null, label: t("all") },
    ...categories.map((c) => ({ key: c, label: t(`cat.${c}`) })),
  ];
  return (
    <BottomSheet open={open} onClose={onClose} title={t("filter")} detents={[Math.min(0.85, 0.32 + options.length * 0.06)]}>
      <div className="space-y-5 pb-4">
        <ul className="divide-y divide-black/[0.06] overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.04]" role="radiogroup">
          {options.map((o) => {
            const on = o.key === category;
            return (
              <li key={o.key ?? "all"}>
                <button type="button" role="radio" aria-checked={on} onClick={() => onCategory(o.key)} className={ROW}>
                  <span className={on ? "font-semibold" : undefined}>{o.label}</span>
                  {on && <span className="text-accent"><Check /></span>}
                </button>
              </li>
            );
          })}
        </ul>
        {hasFree && (
          <div className="overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.04]">
            <button type="button" role="switch" aria-checked={freeOnly} onClick={() => onFreeOnly(!freeOnly)} className={ROW}>
              <span>{t("free")}</span>
              <span
                aria-hidden
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${freeOnly ? "bg-accent" : "bg-black/20"}`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${freeOnly ? "translate-x-6" : "translate-x-1"}`}
                />
              </span>
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
