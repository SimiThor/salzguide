"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { trackHoursView } from "@/lib/hours-track";

// Zählt eine Anzeige von Google-Öffnungszeiten auf der Spot-Seite (lib/hours-track.ts).
// SpotOpeningHours ist eine Server-Komponente und rendert auch für Crawler und beim
// Vorrendern; gezählt wird erst hier, im Browser eines Menschen, einmal beim Einblenden.
export default function HoursBeacon({ slug }: { slug: string }) {
  const locale = useLocale();
  useEffect(() => {
    trackHoursView(slug, locale);
  }, [slug, locale]);
  return null;
}
