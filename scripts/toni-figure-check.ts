// Prüft den Ablauf der Toni-Figur im Chat-Kopf (src/lib/toni-figure-plan.ts): Wechsel zwischen Karte und Block,
// Innehalten, Rückweg, und dass jeder Clip am Haltepunkt des vorigen beginnt. Dazu, dass alle Clips in public/toni
// liegen. Aufruf: npm run toni-figure:check. Läuft ohne Server.
import { existsSync } from "node:fs";
import { TONI_CLIPS, TONI_CLIP_NAMES, ToniFigurePlan, type ToniPose } from "@/lib/toni-figure-plan";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (got === want) console.log(`  ok    ${name}`);
  else {
    console.log(`  FEHLT ${name}\n        erwartet ${JSON.stringify(want)}\n        bekommen ${JSON.stringify(got)}`);
    failed++;
  }
};
/** Zufall aus einer festen Liste (danach immer 0,5). */
const plan = (values: number[]) => {
  const rest = [...values];
  return new ToniFigurePlan(() => (rest.length ? rest.shift()! : 0.5));
};

console.log("1. Anfang und Abwechslung");
{
  const p = plan([0.4, 0.9, 0.4, 0.9]);
  eq("erste Frage: Karte (0,4 < 0,5)", p.start(), "map");
  eq("gleich danach: Block (Karte zählt nur noch 0,25)", p.start(), "notes");
  p.forget();
  const q = plan([0.6, 0.9]);
  eq("ohne Vorgeschichte: 0,6 → Block", q.start(), "notes");
}

console.log("2. Ablauf mit Wechsel und Innehalten");
{
  // start: Karte, kein Innehalten · Griff: Dauer 7 s · Wechsel: Innehalten · Griff zum Block: Dauer 7 s.
  const p = plan([0.1, 0.9, 0, 0.1, 0]);
  p.start();
  eq("Griff zur Karte", p.next("rest", 0), "karte-holen");
  eq("Karte auf", p.next("mapClosed", 3), "karte-auf");
  eq("lesen", p.next("mapOpen", 6), "karte-lesen");
  eq("nach 7 s weg", p.next("mapOpen", 10), "karte-weg");
  eq("innehalten", p.next("rest", 13), "geheimtipp");
  eq("dann der Block", p.next("rest", 16), "block-holen");
  eq("schreiben", p.next("notepad", 20), "schreiben");
  eq("nach 7 s fertig", p.next("notepad", 24), "fertig");
  eq("danach wieder die Karte", p.activity, "map");
}
{
  const p = plan([0.9, 0.1]);
  p.start();
  eq("Innehalten zu Beginn", p.next("rest", 0), "geheimtipp");
  eq("dann der Block", p.next("rest", 3), "block-holen");
}

console.log("3. Ohne Arbeit zurück zur Grundpose");
eq("Grundpose: bleibt", ToniFigurePlan.home("rest"), null);
eq("Karte offen", ToniFigurePlan.home("mapOpen"), "karte-weg");
eq("Karte zu", ToniFigurePlan.home("mapClosed"), "karte-zurueck");
eq("Block", ToniFigurePlan.home("notepad"), "fertig");

console.log("4. Jeder Clip schließt an");
{
  const p = plan([]);
  p.start();
  let pose: ToniPose = "rest";
  let broken = 0;
  for (let i = 0, t = 0; i < 60; i++, t += 3.5) {
    const clip = p.next(pose, t);
    if (TONI_CLIPS[clip].from !== pose) broken++;
    pose = TONI_CLIPS[clip].to;
  }
  eq("60 Clips ohne Sprung", broken, 0);
}

console.log("5. Dateien");
for (const clip of TONI_CLIP_NAMES) eq(`public/toni/toni-${clip}.mp4`, existsSync(`public/toni/toni-${clip}.mp4`), true);
eq("public/toni/toni-pose.webp", existsSync("public/toni/toni-pose.webp"), true);

console.log(failed ? `\n${failed} fehlgeschlagen` : "\nalles ok");
process.exit(failed ? 1 : 0);
