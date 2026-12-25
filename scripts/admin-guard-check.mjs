// Jede Admin-Seite prüft SELBST, ob ein Admin da ist, bevor sie Daten liest. Läuft vor jedem Build
// (package.json, "prebuild"), damit eine neue Seite ohne Wächter gar nicht erst online gehen kann.
// Warum das Layout nicht genügt: src/lib/admin-guard.ts, guardAdminPage.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/app/[locale]/admin";
const pages = readdirSync(ROOT, { recursive: true })
  .map(String)
  .filter((f) => /(^|\/)page\.tsx$/.test(f))
  .map((f) => join(ROOT, f));

const bad = [];
for (const file of pages) {
  const src = readFileSync(file, "utf8");
  const body = /export default async function \w+\([\s\S]*?\) \{\n([\s\S]*)/.exec(src)?.[1] ?? "";
  if (!/^\s*await guardAdminPage\(\);/.test(body)) bad.push(`${file}: guardAdminPage() ist nicht die erste Zeile`);
  // generateMetadata läuft ebenfalls neben dem Layout und hätte denselben Fehler.
  if (/export (async )?function generateMetadata/.test(src)) bad.push(`${file}: generateMetadata in einer Admin-Seite`);
}
if (pages.length < 20) bad.push(`nur ${pages.length} Admin-Seiten gefunden, stimmt der Pfad noch?`);

if (bad.length) {
  console.error(`admin-guard-check: FEHLER\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log(`admin-guard-check: alle ${pages.length} Admin-Seiten prüfen selbst.`);
