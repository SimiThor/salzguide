"use client";

import { useState, useTransition } from "react";
import { useLoginGate } from "@/components/auth/LoginGate";
import { toggleSavedEvent } from "@/lib/saved-event-actions";

/**
 * Merken eines Events: optimistisch, abgemeldet über das Login-Gate, mit Abgleich gegen die Antwort des Servers.
 * Eine Stelle für die Karte und das Detail-Sheet, damit beide dasselbe tun. `saved` kommt von außen; ändert es sich
 * (das andere Element hat gemerkt), folgt die Anzeige ("State beim Rendern anpassen", kein Effekt).
 */
export function useEventSave(
  eventId: string,
  initialSaved: boolean,
  loggedIn: boolean,
  onSavedChange?: (saved: boolean) => void,
): { saved: boolean; toggle: () => void } {
  const gate = useLoginGate();
  const [saved, setSaved] = useState(initialSaved);
  const [prevInitial, setPrevInitial] = useState(initialSaved);
  const [, start] = useTransition();

  if (initialSaved !== prevInitial) {
    setPrevInitial(initialSaved);
    setSaved(initialSaved);
  }

  function toggle() {
    const next = !saved;
    if (loggedIn) {
      setSaved(next); // optimistisch
      onSavedChange?.(next);
    }
    start(async () => {
      const r = await gate.run({ loggedIn, reason: "saveEvent" }, () => toggleSavedEvent(eventId));
      if (!r || r.needLogin) {
        setSaved(!next); // optimistischen Flip zurücknehmen
        onSavedChange?.(!next);
        return;
      }
      if (typeof r.saved === "boolean" && r.saved !== next) {
        setSaved(r.saved);
        onSavedChange?.(r.saved);
      }
    });
  }

  return { saved, toggle };
}
