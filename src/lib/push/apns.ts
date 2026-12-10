import "server-only";
import { connect, constants, type ClientHttp2Session } from "node:http2";
import { createPrivateKey, createSign } from "node:crypto";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Apple Push (APNs) über HTTP/2 mit Schlüssel (Token-basiert, .p8).
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Umgebung (Vercel):
//   APNS_KEY_ID       Schlüssel-ID aus developer.apple.com › Keys (Push aktiviert)
//   APNS_TEAM_ID      Team-ID (35899MTBL4)
//   APNS_PRIVATE_KEY  Inhalt der .p8-Datei (PEM; "\n" als Text ist erlaubt)
//   APNS_TOPIC        Bundle-ID der App, Standard com.salzguide.app
//
// Apple verlangt: EIN Token je Verbindung höchstens alle 20 Minuten neu und höchstens 60 Minuten
// alt. Wir bauen es alle 50 Minuten neu. Die Verbindung bleibt für den ganzen Lauf offen
// (Apple sperrt bei zu vielen neuen Verbindungen), Anfragen laufen begrenzt parallel.

export type ApnsConfig = { keyId: string; teamId: string; privateKey: string; topic: string };
export type ApnsEnv = "sandbox" | "production";

const HOSTS: Record<ApnsEnv, string> = {
  sandbox: "https://api.sandbox.push.apple.com",
  production: "https://api.push.apple.com",
};
const TOKEN_TTL_MS = 50 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

export function apnsConfig(env: Record<string, string | undefined> = process.env): ApnsConfig | null {
  const keyId = env.APNS_KEY_ID?.trim();
  const teamId = env.APNS_TEAM_ID?.trim();
  const privateKey = env.APNS_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!keyId || !teamId || !privateKey) return null;
  return { keyId, teamId, privateKey, topic: env.APNS_TOPIC?.trim() || "com.salzguide.app" };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/** ES256-JWT für APNs (Signatur im JWS-Format r||s, wie in apple-revoke.ts). */
export function apnsJwt(cfg: ApnsConfig, nowMs = Date.now()): string {
  const input = `${b64url(JSON.stringify({ alg: "ES256", kid: cfg.keyId }))}.${b64url(
    JSON.stringify({ iss: cfg.teamId, iat: Math.floor(nowMs / 1000) }),
  )}`;
  const sig = createSign("SHA256").update(input).sign({ key: createPrivateKey(cfg.privateKey), dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(sig)}`;
}

export type PushPayloadInput = {
  /** null = Testmitteilung aus dem Admin: kein Eintrag in push_messages, die App meldet kein „geöffnet". */
  messageId: string | null;
  title: string;
  body: string;
  /** k null = Testmitteilung: Tippen öffnet nur die App (mit Art, aber ohne Spot zeigte sie das Pro-Fenster). */
  payload: {
    k: string | null;
    id: string | null;
    s: string | null;
    img: string | null;
    lvl: "active" | "passive";
    /** Neuigkeit mit Event: Die App öffnet es über sgEvent, wie bei den Event-Erinnerungen. */
    ev?: string | null;
  };
};

/** Der JSON-Inhalt der Mitteilung. Nie Time Sensitive (doku/MITTEILUNGEN.md › Regeln gegen Nerven). */
export function apnsBody(m: PushPayloadInput): string {
  const active = m.payload.lvl === "active";
  return JSON.stringify({
    aps: {
      alert: { title: m.title, body: m.body },
      ...(active ? { sound: "default" } : {}),
      "interruption-level": active ? "active" : "passive",
      "thread-id": m.payload.k ?? "test",
      ...(m.payload.img ? { "mutable-content": 1 } : {}),
    },
    // Neuigkeit ohne Ziel (oder Ziel beim Verteilen weggefallen): ohne Art an die App. Die App (ab 1.3) öffnet
    // bei einer Art ohne Spot das Pro-Fenster; so öffnet sie nur sich selbst und meldet trotzdem „geöffnet".
    sg: {
      m: m.messageId,
      k: m.payload.k === "news" && !m.payload.s && !m.payload.ev ? null : m.payload.k,
      id: m.payload.id,
      s: m.payload.s,
      img: m.payload.img,
    },
    ...(m.payload.ev ? { sgEvent: m.payload.ev } : {}),
  });
}

export type SendOutcome =
  | { kind: "sent"; apnsId: string | null }
  /** App gelöscht (410 Unregistered): Gerät immer abschalten, das ist gewöhnlicher Schwund. */
  | { kind: "unregistered"; reason: string }
  /** Kennung ungültig (400 BadDeviceToken): Gerät abschalten; viele auf einmal deuten auf einen Fehler bei uns. */
  | { kind: "bad_token"; reason: string }
  /** Vorübergehend (429, 5xx, Verbindung vor dem Senden): später noch einmal. */
  | { kind: "retry"; reason: string }
  /** Abgeschickt, aber keine Antwort: Apple hat sie vielleicht. Nie wiederholen (lieber verloren als doppelt). */
  | { kind: "unclear"; reason: string }
  /** Schlüssel, Team oder Topic falsch: Jede weitere Mitteilung scheitert genauso. Lauf abbrechen. */
  | { kind: "fatal"; reason: string }
  /** Diese eine Anfrage ist falsch (Payload): nicht wiederholen, melden. */
  | { kind: "failed"; reason: string };

/** Gründe, die nicht am Gerät liegen, sondern an unserer Einrichtung (gelten für jede Mitteilung). */
const FATAL = new Set([
  "InvalidProviderToken",
  "MissingProviderToken",
  "BadTopic",
  "MissingTopic",
  "TopicDisallowed",
  "BadCertificate",
  "BadCertificateEnvironment",
  "Forbidden",
]);

/** Apples Antwort einordnen. Reine Funktion, im Prüfskript mit allen Fällen getestet. */
export function classify(status: number, reason: string | null, apnsId: string | null): SendOutcome {
  if (status === 200) return { kind: "sent", apnsId };
  const r = reason ?? `http_${status}`;
  if (status === 410 || r === "Unregistered") return { kind: "unregistered", reason: r };
  // DeviceTokenNotForTopic gilt EINER Kennung (z. B. die einer anderen App, von jemandem gemeldet): abschalten wie
  // BadDeviceToken. Ein Tippfehler in UNSEREM APNS_TOPIC träfe alle; das fängt die Welle in run.ts (nichts abschalten).
  // Nie als „fatal": Sonst hielte eine einzige gemeldete fremde Kennung den ganzen Versand an.
  if (r === "BadDeviceToken" || r === "DeviceTokenNotForTopic") return { kind: "bad_token", reason: r };
  if (FATAL.has(r)) return { kind: "fatal", reason: r };
  if (status === 429 || status >= 500 || r === "ExpiredProviderToken") return { kind: "retry", reason: r };
  return { kind: "failed", reason: r };
}

export type SendJob = PushPayloadInput & { token: string; env: ApnsEnv; expiresAt: number };

/** Ein Versender für einen Lauf: hält je Umgebung eine Verbindung, baut das Token bei Bedarf neu. */
export class ApnsSender {
  private sessions = new Map<ApnsEnv, ClientHttp2Session>();
  private jwt: { value: string; at: number } | null = null;

  private cfg: ApnsConfig;

  constructor(cfg: ApnsConfig) {
    this.cfg = cfg;
  }

  private token(): string {
    const now = Date.now();
    if (!this.jwt || now - this.jwt.at > TOKEN_TTL_MS) this.jwt = { value: apnsJwt(this.cfg, now), at: now };
    return this.jwt.value;
  }

  private session(env: ApnsEnv): ClientHttp2Session {
    const s = this.sessions.get(env);
    if (s && !s.closed && !s.destroyed) return s;
    const fresh = connect(HOSTS[env]);
    fresh.on("error", () => this.sessions.delete(env));
    fresh.on("goaway", () => this.sessions.delete(env));
    this.sessions.set(env, fresh);
    return fresh;
  }

  send(job: SendJob): Promise<SendOutcome> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (o: SendOutcome) => {
        if (!done) {
          done = true;
          resolve(o);
        }
      };
      try {
        const req = this.session(job.env).request({
          [constants.HTTP2_HEADER_METHOD]: "POST",
          [constants.HTTP2_HEADER_PATH]: `/3/device/${job.token}`,
          authorization: `bearer ${this.token()}`,
          "apns-topic": this.cfg.topic,
          "apns-push-type": "alert",
          "apns-priority": job.payload.lvl === "active" ? "10" : "5",
          "apns-expiration": String(Math.floor(job.expiresAt / 1000)),
          ...(job.messageId ? { "apns-collapse-id": job.messageId } : {}),
          "content-type": "application/json",
        });
        // Ohne Antwort: Noch nicht losgeschickt (Stream wartet auf die Verbindung) heisst sicher nichts bei
        // Apple, dann später noch einmal. Sonst ist unklar, ob Apple sie hat: nie wiederholen.
        const lost = (reason: string): SendOutcome => (req.pending ? { kind: "retry", reason } : { kind: "unclear", reason });
        req.setTimeout(REQUEST_TIMEOUT_MS, () => {
          const o = lost("timeout");
          req.close(constants.NGHTTP2_CANCEL);
          finish(o);
        });
        let status = 0;
        let apnsId: string | null = null;
        let data = "";
        req.on("response", (h) => {
          status = Number(h[constants.HTTP2_HEADER_STATUS] ?? 0);
          apnsId = typeof h["apns-id"] === "string" ? h["apns-id"] : null;
        });
        req.setEncoding("utf8");
        req.on("data", (c: string) => {
          if (data.length < 2000) data += c;
        });
        req.on("end", () => {
          let reason: string | null = null;
          try {
            reason = data ? (JSON.parse(data) as { reason?: string }).reason ?? null : null;
          } catch {
            reason = null;
          }
          finish(classify(status, reason, apnsId));
        });
        req.on("error", (e) => finish(lost(`net:${(e as Error).message.slice(0, 80)}`)));
        req.end(apnsBody(job));
      } catch (e) {
        finish({ kind: "retry", reason: `net:${(e as Error).message.slice(0, 80)}` });
      }
    });
  }

  close(): void {
    for (const s of this.sessions.values()) s.close();
    this.sessions.clear();
  }
}
