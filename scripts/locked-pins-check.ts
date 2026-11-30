// Prüft die Teaser-Pins gesperrter Pro-Spots (src/lib/locked-pins.ts). Aufruf:
//   npm run locked-pins:check
//
// Importiert die ECHTE Funktion (Alias-Hook), baut nichts nach. Geprüft wird:
//   1. Sicherheit: Der Pin bleibt in der ~1-km-Zelle des echten Punkts (verrät nicht mehr als die Zelle).
//   2. Sicherheit: Die Lage hängt NICHT von der echten Koordinate innerhalb der Zelle ab.
//   3. Fest: gleiche Eingabe -> exakt gleiches Ergebnis (der Katalog liegt im Cache).
//   4. Kein Stapel: Pins derselben Zelle halten Abstand (>= 150 m).
//   5. Kein Kreis: Die Abstände zum Zellmittelpunkt streuen (kein gleicher Radius wie früher in der App).
//   6. Fehlende Koordinaten bleiben null, Reihenfolge der Eingabe bleibt erhalten.
import { streueGesperrtePins, ZELLE } from "@/lib/locked-pins";

let fehler = 0;
const pruefe = (ok: boolean, was: string) => {
  console.log(`${ok ? "✓" : "✗"} ${was}`);
  if (!ok) fehler++;
};
const meter = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));

// Acht Geheimtipps in derselben Zelle wie in der Salzburger Altstadt (Rund-Fall aus der App)
// Feste IDs: das Ergebnis ist fest, die Prüfung also nie mal grün, mal rot.
const ids = Array.from({ length: 8 }, (_, k) => `9c1d7a3e-0000-4000-8000-00000000000${k}`);
const echt = ids.map((id, k) => ({ id, lat: 47.7985 + k * 0.0004, lng: 13.042 + (k % 3) * 0.0007 }));
const lagen = streueGesperrtePins(echt);
const mitte = { lat: Math.round(47.7985 / ZELLE) * ZELLE, lng: Math.round(13.042 / ZELLE) * ZELLE };

pruefe(lagen.every((p) => Math.abs(p.lat! - mitte.lat) < ZELLE / 2 && Math.abs(p.lng! - mitte.lng) < ZELLE / 2),
  "1. jeder Pin bleibt in seiner Zelle");

const verschoben = streueGesperrtePins(echt.map((p) => ({ ...p, lat: p.lat + 0.0012, lng: p.lng - 0.0009 })));
pruefe(JSON.stringify(verschoben) === JSON.stringify(lagen), "2. echte Lage innerhalb der Zelle ändert den Pin nicht");

pruefe(JSON.stringify(streueGesperrtePins(echt)) === JSON.stringify(lagen), "3. gleiche Eingabe, gleiche Pins");

let minAbstand = Infinity;
for (let a = 0; a < lagen.length; a++)
  for (let b = a + 1; b < lagen.length; b++)
    minAbstand = Math.min(minAbstand, meter(lagen[a] as { lat: number; lng: number }, lagen[b] as { lat: number; lng: number }));
pruefe(minAbstand >= 150, `4. kein Stapel: kleinster Abstand ${Math.round(minAbstand)} m (>= 150 m)`);

const radien = lagen.map((p) => meter(p as { lat: number; lng: number }, mitte));
const mittel = radien.reduce((s, r) => s + r, 0) / radien.length;
const streuung = Math.sqrt(radien.reduce((s, r) => s + (r - mittel) ** 2, 0) / radien.length) / mittel;
pruefe(streuung > 0.2, `5. kein Kreis: Radien streuen um ${(streuung * 100).toFixed(0)} % (> 20 %)`);

const gemischt = streueGesperrtePins([
  { id: "9c1d7a3e-0000-4000-8000-0000000000ff", lat: null, lng: 13.04 },
  { id: ids[0], lat: echt[0].lat, lng: echt[0].lng },
]);
pruefe(gemischt[0].lat === null && gemischt[0].lng === null, "6a. fehlende Koordinate bleibt null");
pruefe(gemischt[1].lat !== null && Math.abs(gemischt[1].lat! - mitte.lat) < ZELLE / 2, "6b. Reihenfolge bleibt, Pin in der Zelle");

// Zellen unabhängig: ein Pin in einer anderen Zelle bleibt dort
const anders = streueGesperrtePins([{ id: ids[1], lat: 47.81, lng: 13.06 }])[0];
pruefe(Math.abs(anders.lat! - 47.81) < ZELLE / 2 && Math.abs(anders.lng! - 13.06) < ZELLE / 2, "7. andere Zelle bleibt getrennt");

console.log(fehler ? `\n${fehler} Prüfung(en) gescheitert` : "\nalles grün");
process.exit(fehler ? 1 : 0);
