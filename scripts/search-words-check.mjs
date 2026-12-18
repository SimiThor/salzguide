// Echte Suchwörter gegen die laufende Suche prüfen (Anton 17.12.2026: „testen mit Suchbegriffen, die jemand wirklich
// benutzen würde … so in der Sprache, wie Leute wirklich in Suche eingeben“). Fragt /api/explore/search als Gast, also
// ohne Pro: gesperrte Spots nur als Zahl. Nur lesen, nichts wird gezählt (die Suche zählt Wörter nur im Browser).
//
//   npm run search:words                       # gegen salzguide.com
//   npm run search:words -- --base=http://127.0.0.1:3005
//
// Höchstens 60 Anfragen je Minute und IP (webSearchRateLimit): Darum eine kleine Pause zwischen den Wörtern.
const base = (process.argv.find((a) => a.startsWith("--base=")) ?? "--base=https://salzguide.com").slice(7);

// [Suchwort, Saison, Erwartung]. Erwartungen: cat (Kategorie dabei), region, idea, spots (mind. so viele freie Spots),
// locked (mind. so viele Geheimtipps), hits (Spots ODER Geheimtipps), eventsLike (mind. so viele Events wie das
// Vergleichswort, denn Events gibt es nur zu ihrer Zeit), otherSeason (leer, mit Hinweis auf die andere Saison).
const CASES = [
  // Winter: Ski, Hütten, Wetter
  ["skifahren", "winter", { cat: "action" }],
  ["piste", "winter", { cat: "action" }],
  ["almhütte", "winter", { cat: "food" }],
  ["berghütte", "winter", { cat: "food" }],
  ["hütte", "winter", { cat: "food" }],
  ["huette", "winter", { cat: "food" }],
  ["jausn", "winter", { cat: "food" }],
  ["kaffee und kuchen", "winter", { cat: "food" }],
  ["gasthaus", "winter", { cat: "food" }],
  ["regen", "winter", { spots: 1 }],
  ["schlechtwetter", "winter", { spots: 1 }],
  ["aussicht", "winter", { cat: "view" }],
  ["geheimtipp", "winter", { locked: 1 }],
  ["geheimtipps", "winter", { locked: 1 }],
  ["weihnachtsmarkt", "winter", { eventsLike: "christkindlmarkt" }],
  // Baden im Winter = Therme; was es nur im Sommer gibt, bietet den Sommer an (Anton 18.12.2026)
  ["schwimmen", "winter", { spots: 1 }],
  ["baden", "winter", { spots: 1 }],
  ["badesee", "winter", { otherSeason: "summer" }],
  ["gastein", "winter", { region: "pongau" }],
  ["salzburg stadt", "winter", { region: "stadt" }],
  ["wasserfal", "winter", { spots: 1 }],
  // Sommer: Wasser, Wandern, Aussicht
  ["baden", "summer", { cat: "lakes" }],
  ["schwimmen", "summer", { cat: "lakes" }],
  ["badesee", "summer", { cat: "lakes" }],
  ["wandern", "summer", { cat: "hike-ez" }],
  ["leichte wanderung", "summer", { cat: "hike-ez" }],
  ["aussicht", "summer", { cat: "sights" }],
  ["fotospot", "summer", { cat: "sights" }],
  ["sonnenuntergang", "summer", { cat: "sights" }],
  ["regen", "summer", { idea: "regen" }],
  ["wasserfall", "summer", { cat: "gorges" }],
  ["klamm", "summer", { cat: "gorges" }],
  ["pinzgau", "summer", { region: "pinzgau" }],
  ["zell am see", "summer", { region: "pinzgau" }],
  ["geheimtipp", "summer", { locked: 1 }],
  ["skifahren", "summer", { otherSeason: "winter" }],
  // Englisch in der deutschen Oberfläche
  ["lake", "summer", { cat: "lakes" }],
  ["hiking", "summer", { cat: "hike-ez" }],
  ["food", "winter", { cat: "food" }],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cache = new Map();
async function search(q, season) {
  const key = `${season}:${q}`;
  if (cache.has(key)) return cache.get(key);
  await sleep(1100);
  const res = await fetch(`${base}/api/explore/search?${new URLSearchParams({ q, season, lang: "de" })}`);
  if (!res.ok) throw new Error(`${q} (${season}): HTTP ${res.status}`);
  const body = await res.json();
  cache.set(key, body);
  return body;
}

let failed = 0;
for (const [q, season, want] of CASES) {
  const r = await search(q, season);
  const spots = r.spots?.length ?? 0;
  const locked = r.lockedCount ?? 0;
  const problems = [];
  if (want.cat && !r.categories?.includes(want.cat)) problems.push(`Kategorie ${want.cat} fehlt`);
  if (want.region && !r.regions?.includes(want.region)) problems.push(`Region ${want.region} fehlt`);
  if (want.idea && !r.ideas?.includes(want.idea)) problems.push(`Idee ${want.idea} fehlt`);
  if (want.spots && spots < want.spots) problems.push(`nur ${spots} Spots`);
  if (want.locked && locked < want.locked) problems.push(`nur ${locked} Geheimtipps`);
  if (want.otherSeason && r.otherSeason !== want.otherSeason) problems.push(`kein Hinweis auf ${want.otherSeason}`);
  if (want.eventsLike) {
    const ref = (await search(want.eventsLike, season)).events?.length ?? 0;
    if ((r.events?.length ?? 0) < ref) problems.push(`${r.events?.length ?? 0} Events statt ${ref} wie „${want.eventsLike}“`);
  }
  const line = `${season.padEnd(6)} ${q.padEnd(20)} ${spots} Spots +${locked} | Kat ${JSON.stringify(r.categories ?? [])}`;
  if (problems.length) {
    failed++;
    console.log(`✗ ${line}  → ${problems.join(", ")}`);
  } else console.log(`✓ ${line}`);
}
console.log(failed ? `\n${failed} von ${CASES.length} Wörtern gehen nicht` : `\nalle ${CASES.length} Wörter gehen`);
process.exit(failed ? 1 : 0);
