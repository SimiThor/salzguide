"use client";

// „Alle" für eine Reihe ohne eigene Seite (z. B. Deine Geheimtipps): öffnet die Liste im Shell statt einer neuen
// Adresse. Nur am Handy, dort zeigt eine Reihe höchstens 8 Karten.

import { useExploreShell } from "./ExploreShell";

export default function ShowAllButton({ title, slugs, label }: { title: string; slugs: string[]; label: string }) {
  const { select } = useExploreShell();
  return (
    <button
      type="button"
      onClick={() => {
        select({ kind: "list", title, slugs });
        window.scrollTo({ top: 0 });
      }}
      className="sg-hit shrink-0 cursor-pointer text-[15px] font-medium text-accent md:hidden"
    >
      {label}
    </button>
  );
}
