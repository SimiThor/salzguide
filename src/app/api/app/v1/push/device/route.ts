import { appActGuard, appError, appFailure, appJson, appReadJson, appUserRateLimit } from "@/lib/app-api";
import { createServiceClient } from "@/lib/supabase/service";
import { parseDeviceInput, parseInstallationId } from "@/lib/push/device-input";
import { viennaDay } from "@/lib/vienna-day";

export const runtime = "nodejs";

// Gerät für Mitteilungen melden (PUT) oder abmelden (DELETE). doku/MITTEILUNGEN.md.
//
// Anonyme Anmeldung ist erlaubt: Gäste ohne Konto sollen Mitteilungen bekommen. Das Gerät hängt am
// (auch anonymen) Nutzer und verschwindet mit ihm. Geschrieben wird mit dem Service-Client, weil die
// Tabelle für Nutzer gesperrt ist; WER schreibt, bestimmt allein die geprüfte Sitzung (appActGuard).
//
// Die App meldet beim Start (höchstens alle paar Stunden) und bei jeder Änderung der Schalter oder
// Reisetage. Jede Meldung setzt last_seen_at und damit die Selbstbremse zurück.

/** Pro Nutzer und Stunde. Großzügig für Schalter-Spielen, eng genug gegen Schleifen. */
const LIMIT = { windowSeconds: 3600, max: 30 };

export async function PUT(req: Request) {
  const ctx = await appActGuard(req, { allowAnonymous: true });
  if (ctx instanceof Response) return ctx;
  try {
    if (!(await appUserRateLimit(ctx.userId, "push-device", LIMIT.windowSeconds, LIMIT.max))) {
      return appError("rate_limit", 429);
    }
    const body = await appReadJson(req, 2000);
    const input = body && parseDeviceInput(body, viennaDay());
    if (!input) return appError("invalid", 400);

    const { error } = await createServiceClient().rpc("push_register_device", {
      p_user_id: ctx.userId,
      p_installation_id: input.installationId,
      p_token: input.token,
      p_env: input.env,
      p_lang: ctx.lang,
      p_is_local: input.isLocal,
      p_trip_from: input.tripFrom,
      p_trip_until: input.tripUntil,
      p_wants_conditions: input.wantsConditions,
      p_wants_trip: input.wantsTrip,
      // Braucht Migration 0080 (vor dem Merge eingespielt).
      p_wants_news: input.wantsNews,
    });
    if (error) throw new Error(`push_register_device: ${error.message}`);
    return appJson({ ok: true }, "no-store");
  } catch (e) {
    return appFailure(req, e);
  }
}

export async function DELETE(req: Request) {
  const ctx = await appActGuard(req, { allowAnonymous: true });
  if (ctx instanceof Response) return ctx;
  try {
    // Eigene Grenze: Wer viel mit den Schaltern spielt, darf beim Abmelden nie an der Grenze des Meldens scheitern.
    if (!(await appUserRateLimit(ctx.userId, "push-device-off", LIMIT.windowSeconds, LIMIT.max))) {
      return appError("rate_limit", 429);
    }
    const body = await appReadJson(req, 500);
    const installationId = body && parseInstallationId(body);
    if (!installationId) return appError("invalid", 400);
    // Die installationId ist eine Zufalls-UUID, die nur dieses Gerät kennt; wer sie hat, IST das Gerät
    // (PUT übernimmt die Zeile genauso). Darum nicht nach user_id filtern: Nach einem Kontowechsel hängt
    // die Zeile noch am alten Konto und muss trotzdem aus. Unbekannte Kennung = still nichts (kein Orakel).
    // Ausschalten statt löschen: Der Verlauf hält die Regeln (eine am Tag, zwei B je Woche), auch wenn
    // jemand aus- und gleich wieder einschaltet. Reisetage gehen sofort, der Rest nach 14 Tagen
    // (RETENTION_DAYS.pushDevicesOff). Schon Geplantes geht nicht mehr hinaus.
    const service = createServiceClient();
    const { data: off, error } = await service
      .from("push_devices")
      .update({
        disabled_at: new Date().toISOString(),
        disabled_reason: "user_off",
        wants_conditions: false,
        wants_trip: false,
        wants_news: false,
        trip_from: null,
        trip_until: null,
      })
      .eq("installation_id", installationId)
      .select("id");
    if (error) throw new Error(`push_devices off: ${error.message}`);
    const ids = (off ?? []).map((d) => d.id as string);
    if (ids.length > 0) {
      const { error: e } = await service
        .from("push_messages")
        .update({ status: "skipped", error: "opted_out" })
        .in("device_id", ids)
        .eq("status", "planned");
      if (e) throw new Error(`push_messages opted_out: ${e.message}`);
    }
    return appJson({ ok: true }, "no-store");
  } catch (e) {
    return appFailure(req, e);
  }
}
