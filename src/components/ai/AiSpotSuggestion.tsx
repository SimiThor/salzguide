"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import SpotCard from "@/components/SpotCard";
import LockedSpotCard from "@/components/LockedSpotCard";
import { toggleSaved } from "@/lib/saved-actions";
import { Bookmark, BookmarkFilled } from "@/components/icons";
import type { AiSpotCard } from "@/lib/ai-types";
import { useLoginGate } from "@/components/auth/LoginGate";
import { useSaveNudge } from "@/components/SaveNudge";

// Ein von Toni vorgeschlagener Spot: Karte (verlinkt zur Detailseite) + Speichern-
// Button oben rechts (iOS-Stil, wie bei Events). Der Button fängt den Klick ab,
// damit man nicht zur Detailseite navigiert. Der Merk-Status kommt vom Chat
// (echter Zustand) und wird bei Änderung nach oben gemeldet -> überlebt Wieder-Öffnen.
export default function AiSpotSuggestion({
  spot,
  loggedIn,
  onNavigate,
  saved: initialSaved = false,
  onSavedChange,
}: {
  spot: AiSpotCard;
  loggedIn: boolean;
  onNavigate?: () => void;
  saved?: boolean;
  onSavedChange?: (saved: boolean) => void;
}) {
  const t = useTranslations("Explore");
  const tPro = useTranslations("Pro");
  const locale = useLocale();
  const gate = useLoginGate();
  const nudge = useSaveNudge();
  const [saved, setSaved] = useState(initialSaved);
  const [prevInitial, setPrevInitial] = useState(initialSaved);
  const [busy, start] = useTransition();

  // Merk-Status übernehmen, wenn sich der Prop ändert (React-Muster „State beim
  // Rendern anpassen" statt Effekt) -> greift nur bei echter Wertänderung.
  if (initialSaved !== prevInitial) {
    setPrevInitial(initialSaved);
    setSaved(initialSaved);
  }

  function onSave(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const next = !saved;
    if (loggedIn) {
      setSaved(next); // optimistisch
      onSavedChange?.(next);
    }
    start(async () => {
      // Kein onNavigate() mehr: Der Chat bleibt offen, das Gate legt sich darüber.
      // Vorher schloss sich Toni und der Nutzer verlor den Gesprächsfaden.
      // next: nach dem Login auf die Spot-Seite – der Chat-Verlauf lebt im Client.
      const r = await gate.run(
        { loggedIn, reason: "saveSpot", next: `/${locale}/spot/${spot.slug}` },
        () => toggleSaved(spot.slug, nudge.localeFor(locale)),
      );
      nudge.note(spot.slug, r);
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

  // Gesperrter Geheimtipp (nur ohne Pro): dieselbe unscharfe Karte wie in den Regalen, ein Tipp
  // öffnet den Pro-Hinweis. Kein Link (es gibt keine Spot-Seite dafür), kein Merken. Der Chat
  // bleibt offen, der Hinweis legt sich darüber.
  if (spot.locked) {
    return (
      <LockedSpotCard
        previewUrl={spot.previewUrl}
        emoji={spot.emoji}
        lockedLabel={t("lockedLabel")}
        unlockLabel={tPro("cta")}
        sizeClassName="w-[210px]"
        from="toni"
      />
    );
  }

  return (
    <Link
      href={`/spot/${spot.slug}`}
      onClick={onNavigate}
      className="relative block active:opacity-80"
    >
      <SpotCard
        title={spot.title}
        shortDesc={spot.shortDesc}
        emoji={spot.emoji}
        imageUrl={spot.imageUrl}
        imageAiOrigin={spot.imageAiOrigin}
        sizeClassName="w-[210px]"
        sizes="210px"
      />
      <button
        type="button"
        onClick={onSave}
        disabled={busy}
        aria-label={saved ? t("saved") : t("save")}
        aria-pressed={saved}
        className="cursor-pointer absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md transition active:scale-90 disabled:cursor-not-allowed"
      >
        {saved ? (
          <BookmarkFilled className="h-[17px] w-[17px] text-white" />
        ) : (
          <Bookmark className="h-[17px] w-[17px]" />
        )}
      </button>
    </Link>
  );
}
