// Baut public/app/iconshadow.webp: den Schatten des App-Icons als fertiges Bild.
// Grund: filter: drop-shadow() bzw. blur() schneidet Safari am Rahmen des Elements ab, unter den
// runden Ecken blieb ein hartes Quadrat (Anton 10.12.2026). Ein Bild hat dieses Problem nie.
// Werte wie zuvor im CSS: weiter Schatten 0 5 % 7 % rgb(80 12 8 / .32), Kontaktkante 0 1px 1px
// rgb(60 10 5 / .18). Fläche: Icon plus 30 % Rand je Seite (globals.css, .sg-appicon::before).
// Aufruf: node scripts/app/icon-shadow.mjs
import sharp from "sharp";

const S = 500; // Icongrösse im Bild
const PAD = Math.round(S * 0.3);
const W = S + 2 * PAD;

async function layer(dy, sigma, [r, g, b], a) {
  const form = await sharp("public/app/iconform.png").resize(S, S).extractChannel("alpha").raw().toBuffer();
  const canvas = Buffer.alloc(W * W);
  for (let y = 0; y < S; y++) form.copy(canvas, (PAD + dy + y) * W + PAD, y * S, (y + 1) * S);
  const shifted = await sharp(canvas, { raw: { width: W, height: W, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
  if (shifted.length !== W * W) throw new Error("Unerwartete Kanalzahl");
  const out = Buffer.alloc(W * W * 4);
  for (let i = 0; i < W * W; i++) {
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b;
    out[i * 4 + 3] = Math.round(shifted[i] * a);
  }
  return out;
}

const far = await layer(Math.round(S * 0.05), S * 0.035, [80, 12, 8], 0.32);
const near = await layer(Math.round(S / 112), Math.max(0.3, S / 224), [60, 10, 5], 0.18);
// near über far legen (normales Überblenden)
const out = Buffer.alloc(W * W * 4);
for (let i = 0; i < W * W; i++) {
  const an = near[i * 4 + 3] / 255, af = far[i * 4 + 3] / 255;
  const a = an + af * (1 - an);
  for (let c = 0; c < 3; c++) {
    out[i * 4 + c] = a ? Math.round((near[i * 4 + c] * an + far[i * 4 + c] * af * (1 - an)) / a) : 0;
  }
  out[i * 4 + 3] = Math.round(a * 255);
}
await sharp(out, { raw: { width: W, height: W, channels: 4 } })
  .resize(400, 400)
  .webp({ quality: 90, alphaQuality: 100, effort: 6 })
  .toFile("public/app/iconshadow.webp");
console.log("public/app/iconshadow.webp", W, "→ 400 px");
