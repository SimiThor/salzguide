"use client";

import { useState, useTransition } from "react";
import { setAppPromo } from "@/lib/app-promo-actions";
import type { AppPromoConfig } from "@/lib/app-promo-config";

// Die drei Schalter der App-Werbung. Gespeichert wird sofort bei jeder Änderung, je Schalter einzeln.
// Leiste und Apple-Banner schliessen sich in Safari gegenseitig aus (das regelt das Startskript),
// hier dürfen beide an sein: In Instagram & Co. zeigt Apple kein Banner, dort bleibt die Leiste.

const CARD = "rounded-[18px] bg-white p-4 shadow-sm";

function inFourWeeks(): string {
  const d = new Date(Date.now() + 28 * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(d);
}

export default function AppPromoSettings({ initial }: { initial: AppPromoConfig }) {
  const [until, setUntil] = useState<string | null>(initial.launchUntil);
  const [banner, setBanner] = useState(initial.smartBanner);
  const [moments, setMoments] = useState(initial.moments);
  // Das Datumsfeld schreibt erst in den Entwurf, gespeichert wird per Knopf: Jeder Tastendruck
  // ins Feld wäre sonst ein Speichern samt Neuaufbau aller Seiten, mit halbem Datum.
  const [draft, setDraft] = useState(initial.launchUntil ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(new Date());
  const barOn = until !== null && until >= today;

  // Jeder Schalter speichert nur sich selbst (lib/app-promo-actions.ts).
  function save(next: Parameters<typeof setAppPromo>[0]) {
    setErr(null);
    start(async () => {
      const r = await setAppPromo(next);
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      if ("launchUntil" in next) {
        setUntil(next.launchUntil);
        setDraft(next.launchUntil ?? "");
      }
      if ("smartBanner" in next) setBanner(next.smartBanner);
      if ("moments" in next) setMoments(next.moments);
    });
  }

  return (
    <div className="space-y-3">
      <div className={CARD}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[15px] font-semibold text-ink">Launch-Leiste</p>
          <Toggle
            on={barOn}
            disabled={pending}
            onClick={() => save({ launchUntil: barOn ? null : inFourWeeks() })}
          />
        </div>
        {barOn && (
          <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-muted">
            <label className="flex items-center gap-2">
              bis einschliesslich
              <input
                type="date"
                value={draft}
                min={today}
                onChange={(e) => setDraft(e.target.value)}
                className="rounded-lg bg-black/5 px-2 py-1 text-ink"
              />
            </label>
            {draft !== until && (
              <button
                type="button"
                disabled={pending || !draft || draft < today}
                onClick={() => save({ launchUntil: draft })}
                className="shrink-0 cursor-pointer rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50"
              >
                Speichern
              </button>
            )}
          </div>
        )}
      </div>

      <div className={`${CARD} flex items-center justify-between gap-3`}>
        <p className="text-[15px] font-semibold text-ink">Apple-Banner in Safari</p>
        <Toggle on={banner} disabled={pending} onClick={() => save({ smartBanner: !banner })} />
      </div>

      <div className={`${CARD} flex items-center justify-between gap-3`}>
        <p className="text-[15px] font-semibold text-ink">Hinweise bei Wanderungen und Co.</p>
        <Toggle on={moments} disabled={pending} onClick={() => save({ moments: !moments })} />
      </div>

      {err && <p className="px-1 text-[13px] text-accent">{err}</p>}
    </div>
  );
}

function Toggle({ on, disabled, onClick }: { on: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      className={`shrink-0 cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
        on ? "bg-accent text-white" : "bg-black/5 text-ink"
      }`}
    >
      {on ? "An" : "Aus"}
    </button>
  );
}
