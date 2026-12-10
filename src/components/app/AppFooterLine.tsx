"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import AppIcon from "./AppIcon";
import { appStoreUrl, trackAppPromo } from "@/lib/app-promo";

// Eine leise Zeile in der Fusszeile: Icon und „SalzGuide fürs iPhone". Am iPhone in den
// App Store, am Computer auf /iphone (QR-Code). Kein Badge: Die Fusszeile ist Fussnote, und
// Apple erlaubt ein Badge je Bildschirm, das gehört den Stellen mit Anlass.
export default function AppFooterLine() {
  const t = useTranslations("AppPromo");
  const locale = useLocale();
  const cls =
    "mt-5 inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-[13px] font-medium text-ink/80 transition-colors hover:text-ink active:bg-black/5";
  const inner = (
    <>
      <AppIcon size={22} />
      {t("footer")}
    </>
  );
  return (
    <div className="sg-app-promo">
      <a
        href={appStoreUrl("footer")}
        onClick={() => trackAppPromo("click", "footer", locale)}
        className={`sg-only-ios ${cls}`}
      >
        {inner}
      </a>
      <Link
        href="/iphone"
        onClick={() => trackAppPromo("click", "footer", locale)}
        className={`sg-only-desktop ${cls}`}
      >
        {inner}
      </Link>
    </div>
  );
}
