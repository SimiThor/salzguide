import type { AppPromoConfig } from "./app-promo-config";
import { APP_BAR_DISMISS_KEY, APP_BAR_DISMISS_MS } from "./app-promo";

// Startskript der App-Werbung. Läuft im <head>, bevor der Browser etwas zeichnet, und setzt
// zwei Merkmale am <html>:
//   data-sg-os="ios|android|desktop"  -> CSS blendet Badge, QR-Code oder gar nichts ein
//   data-sg-appbar="on"               -> die Launch-Leiste ist sichtbar
//   data-sg-moments="on"              -> die Hinweise an einzelnen Stellen (AppMoment.tsx)
// So bleiben die Seiten vorberechnet (der Server kennt das Gerät nie), und nichts springt
// nach dem Laden: Was nicht hingehört, war nie zu sehen. Ohne JavaScript bleibt alles aus.
//
// Wann die Leiste NICHT erscheint:
//   · Android (kein Hinweis auf etwas, das man nicht haben kann)
//   · nach dem Enddatum (Datum des Geräts, auf einen Tag genau reicht)
//   · in Safari am iPhone/iPad, wenn Apples eigenes Banner an ist: Sonst stünden zwei
//     Banner übereinander. In Instagram, TikTok, Chrome und Co. zeigt Apple keins, dort
//     bleibt unsere Leiste.
//   · in der Web-App vom Home-Bildschirm: Dort liegt die Kopfleiste unter der Statusleiste
//     (safe-area), die Leiste darüber verdoppelte diesen Streifen. Fürs iPhone gibt es dort
//     weiter die Zeile in der Fusszeile und das Ende der Startseite.
//   · 30 Tage nach dem Wegtippen (localStorage, nur ein Zeitpunkt, erst nach dem Tipp aufs ×)
//
// iPadOS meldet sich als Mac; erkennbar ist es an den Touchpunkten.
// Fremde Browser am iPhone tragen ihr Kürzel im User-Agent, In-App-Browser meist auch.
export function appPromoBootScript(config: AppPromoConfig): string {
  // Beide Werte sind geprüft (isIsoDay, boolean); JSON.stringify schützt zusätzlich.
  const until = JSON.stringify(config.launchUntil ?? "");
  const sab = config.smartBanner ? 1 : 0;
  // Die Hinweise kommen VOR allen Bedingungen der Leiste: Sie hängen nur am Schalter und am
  // Gerät (Android nie), nicht am Enddatum, an Apples Banner oder am × der Leiste.
  const mom = config.moments ? 1 : 0;
  return `(function(d){try{var n=navigator,u=n.userAgent||"";var ios=/iP(hone|od|ad)/.test(u)||(/Macintosh/.test(u)&&n.maxTouchPoints>1);var os=ios?"ios":/Android/i.test(u)?"android":"desktop";d.setAttribute("data-sg-os",os);if(${mom}&&os!=="android")d.setAttribute("data-sg-moments","on");var U=${until};if(!U||os==="android")return;if(n.standalone||(window.matchMedia&&matchMedia("(display-mode: standalone)").matches))return;var t=new Date(),p=function(x){return(x<10?"0":"")+x},day=t.getFullYear()+"-"+p(t.getMonth()+1)+"-"+p(t.getDate());if(day>U)return;if(${sab}&&ios&&/Safari\\//.test(u)&&!/CriOS|FxiOS|EdgiOS|OPiOS|GSA\\/|Instagram|FBA[NV]|musical_ly|Bytedance|Line\\/|Snapchat|Pinterest|LinkedInApp/.test(u))return;var k=+(localStorage.getItem(${JSON.stringify(APP_BAR_DISMISS_KEY)})||0);if(k&&Date.now()-k<${APP_BAR_DISMISS_MS})return;d.setAttribute("data-sg-appbar","on")}catch(e){}})(document.documentElement)`;
}
