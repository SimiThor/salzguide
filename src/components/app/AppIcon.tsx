"use client";

import { useEffect, useRef } from "react";

// Das App-Icon in jeder Grösse, aussen gleich gebaut wie in den Launch-Videos. Aussehen und
// Bewegung stehen in globals.css (APP-WERBUNG), hier nur der Aufbau aus vier Ebenen.
//
// Der Lichtschimmer läuft nur ab 96 px (Startseite, /iphone). Kleine Icons in Zeilen, Leiste und
// Hinweisen stehen still wie im App Store: Zwei Bewegungen in einer Karte waren zu viel (Anton
// 10.12.2026).
// `glow`: roter Schein dahinter (nur gross, auf Foto oder dunklem Grund).
// `tilt`: kippt aus der Tiefe nach vorn, sobald es ins Bild kommt. Ist es beim Laden schon
// zu sehen, bleibt es stehen: erst zeigen und dann noch einmal hereinkippen wirkt wie ein Fehler.
export default function AppIcon({
  size,
  glow = false,
  tilt = false,
  className = "",
}: {
  size: number;
  glow?: boolean;
  tilt?: boolean;
  className?: string;
}) {
  const icon = (
    <span className="sg-appicon" style={{ "--s": `${size}px` } as React.CSSProperties} aria-hidden>
      <i className="sg-appicon-art" />
      <i className="sg-appicon-lite" />
      <i className="sg-appicon-edge" />
      {size >= 96 && <i className="sg-appicon-sheen" />}
    </span>
  );
  // shrink-0: In einer Flex-Zeile (Launch-Leiste) drückte der Text den Rahmen sonst auf 0 px.
  if (!glow && !tilt) return <span className={`shrink-0 ${className}`}>{icon}</span>;
  return (
    <Glow tilt={tilt} glow={glow} className={className}>
      {icon}
    </Glow>
  );
}

function Glow({
  tilt,
  glow,
  className,
  children,
}: {
  tilt: boolean;
  glow: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!tilt || !el || typeof IntersectionObserver === "undefined") return;
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) return; // schon zu sehen: stehen lassen
    el.setAttribute("data-tilt", "");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.setAttribute("data-in", "");
          io.disconnect();
        }
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [tilt]);
  return (
    <span ref={ref} className={`shrink-0 ${glow ? "sg-appicon-glow" : "relative grid place-items-center"} ${className}`}>
      {children}
    </span>
  );
}
