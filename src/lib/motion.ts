// EINE Bewegungssprache für alle Sheets, in Web und App gleich (App: Motion.swift, dieselben Werte).
//
// Anton 15.12.2026: „sehr smooth … alles aufeinander abgestimmt, einheitlich und sauber". Vorher hatten die drei
// Sheet-Bausteine drei eigene Bewegungen (BottomSheet Feder 380/36, MobileSheet und SpotSheet je 0,5 s Kurve). Das
// fiel genau dort auf, wo zwei davon nacheinander laufen. Plan: plan-sheets-smooth.md (Notizordner der Sitzungen).

/** Sheet-Stufen und Wechsel zwischen Sheets: Feder ohne Nachschwingen, wie SwiftUIs .spring(duration: 0.42, bounce: 0). */
export const SHEET_SPRING = { type: "spring" as const, duration: 0.42, bounce: 0 };

/**
 * Übergabe zwischen zwei Sheets (Spot-Karte ↔ Ergebnisliste): Das kommende Sheet startet kurz nach dem gehenden.
 * Gemessen am Handy-Format (390 px, Prod-Bau, 15.12.2026): Schließen vorher 450 ms leere Karte und 1,06 s bis Ruhe,
 * jetzt 0 ms leer und ~0,55 s; Öffnen 0 ms leer und ~0,48 s bis Ruhe, seit die Spot-Karte an der Unterkante startet
 * statt am Platzhalter 2000 (16.12.2026, ohne Tab-Leiste auf der Karte gemessen). Größer macht eine Lücke,
 * kleiner lässt beide Sheets sichtbar aneinander vorbeifahren.
 */
export const SHEET_HANDOFF_DELAY = 0.04;

/** Inhalt überblenden (Liste ↔ Karte im selben Sheet, Kopfzeilen). */
export const CONTENT_FADE = { duration: 0.2, ease: "easeOut" as const };

/** Schwebende Knöpfe (Karte, Liste): erst wenn das Sheet steht, dann weich ein- oder ausblenden. */
export const CONTROL_FADE = { duration: 0.2, ease: "easeOut" as const };

/** Sofort, für „Bewegung reduzieren". */
export const NO_MOTION = { duration: 0 };
