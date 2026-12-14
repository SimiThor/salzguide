"use client";

// Eine Reihe im Entdecken-Feed (.sg-feed-row, globals.css): am Handy zum Wischen, ab md ein Raster.
//
// MIT DER MAUS ZIEHEN, wie bei jeder anderen Wisch-Leiste (ScrollStrip, lib/use-drag-scroll.ts): Wer am Computer
// ein schmales Fenster hat, sieht dieselbe Reihe wie am Handy und hat keinen Finger. Gedrückt halten und seitlich
// ziehen schiebt die Reihe 1:1 mit, beim Loslassen gleitet sie mit dem Schwung weiter und rastet auf der nächsten
// Karte ein (wie das Wischen am iPhone). Während des Ziehens ist das Einrasten (scroll-snap) aus, sonst risse es
// die Reihe bei jeder Bewegung zurück. Ein Ziehen ist kein Klick: Die Karte unter der Maus öffnet sich nicht.
// Finger und Trackpad laufen unverändert über das normale Scrollen des Browsers.

import { useRef, type ReactNode } from "react";

const DRAG_THRESHOLD = 4;
const MOMENTUM_MS = 180;

export default function FeedRow({ cols, children }: { cols?: 3; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; lastX: number; lastT: number; v: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (e.pointerType !== "mouse" || e.button !== 0 || !el || el.scrollWidth <= el.clientWidth + 1) return;
    drag.current = { x: e.clientX, left: el.scrollLeft, lastX: e.clientX, lastT: e.timeStamp, v: 0, moved: false };
    suppressClick.current = false;

    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = ev.clientX - d.x;
      if (!d.moved && Math.abs(dx) > DRAG_THRESHOLD) {
        d.moved = true;
        el.style.scrollSnapType = "none";
        el.style.cursor = "grabbing";
      }
      if (!d.moved) return;
      const dt = Math.max(1, ev.timeStamp - d.lastT);
      d.v = 0.8 * ((ev.clientX - d.lastX) / dt) + 0.2 * d.v;
      d.lastX = ev.clientX;
      d.lastT = ev.timeStamp;
      el.scrollLeft = d.left - dx;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const d = drag.current;
      drag.current = null;
      el.style.cursor = "";
      if (!d?.moved) return;
      // Nur den Klick schlucken, der direkt auf dieses Loslassen folgt. Ging die Maus ausserhalb der Reihe hoch,
      // kommt keiner, und das Merkzeichen darf keinen späteren echten Klick (Enter, Tipp) verschlucken.
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      // Schwung weiterdenken, dann auf die nächstgelegene Karte einrasten.
      const pad = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0;
      const aim = el.scrollLeft - d.v * MOMENTUM_MS;
      const box = el.getBoundingClientRect();
      let target = 0;
      let best = Infinity;
      for (const child of Array.from(el.children) as HTMLElement[]) {
        const r = child.getBoundingClientRect();
        if (r.width === 0) continue;
        const left = r.left - box.left + el.scrollLeft - pad;
        if (Math.abs(left - aim) < best) {
          best = Math.abs(left - aim);
          target = left;
        }
      }
      target = Math.max(0, Math.min(target, el.scrollWidth - el.clientWidth));
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ left: target, behavior: reduce ? "auto" : "smooth" });
      // Einrasten erst wieder an, wenn die Reihe steht (scrollend, mit Sicherheitsnetz für ältere Browser).
      let done = false;
      const restore = () => {
        if (done) return;
        done = true;
        el.style.scrollSnapType = "";
        el.removeEventListener("scrollend", restore);
      };
      el.addEventListener("scrollend", restore);
      window.setTimeout(restore, 700);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div
      ref={ref}
      className="sg-feed-row"
      data-cols={cols}
      onPointerDown={onPointerDown}
      onClickCapture={(e) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragStart={(e) => {
        // Nur in der Wisch-Reihe: Am Raster (ab md) darf man eine Karte weiter in einen Tab ziehen.
        const el = ref.current;
        if (el && el.scrollWidth > el.clientWidth + 1) e.preventDefault();
      }}
    >
      {children}
    </div>
  );
}
