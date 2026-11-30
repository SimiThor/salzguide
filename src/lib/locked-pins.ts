import { createHash } from "node:crypto";

// Teaser-Pins gesperrter Pro-Spots: Wo steht der Pin auf der Karte?
//
// Die exakte Lage ist Premium-Info. Der Pin zeigt nur die GEGEND: die ~1-km-Zelle (0,01°), in der
// der Spot liegt. Früher stand er genau auf dem Zellmittelpunkt. Dann landeten alle Geheimtipps
// einer Zelle auf demselben Punkt (Web: ein Stapel, iOS: ein künstlicher Kreis aus Pins).
//
// Jetzt bekommt jeder Pin einen festen, zufällig wirkenden Versatz INNERHALB seiner Zelle:
//   - Der Versatz hängt nur an der geheimen Spot-ID (UUID, für Nicht-Pro nie ausgeliefert), nie an
//     der echten Koordinate. Der Pin verrät also nichts über die Zelle hinaus: Wer ihn sieht, weiß
//     nur, was der gerundete Mittelpunkt auch schon verraten hat.
//   - Er bleibt in der Zelle (höchstens 0,0042° vom Mittelpunkt, die Zelle reicht 0,005°).
//   - Fest: derselbe Spot steht bei jedem Laden an derselben Stelle (kein Springen, kein Mitteln
//     über viele Aufrufe möglich).
//   - Pins derselben Zelle halten Abstand (mindestens MIN_ABSTAND_M), damit sie sich nicht stapeln.
// Optional: LOCKED_PIN_SALT (Server-ENV) mischt ein Geheimnis dazu. Ohne ist es sicher, solange
// die IDs gesperrter Spots nicht öffentlich sind (RLS: anon sieht keine Pro-Spots).

export const ZELLE = 0.01; // Grad: ~1,1 km Nord-Süd, ~0,75 km West-Ost in Salzburg
const MAX_VERSATZ = 0.0042; // Grad, < ZELLE / 2: der Pin verlässt seine Zelle nie
const MIN_ABSTAND_M = 150;
const VERSUCHE = 12;

export type PinEingabe = { id: string; lat: number | null; lng: number | null };
export type PinLage = { lat: number | null; lng: number | null };

function zahlen(id: string, versuch: number): [number, number] {
  const salz = process.env.LOCKED_PIN_SALT ?? "";
  const h = createHash("sha256").update(`salzguide-locked-pin|${salz}|${id}|${versuch}`).digest();
  // zwei unabhängige Werte in [-1, 1]
  return [(h.readUInt32BE(0) / 0xffffffff) * 2 - 1, (h.readUInt32BE(4) / 0xffffffff) * 2 - 1];
}

function meter(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dy = (a.lat - b.lat) * 111_320;
  const dx = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

/** Lage aller Teaser-Pins, in der Reihenfolge der Eingabe. Fehlt lat/lng, bleibt es null. */
export function streueGesperrtePins(pins: PinEingabe[]): PinLage[] {
  const aus: PinLage[] = pins.map(() => ({ lat: null, lng: null }));
  // Nach Zelle gruppieren; innerhalb der Zelle in fester, nicht erratbarer Reihenfolge setzen.
  const zellen = new Map<string, { i: number; id: string; c: { lat: number; lng: number } }[]>();
  pins.forEach((p, i) => {
    if (p.lat == null || p.lng == null || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
    const c = { lat: Math.round(p.lat / ZELLE) * ZELLE, lng: Math.round(p.lng / ZELLE) * ZELLE };
    const k = `${c.lat.toFixed(2)}|${c.lng.toFixed(2)}`;
    (zellen.get(k) ?? zellen.set(k, []).get(k)!).push({ i, id: p.id, c });
  });
  for (const gruppe of zellen.values()) {
    gruppe.sort((a, b) => (zahlen(a.id, -1)[0] < zahlen(b.id, -1)[0] ? -1 : 1));
    const gesetzt: { lat: number; lng: number }[] = [];
    for (const p of gruppe) {
      let beste: { lat: number; lng: number } | null = null;
      let besterAbstand = -1;
      for (let v = 0; v < VERSUCHE; v++) {
        const [u, w] = zahlen(p.id, v);
        const kand = { lat: p.c.lat + u * MAX_VERSATZ, lng: p.c.lng + w * MAX_VERSATZ };
        const abstand = gesetzt.length ? Math.min(...gesetzt.map((g) => meter(g, kand))) : Infinity;
        if (abstand >= MIN_ABSTAND_M) { beste = kand; break; }
        if (abstand > besterAbstand) { besterAbstand = abstand; beste = kand; }
      }
      gesetzt.push(beste!);
      // auf 5 Nachkommastellen (~1 m): kürzer im JSON, genauer muss ein Teaser-Pin nicht sein
      aus[p.i] = { lat: Math.round(beste!.lat * 1e5) / 1e5, lng: Math.round(beste!.lng * 1e5) / 1e5 };
    }
  }
  return aus;
}
