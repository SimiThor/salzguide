// Neuigkeiten (docs/43): Grenzen und Schalter, die Server und Admin-Oberfläche teilen. Ohne server-only.

/** Was am Sperrbildschirm sicher ganz zu sehen ist (Richtwert für den Vorschlag und den Zähler im Admin). */
export const NEWS_SOFT = { title: 32, body: 110 } as const;
/** Darüber wird nicht gesendet, in keiner Sprache (Datenbank erlaubt 120/240, Apple schneidet vorher ab). */
export const NEWS_HARD = { title: 50, body: 150 } as const;

/**
 * Planen für später erst, wenn der Zeitplan verlässlich läuft (docs/43, Schritt 3). Der GitHub-Zeitplan ruft
 * push-send nur morgens und abends und fällt oft aus: Eine für 12 Uhr geplante Neuigkeit ginge nie hinaus.
 * Bis dahin gibt es nur „Sofort", das in der Admin-Aktion selbst verteilt und verschickt.
 */
export const NEWS_SCHEDULING_READY = false;
