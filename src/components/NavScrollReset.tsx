"use client";

import { useLayoutEffect, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Wer auf einen Link tippt, beginnt auf der neuen Seite OBEN. Eine Stelle für alle Seiten.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Anton 14.12.2026: „wenn man Cards anklickt, ist man auf einmal schon ganz runter gescrollt".
// Nexts eigenes Hochscrollen ist eine Heuristik (layout-router.js, siehe Gedächtnis
// „nach-seitenwechsel-schon-gescrollt"): Es nimmt das erste Element des neuen Segments,
// überspringt fixe/klebende und hört auf, sobald eines im Fenster liegt. Mit dem Lade-Gerüst
// dazwischen landete man von einer Regions- oder Ideen-Seite auf dem Spot erst 50 bis 570 px
// tief, am Desktop blieb es auf einer Ideen-Seite sogar bei 117 px stehen.
//
// WIE: Ein Klick auf einen Link zu einer ANDEREN Seite merkt sich das Ziel (Erfassung im
// Capture-Schritt am Dokument, also vor Nexts Link-Handler). Sobald die Adresse genau dieses
// Ziel ist, geht es vor dem nächsten Bild nach oben (Layout-Effekt, kein sichtbarer Sprung).
//
// WAS NICHT: Zurück und Vor (popstate) setzen nichts, dort stellt der Browser die alte
// Position wieder her. Links mit #Anker, in neuem Tab, mit Sondertasten oder auf dieselbe Seite
// (nur andere ?-Parameter, z. B. Filter) bleiben unberührt. Ein Klick, aus dem keine
// Navigation wird (z. B. nach dem Ziehen einer Reihe, FeedRow), verfällt: Es zählt nur das
// gemerkte Ziel, und das höchstens 10 Sekunden.

const MAX_AGE_MS = 10_000;

export default function NavScrollReset() {
  const pathname = usePathname();
  const pending = useRef<{ path: string; at: number } | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      if (a.origin !== window.location.origin || a.hash) return;
      if (a.pathname === window.location.pathname) return;
      pending.current = { path: a.pathname, at: Date.now() };
    };
    const forget = () => {
      pending.current = null;
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", forget);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", forget);
    };
  }, []);

  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    if (Date.now() - p.at > MAX_AGE_MS) {
      pending.current = null;
      return;
    }
    if (window.location.pathname !== p.path) return;
    pending.current = null;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}
