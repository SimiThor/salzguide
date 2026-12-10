"use server";

import { requireAdmin } from "./admin-guard";
import { logAdminAction } from "./ops";
import { ApnsSender, apnsConfig, apnsJwt, type ApnsEnv, type SendOutcome } from "./push/apns";
import { createServiceClient } from "./supabase/service";
import { userRateLimit } from "./user-rate-limit";

export type PushTestResult =
  | { ok: true; sent: number; problems: string[] }
  | { ok: false; error: "auth" | "no_key" | "no_device" | "rate_limit" | "failed" };

/** So lange darf Apple eine Testmitteilung zustellen, danach verfällt sie (Handy aus = kommt nicht Stunden später). */
const TEST_TTL_MS = 10 * 60_000;

/**
 * Testmitteilung an die eigenen Geräte des Admins (Admin › Mitteilungen). Beweist, dass Schlüssel, Apple und
 * App zusammenspielen, ohne einen echten Tipp abzuwarten.
 *
 * Bewusst eng: nur Geräte DIESES Kontos, die Mitteilungen an haben (disabled_at null), sofort, ohne Eintrag
 * in push_messages. So zählt der Test weder für die Regeln (1 pro Tag, Selbstbremse) noch in der Auswertung.
 * Geht auch im Probebetrieb (PUSH_MODE nicht live): Der Schalter sperrt nur den Versand an Nutzer.
 * Geräte, die Apple ablehnt, schaltet erst der echte Versand ab; hier wird nur gemeldet.
 */
export async function sendPushTest(): Promise<PushTestResult> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: "auth" };
  if (!(await userRateLimit(gate.userId, "push-test", 600, 5))) return { ok: false, error: "rate_limit" };

  const cfg = apnsConfig();
  if (!cfg) return { ok: false, error: "no_key" };
  try {
    apnsJwt(cfg);
  } catch {
    return { ok: false, error: "no_key" };
  }

  const { data: devices, error } = await createServiceClient()
    .from("push_devices")
    .select("apns_token, apns_env")
    .eq("user_id", gate.userId)
    .is("disabled_at", null)
    .limit(10);
  if (error) return { ok: false, error: "failed" };
  if (!devices?.length) return { ok: false, error: "no_device" };

  const time = new Intl.DateTimeFormat("de-AT", { timeZone: "Europe/Vienna", hour: "2-digit", minute: "2-digit" }).format(
    new Date(),
  );
  const sender = new ApnsSender(cfg);
  const outcomes: SendOutcome[] = [];
  try {
    for (const d of devices) {
      outcomes.push(
        await sender.send({
          messageId: null,
          title: "Testmitteilung",
          body: `Aus dem Admin, abgeschickt um ${time}.`,
          payload: { k: null, id: null, s: null, img: null, lvl: "active" },
          token: d.apns_token as string,
          env: d.apns_env as ApnsEnv,
          expiresAt: Date.now() + TEST_TTL_MS,
        }),
      );
    }
  } finally {
    sender.close();
  }

  const sent = outcomes.filter((o) => o.kind === "sent").length;
  const problems = outcomes.flatMap((o) => (o.kind === "sent" ? [] : [`${o.kind}:${o.reason}`]));
  await logAdminAction(gate.userId, "push_test", { devices: devices.length, sent, problems });
  return { ok: true, sent, problems };
}
