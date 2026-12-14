// Regionen und Ideen der Startseite als Sprungziele für die Suche (nur die, die dieser Betrachter als Kachel sieht).
import type { ExploreHome } from "@/lib/explore-feed";
import type { SearchLink } from "./ExploreSearch";

/** Die Reihe „Für deinen ersten Besuch" als eigene Seite (/ideen/erster-besuch; in der Datenbank ohne Ideen-Schlüssel). */
export const FIRST_VISIT_KEY = "erster-besuch";

const IDEA_EMOJI = { spots: "✨", tours: "🥾", events: "🎟️" } as const;

export function ideaHref(idea: { key: string; kind: "spots" | "tours" | "events" }): string {
  if (idea.kind === "tours") return "/touren";
  if (idea.kind === "events") return "/events";
  return `/ideen/${idea.key}`;
}

export function exploreSearchLinks(
  home: ExploreHome,
  hasEvents: boolean,
): { regions: Record<"summer" | "winter", SearchLink[]>; ideas: Record<"summer" | "winter", SearchLink[]> } {
  const regions = (s: "summer" | "winter") => home[s].regions.map((r) => ({ key: r.key, name: r.name, href: `/region/${r.key}` }));
  const ideas = (s: "summer" | "winter") =>
    home[s].ideas
      .filter((i) => i.kind !== "events" || hasEvents)
      .map((i) => ({ key: i.key, name: i.title, href: ideaHref(i), emoji: IDEA_EMOJI[i.kind] }));
  return {
    regions: { summer: regions("summer"), winter: regions("winter") },
    ideas: { summer: ideas("summer"), winter: ideas("winter") },
  };
}
