import "server-only";
import { createServiceClient } from "./supabase/service";
import { logOps } from "./ops";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Das Aufräumen alter Daten. EINE Quelle, TÄGLICH gefahren.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// WARUM DAS EIN EIGENES MODUL MIT EIGENEM CRON IST:
// Diese Löschungen hingen im wöchentlichen Events-Cron (montags 05:00). Die
// Datenschutzerklärung verspricht aber „Reichweitenmessung: nach spätestens 2 Tagen anonym"
// und „Roh-Nutzungsdaten der KI max. 90 Tage". Beides konnte so nicht stimmen: Ein Salt vom
// Dienstag lag bis zum folgenden Montag herum, also bis zu acht Tage statt zwei, und die
// KI-Zähler bis zu 97 statt 90. Eine Frist, die in der Erklärung steht und im Betrieb nicht
// eingehalten wird, ist keine Ungenauigkeit, sondern eine falsche Angabe nach Art. 13 DSGVO.
//
// Jetzt läuft es täglich und getrennt von der Recherche: Die eine Aufgabe ist Datenschutz,
// die andere sind Veranstaltungen. Zusammen in einem Job standen sie nur, weil beide einen
// Cron brauchten.
//
// Best effort, wirft nie: Ein fehlgeschlagenes Aufräumen darf keinen Cron abbrechen. Was
// heute liegenbleibt, holt der Lauf von morgen.

/** Wie lange was bleiben darf. Die Zahlen stehen so auch in der Datenschutzerklärung. */
export const RETENTION_DAYS = {
  /** KI-Zähler pro Tag und Subjekt (Gratis-Limit). */
  aiUsage: 90,
  /**
   * Gespeicherte Toni-Chats (ai_conversations; ai_messages fallen per FK-Kaskade mit).
   *
   * 24 Monate nach der letzten Aktivität (updated_at), Entscheidung Anton 08/2026: Der
   * Verlauf ist ein Nutzer-Feature wie ein Posteingang, aber kein unbefristetes Archiv
   * (Speicherbegrenzung, Art. 5 Abs. 1 lit. e DSGVO). Bis 08/2026 war das die EINZIGE
   * personenbezogene Tabelle ohne Zeile in dieser Liste — sie fiel nicht auf, weil Nutzer
   * selbst löschen können und die Kontolöschung kaskadiert. Beides ersetzt keine Frist.
   * Steht so in der Datenschutzerklärung (§ 3d und § 7).
   */
  aiConversations: 730,
  /** Kurzzeit-Zähler gegen Hämmern. Nach einem Tag ohne Bedeutung. */
  burst: 1,
  /**
   * Die allgemeinen Missbrauchs-Bremsen aus Migration 0055 (`rate_limits`).
   *
   * DIESE ZEILE HAT BIS 07/2026 GEFEHLT, und sie hat am meisten gefehlt. Die Tabelle hält
   * EINE Zeile je Subjekt und aktualisiert sie an Ort und Stelle — sie läuft also nicht
   * voll, und genau deshalb ist niemandem aufgefallen, dass sie nie geleert wurde.
   *
   * Das Problem ist nicht die Grösse, sondern was drinsteht: /api/track legt für JEDEN
   * Besucher ein Subjekt `track-ip:sha256(ip + Server-Secret)` an. Dieser Hash rotiert
   * NICHT (anders als der Besucher-Hash der Reichweitenmessung, der jede Nacht wechselt) —
   * er ist ein dauerhaftes Pseudonym der IP-Adresse, und daneben stand mit `window_start`
   * der Zeitpunkt des letzten Aufrufs. Aus einer Bremse war so, ungewollt, eine Liste
   * „welche Anschlussadresse war wann zuletzt da" geworden, unbefristet.
   *
   * Damit stand die Tabelle quer zur Datenschutzerklärung („IP-Adressen werden nie
   * gespeichert") und zu Art. 5 Abs. 1 lit. e DSGVO. Sie wächst obendrein mit jedem je
   * gesehenen Besucher, und das an der meistaufgerufenen Route der App.
   *
   * EIN TAG, und die Zahl ist nachgerechnet, nicht gegriffen: Das längste Fenster, das
   * irgendwo genutzt wird, ist eine Stunde (lib/ops-mail.ts); Anmeldelink und Tracking
   * nehmen 15 Minuten. Eine Zeile, die einen Tag lang nicht angefasst wurde, kann kein
   * laufendes Fenster mehr sein — ihr Löschen setzt nichts zurück, was noch zählt.
   */
  rateLimits: 1,
  /** Tages-Salt der Reichweitenmessung. Danach ist der Besucher-Hash endgültig anonym. */
  analyticsSalt: 2,
  /** Reichweiten-Ereignisse (ohne Personenbezug, sobald der Salt weg ist). */
  analyticsEvents: 425, // ~14 Monate, damit ein Jahresvergleich möglich bleibt
  /**
   * Betriebs-Logbuch (Fehler, Missbrauchsversuche, Admin-Spur).
   *
   * 90 Tage, und die Zahl ist nicht geraten: Sie ist die übliche Mindest-Vorhaltung für
   * Sicherheitsprotokolle (OWASP A09) und deckt genau den Fall ab, für den man sie braucht —
   * einen Zwischenfall, der erst Wochen später auffällt, im Nachhinein nachzuvollziehen.
   *
   * Länger geht nicht ohne Not: In der Tabelle stehen zwar nur pseudonyme Kennungen und
   * geschwärzte Texte, aber Datensparsamkeit gilt auch für Betriebsdaten. Kürzer geht auch
   * nicht: Bei dreissig Tagen wäre die Spur beim ersten Quartalsblick schon weg.
   */
  opsEvents: 90,
  /**
   * Der Zustand der Alarm-Bremse. Reine Zähler, kein Inhalt.
   *
   * 30 Tage nach dem letzten Vorfall: Ein Fingerabdruck, der einen Monat lang ruhig war,
   * soll beim nächsten Auftreten wie neu behandelt werden — inklusive sofortiger Mail.
   * Ohne dieses Aufräumen wüchse die Tabelle mit jeder je aufgetretenen Fehlerform.
   */
  opsAlerts: 30,
  /**
   * Mitteilungen (Push, Migration 0079). Verlauf je Gerät 90 Tage: Die Regeln gegen Nerven
   * schauen höchstens 14 Tage zurück, der Rest dient der Fehlersuche. Der Wetterbefund hat keinen
   * Personenbezug und bleibt 60 Tage für den Probebetrieb. Geräte ohne App-Start seit 120 Tagen
   * fallen weg (Kennung und Reisetage). Reisetage selbst werden am Tag nach der Reise gelöscht.
   * In der App ausgeschaltete Geräte bleiben 14 Tage (so weit schauen die Regeln zurück: wer aus- und
   * wieder einschaltet, bekommt am selben Tag nicht noch eine), dann fallen sie samt Verlauf weg.
   */
  pushMessages: 90,
  pushConditions: 60,
  pushDevicesIdle: 120,
  pushDevicesOff: 14,
  /**
   * Interesse in Entdecken (Migration 0088, lib/explore-interest-track.ts): nur Tageszahlen mit Plattform, Sprache,
   * Saison, Art und Schlüssel, ohne Person, IP, Hash oder Gerät. Entscheidung Anton 15.12.2026 ("mit Vorjahr"):
   *  · Suchwörter (search, search_empty) als Tageszahl 90 Tage. Davor bildet explore_interest_rollup() jede Nacht
   *    die Monatszahlen: je Wort nur ab 5 Suchen im Monat, ohne Plattform, Sprache und Saison, dazu eine Gesamtzahl.
   *  · Monatszahlen der Suchwörter 14 Monate (Vergleich mit dem Vorjahr).
   *  · Feste Kürzel (Kategorie, Region, Idee, Saison, Spot) als Tageszahl 14 Monate wie die Reichweitenmessung.
   * Steht so in der Datenschutzerklärung (§ 3c, § 3o und § 7).
   */
  exploreInterestWords: 90,
  exploreInterestMonthly: 425,
  exploreInterestCounts: 425,
} as const;

export type RetentionResult = {
  aiUsage: number;
  ok: boolean;
  /** Tabellen, deren Löschung die Datenbank abgelehnt hat. Leer, wenn alles durchging. */
  failedTables: string[];
};

function daysAgo(days: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

/** Alles löschen, was seine Frist überschritten hat. */
export async function pruneExpiredData(): Promise<RetentionResult> {
  try {
    const service = createServiceClient();
    const day = (days: number) => daysAgo(days).toISOString().slice(0, 10);
    const at = (days: number) => daysAgo(days).toISOString();

    // Jede Löschung trägt ihren Tabellennamen. Der Grund ist ein Loch, das hier bis 07/2026
    // sass: supabase-js WIRFT bei einem Datenbankfehler nicht, es löst mit einem
    // { error }-Feld auf. Das anonyme Promise.all davor hat da nie hineingesehen, also wäre
    // jeder Lauf als Erfolg gezählt worden, auch einer, der keine einzige Zeile löscht
    // (fehlende Tabelle, entzogenes Recht, Tippfehler im Spaltennamen). Der catch unten
    // fängt nur, was wirklich wirft, praktisch also nur eine kaputte Konfiguration. Ein
    // Aufräumen, das leise scheitert, bricht die Fristen der Datenschutzerklärung, ohne dass
    // es irgendwo aufscheint: genau die Stille, gegen die dieses Modul gebaut ist.
    // Erst die Monatssummen der Suchwörter bilden, dann löschen: Sonst wären Tageszahlen weg, bevor sie gezählt sind.
    // Scheitert das, wird trotzdem gelöscht (die Frist gilt) und der Lauf als Fehler gemeldet.
    const rollup = await service.rpc("explore_interest_rollup");

    const deletions = [
      // ai_usage steht bewusst an erster Stelle: Nur diese Löschung zählt mit, und das
      // Ergebnis unten greift sie über den Index 0.
      {
        table: "ai_usage",
        query: service.from("ai_usage").delete({ count: "exact" }).lt("day", day(RETENTION_DAYS.aiUsage)),
      },
      {
        table: "ai_burst",
        query: service.from("ai_burst").delete().lt("window_start", at(RETENTION_DAYS.burst)),
      },
      {
        table: "ai_conversations",
        // updated_at = letzte Aktivität; die zugehörigen ai_messages löscht die Datenbank
        // über on delete cascade gleich mit (Migration 0015).
        query: service
          .from("ai_conversations")
          .delete()
          .lt("updated_at", at(RETENTION_DAYS.aiConversations)),
      },
      {
        table: "rate_limits",
        query: service.from("rate_limits").delete().lt("window_start", at(RETENTION_DAYS.rateLimits)),
      },
      {
        table: "analytics_salt",
        query: service.from("analytics_salt").delete().lt("day", day(RETENTION_DAYS.analyticsSalt)),
      },
      {
        table: "analytics_events",
        query: service.from("analytics_events").delete().lt("created_at", at(RETENTION_DAYS.analyticsEvents)),
      },
      // Das Betriebs-Logbuch räumt sich selbst mit auf. Es steht bewusst in DERSELBEN Liste
      // wie alles andere: Ein Aufräum-Job, den man für die neue Tabelle vergisst, ist genau
      // der Fehler, den diese Tabelle eigentlich melden soll.
      {
        table: "ops_events",
        query: service.from("ops_events").delete().lt("created_at", at(RETENTION_DAYS.opsEvents)),
      },
      {
        table: "push_messages",
        query: service.from("push_messages").delete().lt("local_date", day(RETENTION_DAYS.pushMessages)),
      },
      {
        table: "push_conditions",
        query: service.from("push_conditions").delete().lt("target_date", day(RETENTION_DAYS.pushConditions)),
      },
      {
        table: "push_devices",
        query: service.from("push_devices").delete().lt("last_seen_at", at(RETENTION_DAYS.pushDevicesIdle)),
      },
      {
        table: "push_devices.off",
        query: service
          .from("push_devices")
          .delete()
          .eq("disabled_reason", "user_off")
          .lt("disabled_at", at(RETENTION_DAYS.pushDevicesOff)),
      },
      {
        // Reisetage sind Standortbezug (wann jemand im Land ist): am Tag nach der Reise weg.
        table: "push_devices.trip",
        query: service
          .from("push_devices")
          .update({ trip_from: null, trip_until: null })
          .lt("trip_until", day(0)),
      },
      {
        table: "explore_interest (Suchwörter)",
        query: service
          .from("explore_interest")
          .delete()
          .in("dim", ["search", "search_empty"])
          .lt("day", day(RETENTION_DAYS.exploreInterestWords)),
      },
      {
        table: "explore_interest",
        query: service.from("explore_interest").delete().lt("day", day(RETENTION_DAYS.exploreInterestCounts)),
      },
      {
        table: "explore_interest_monthly",
        query: service
          .from("explore_interest_monthly")
          .delete()
          .lt("month", day(RETENTION_DAYS.exploreInterestMonthly)),
      },
      {
        table: "ops_alerts",
        query: service.from("ops_alerts").delete().lt("window_start", at(RETENTION_DAYS.opsAlerts)),
      },
    ];

    const settled = await Promise.all(deletions.map((d) => d.query));
    const failed = deletions.flatMap((d, i) => {
      const error = settled[i].error;
      return error ? [{ table: d.table, message: error.message }] : [];
    });
    if (rollup.error) failed.push({ table: "explore_interest_monthly (Monatssumme)", message: rollup.error.message });

    if (failed.length > 0) {
      await logOps("retention_failed", {
        message: `Das tägliche Löschen ist bei ${failed.length} von ${deletions.length} Tabellen fehlgeschlagen.`,
        group: "retention",
        detail: {
          // Nur Tabellenname und Fehlertext der Datenbank, nichts aus den Zeilen selbst.
          tabellen: Object.fromEntries(failed.map((f) => [f.table, f.message])),
        },
      });
    }

    return {
      aiUsage: settled[0].count ?? 0,
      ok: failed.length === 0,
      failedTables: failed.map((f) => f.table),
    };
  } catch (e) {
    console.error("[retention] Aufräumen fehlgeschlagen", e);
    // Als „kritisch" eingestuft, und zwar aus RECHTLICHEN Gründen, nicht aus technischen:
    // Ein ausgefallener Lauf ist technisch harmlos (der von morgen holt es nach). Er wird
    // erst dann teuer, wenn er sich wiederholt — dann stehen die Fristen in der
    // Datenschutzerklärung nur noch auf dem Papier, und das ist eine falsche Angabe nach
    // Art. 13 DSGVO. Genau deshalb ist das Ruhefenster im Katalog auf zwölf Stunden gesetzt:
    // Ein einzelner Aussetzer meldet sich einmal, ein anhaltender jeden Tag wieder.
    await logOps("retention_failed", {
      message: "Das tägliche Löschen abgelaufener Daten ist fehlgeschlagen.",
      error: e,
      group: "retention",
    });
    return { aiUsage: 0, ok: false, failedTables: [] };
  }
}
