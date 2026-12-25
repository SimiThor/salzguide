import { createServiceClient } from "./supabase/service";
import { assertAdminRead } from "./admin-guard";
import { viewerCanSeePro } from "./spots";
import { cleanRouteGeo, cleanRouteVia, chainKeys, reconcileVia, type ViaLeg } from "./tour-route";
import { translationStatus } from "./spot-hash";
import { routing } from "@/i18n/routing";
import { tourModeOf, type TourMode } from "./tour-mode";
import { stopAudioAccess } from "./tour-audio-gate";
import { countVoicedLangs, type VoiceInfo, type VoiceKind } from "./tts-rules";
import type { TourDetail, TourStopView, TourSummary } from "./tour-types";
import { storedNavLine, supabaseNavRouteStore } from "./tour-nav-route";

// Datenschicht für Audio-Touren (POOL-Modell): eine kuratierte Runde besteht aus
// geordneten POOL-PUNKTEN (tour_points) eines Gebiets. Gelesen wird über den
// Service-Client (bypasst RLS -> Teaser/Struktur sichtbar); die AUTORITATIVE
// Gate-Entscheidung fürs Audio passiert hier serverseitig: nur Gratis-Stops oder
// Pro/Admin bekommen eine kurzlebige Signed-URL (privater tour-audio-Bucket).
// tour_point_audio hat KEINEN Public-Read -> harte Barriere gegen Direktzugriff.

const DE = "de";

type TrRow = { lang: string };
function pickTr<T extends TrRow>(rows: T[] | null | undefined, lang: string): T | null {
  const arr = rows ?? [];
  return arr.find((r) => r.lang === lang) ?? arr.find((r) => r.lang === DE) ?? arr[0] ?? null;
}

// Öffentliche Tour-Liste (Kacheln). Nur Struktur/Meta, kein Audio.
export async function getPublishedTours(locale: string): Promise<TourSummary[]> {
  const supabase = createServiceClient();
  // `mode` kommt erst mit Migration 0064. Fehlt sie, darf die Tourenliste nicht
  // ausfallen -> zweiter Versuch ohne die Spalte (Muster wie in getTourDetail).
  const listCols =
    "slug, region, emoji, cover_url, is_pro, free_stops, duration_min, distance_km, sort_order, " +
    "tour_translations(lang, title, subtitle), tour_stops(tour_points(status))";
  const q = (cols: string) =>
    supabase
      .from("tours")
      .select(cols)
      .eq("status", "published")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }); // sort_order ist überall 0 -> ohne Zweitschlüssel wäre die Reihenfolge Postgres-Zufall
  let { data, error } = await q(`${listCols}, mode`);
  if (error) ({ data, error } = await q(listCols));
  if (error || !data) return [];

  return (data as unknown as Record<string, unknown>[]).map((t) => {
    const tr = pickTr(
      t.tour_translations as ({ lang: string; title: string; subtitle: string | null }[]) | null,
      locale,
    );
    // Nur Stops mit veröffentlichtem Punkt zählen (konsistent mit der Detailseite).
    const stopCount = (
      (t.tour_stops as ({ tour_points: { status: string } | null }[]) | null) ?? []
    ).filter((ts) => ts.tour_points?.status === "published").length;
    return {
      slug: t.slug as string,
      region: t.region as string,
      emoji: (t.emoji as string | null) ?? null,
      coverUrl: (t.cover_url as string | null) ?? null,
      title: tr?.title ?? (t.slug as string),
      subtitle: tr?.subtitle ?? null,
      stopCount,
      isPro: Boolean(t.is_pro),
      freeStops: (t.free_stops as number) ?? 0,
      durationMin: (t.duration_min as number | null) ?? null,
      distanceKm: (t.distance_km as number | null) ?? null,
      // Fortbewegungsart aus der DB (0064). Ohne die Spalte (Fallback-Abfrage oben)
      // ist der Wert undefined -> "walk", denn jede bestehende Runde ist eine Geh-Tour.
      mode: tourModeOf(t.mode),
    };
  });
}

// Eine Tour mit allen Stops (Pool-Punkte) + serverseitig gegatetem Audio.
// Web-Fassung: Betrachter und Admin-Prüfung kommen aus den Cookies.
export async function getTourDetail(
  slug: string,
  locale: string,
): Promise<TourDetail | null> {
  const canSeePro = await viewerCanSeePro();
  return getTourDetailFor(slug, locale, canSeePro, async () => {
    // `await import`, weil admin-guard.ts `server-only` ist: Ein fester Import zöge das
    // Modul in jeden Bündel-Graphen, der tours.ts auch nur für einen TYP anfasst, und das
    // endet in HTTP 500 auf jeder Seite.
    const { getAdminUserId } = await import("./admin-guard");
    return Boolean(await getAdminUserId());
  });
}

// Kern von getTourDetail, mit dem Betrachter als Parameter statt aus den Cookies. Die App-API
// (/api/app/v1) entscheidet Pro per Bearer-Token und übergibt `() => false`: Entwurfs-Vorschau
// gibt es über die App nicht. Das Web übergibt die Cookie-Admin-Prüfung. `isAdmin` ist ein
// Callback, damit es LAZY bleibt: Er wird nur gefragt, wenn die veröffentlichte Abfrage nichts
// fand, normaler Verkehr zahlt also keinen Auth-Roundtrip.
export async function getTourDetailFor(
  slug: string,
  locale: string,
  canSeePro: boolean,
  isAdmin: () => Promise<boolean>,
  /** navLine: false, wenn der Aufrufer die Navigationsroute ohnehin selbst lädt (Paket). */
  opts: { navLine?: boolean } = {},
): Promise<TourDetail | null> {
  const supabase = createServiceClient();

  // Start/Ziel und die gesnappte Linie kommen erst mit Migration 0061. Solange sie
  // fehlen, darf die öffentliche Tour-Seite nicht ausfallen -> zweiter Versuch ohne
  // diese Spalten (gleiches Fallback-Muster wie getAreaForEdit in tour-pool.ts).
  const baseCols =
    "id, slug, region, emoji, cover_url, is_pro, free_stops, duration_min, distance_km, " +
    "tour_translations(lang, title, subtitle, description)";
  // Neue Spalten, die es je nach Migrationsstand noch nicht gibt: Route (0061) und
  // Fortbewegungsart (0064). Schlägt die Abfrage deshalb fehl, greift der zweite
  // Versuch mit baseCols allein.
  const routeCols = "start_lat, start_lng, end_lat, end_lng, route_geo, mode";
  // Die Stimme der Runde (0068): Name und Art für die Offenlegung, die ID für die Dateien.
  // Eigene Stufe im Fallback, damit die Seite auch vor der Migration aufgeht.
  const voiceCols = "voice_id, tts_voices(name, kind, person_name)";
  // ENTWURFS-VORSCHAU FÜR ADMINS, und der Grund ist ein Widerspruch in unseren eigenen
  // Regeln: docs/40 verlangt, dass eine Runde einmal wirklich abgefahren wird, BEVOR sie
  // veröffentlicht wird. Die Fahrseite lieferte aber nur veröffentlichte Runden aus. Man
  // musste also veröffentlichen, um prüfen zu dürfen, ob man veröffentlichen darf.
  //
  // Die Reihenfolge ist Absicht: Zuerst die normale Abfrage MIT Status-Filter. Nur wenn die
  // nichts findet, wird überhaupt gefragt, ob hier ein Admin sitzt. Normaler Verkehr zahlt
  // damit keinen zusätzlichen Auth-Aufruf, und eine unbekannte Adresse kostet einen billigen.
  const holen = async (cols: string, nurVeroeffentlicht: boolean) => {
    let q = supabase.from("tours").select(cols).eq("slug", slug);
    if (nurVeroeffentlicht) q = q.eq("status", "published");
    const r = await q.maybeSingle();
    return { data: (r.data as unknown as Record<string, unknown> | null) ?? null, error: r.error };
  };

  const versuche = async (nurVeroeffentlicht: boolean) => {
    // Wegpunkte ohne Geschichte (0071) als eigene oberste Stufe: In einer bestehenden
    // Stufe liesse die fehlende Spalte vor der Migration Route UND Stimme mit scheitern.
    const mitVia = await holen(`${baseCols}, ${routeCols}, ${voiceCols}, route_via`, nurVeroeffentlicht);
    if (!mitVia.error) return mitVia.data;
    const mitStimme = await holen(`${baseCols}, ${routeCols}, ${voiceCols}`, nurVeroeffentlicht);
    if (!mitStimme.error) return mitStimme.data;
    const mitRoute = await holen(`${baseCols}, ${routeCols}`, nurVeroeffentlicht);
    if (!mitRoute.error) return mitRoute.data;
    return (await holen(baseCols, nurVeroeffentlicht)).data;
  };

  let tour = await versuche(true);
  let istEntwurf = false;
  if (!tour) {
    if (await isAdmin()) {
      tour = await versuche(false);
      istEntwurf = Boolean(tour);
    }
  }
  if (!tour) return null;

  const tt = tour;
  const tr = pickTr(
    tt.tour_translations as
      | ({ lang: string; title: string; subtitle: string | null; description: string | null }[])
      | null,
    locale,
  );

  // Stops = geordnete Pool-Punkte (Titel/Geo/Emoji).
  const { data: stopRows } = await supabase
    .from("tour_stops")
    .select(
      "sort_order, tour_points(id, status, lat, lng, emoji, image_url, " +
        "tour_areas(status), tour_point_translations(lang, title))",
    )
    .eq("tour_id", tt.id as string)
    .order("sort_order", { ascending: true });

  // Nur Stops mit veröffentlichtem Punkt UND veröffentlichtem Gebiet (kein Draft-Leak).
  const rows = ((stopRows as Record<string, unknown>[] | null) ?? []).filter((r) => {
    const p = r.tour_points as Record<string, unknown> | null;
    const area = p?.tour_areas as { status?: string } | null;
    return p != null && p.status === "published" && area?.status === "published";
  });

  // Audio je Punkt aus tour_point_audio (RLS-dicht -> hier via Service-Client).
  const pointIds = rows
    .map((r) => (r.tour_points as Record<string, unknown> | null)?.id as string | undefined)
    .filter((v): v is string => Boolean(v));
  const audioByPoint = new Map<
    string,
    {
      url: string | null;
      text: string | null;
      dur: number | null;
      teaserUrl: string | null;
      teaserSec: number | null;
    }
  >();
  const tourVoiceId = typeof tt.voice_id === "string" ? tt.voice_id : null;
  if (pointIds.length) {
    // Text und Dauer je Sprache aus tour_point_audio; die DATEIEN seit 0068 aus
    // tour_point_voice_files, und zwar NUR die der Runden-Stimme: Fehlt eine Sprache, fällt
    // sie unten auf die deutsche Datei DERSELBEN Stimme zurück, nie auf eine fremde. Vor der
    // Migration (kein voice_id) gelten noch die Pfadspalten der Textzeile.
    const audioRows = await loadStopAudio(supabase, pointIds, tourVoiceId);
    const grouped = new Map<string, Record<string, unknown>[]>();
    for (const a of audioRows) {
      const pid = a.point_id as string;
      const list = grouped.get(pid) ?? [];
      list.push(a);
      grouped.set(pid, list);
    }
    for (const [pid, list] of grouped) {
      // Sprache des Nutzers bevorzugen – ABER nur, wenn sie wirklich VERTONT ist (audio_url).
      // Sonst deutsche Vertonung (Text + Stimme als Paar). Verhindert Stille, wenn eine Sprache
      // zwar übersetzt, aber noch nicht vertont wurde. Reine Text-Zeilen sind nur letzte Wahl.
      const voiced = (l: string) => list.find((x) => x.lang === l && Boolean(x.audio_url));
      const a =
        voiced(locale) ??
        voiced(DE) ??
        list.find((x) => x.lang === locale) ??
        list.find((x) => x.lang === DE) ??
        list[0];
      audioByPoint.set(pid, {
        url: (a?.audio_url as string | null) ?? null,
        text: (a?.audio_text as string | null) ?? null,
        dur: (a?.duration_sec as number | null) ?? null,
        teaserUrl: (a?.teaser_url as string | null) ?? null,
        teaserSec: (a?.teaser_sec as number | null) ?? null,
      });
    }
  }

  const isPro = Boolean(tt.is_pro);
  const freeStops = (tt.free_stops as number) ?? 0;

  const prelim = rows.map((r, i) => {
    const point = (r.tour_points as Record<string, unknown>) ?? {};
    const st = pickTr(
      point.tour_point_translations as ({ lang: string; title: string }[]) | null,
      locale,
    );
    const audio = audioByPoint.get(point.id as string) ?? {
      url: null,
      text: null,
      dur: null,
      teaserUrl: null,
      teaserSec: null,
    };
    // Gating: bei Pro-Tour sind die ersten `freeStops` Stops gratis; Rest nur mit Pro.
    const locked = isPro && i >= freeStops && !canSeePro;
    return { point, st, audio, locked, order: i + 1 };
  });

  // Signed-URLs aus dem privaten tour-audio-Bucket, und die Aufteilung ist das Gate:
  //
  //   offener Stopp   -> die VOLLDATEI wird signiert, die Kostprobe braucht er nicht
  //   gesperrter Stopp -> NUR die Kostprobe, niemals die Volldatei
  //
  // Deshalb ist die Kostprobe ein eigenes Objekt und kein Abschnitt der Volldatei: Wer die
  // Volldatei ausliefert und nach 20 Sekunden stoppt, hat kein Gate gebaut, sondern eine
  // Bitte. Ein Blick in die Netzwerkspur, und die ganze Geschichte liegt da.
  const signed = new Map<string, string>();
  const toSign = [
    ...new Set(
      prelim
        .map(
          (p) =>
            stopAudioAccess({
              locked: p.locked,
              audioUrl: p.audio.url,
              teaserUrl: p.audio.teaserUrl,
            }).signPath,
        )
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  if (toSign.length) {
    const { data: signedList } = await supabase.storage
      .from("tour-audio")
      .createSignedUrls(toSign, 60 * 60 * 2);
    for (const s of signedList ?? []) {
      if (!s.error && s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
    }
  }

  const stops: TourStopView[] = prelim.map((p) => {
    const point = p.point;
    return {
      // spotSlug trägt hier die Punkt-ID (eindeutiger Key für Karte/Player).
      spotSlug: point.id as string,
      order: p.order,
      title: p.st?.title ?? "",
      shortDesc: null,
      emoji: (point.emoji as string | null) ?? null,
      // Titel, Bild und Position sind bei Touren bewusst ÖFFENTLICHE Teaser – nur
      // Audio-Text und MP3 sind die Pro-Ware (Migration 0029, Entscheidung 2026-07-10).
      // Anders als bei Geheimtipp-Spots wird hier also NICHT geblankt: Wer die Runde
      // kaufen soll, muss vorher sehen, wohin sie führt.
      imageUrl: (point.image_url as string | null) ?? null,
      lat: (point.lat as number | null) ?? null,
      lng: (point.lng as number | null) ?? null,
      locked: p.locked,
      audioUrl: p.locked || !p.audio.url ? null : (signed.get(p.audio.url) ?? null),
      audioText: p.locked ? null : p.audio.text,
      durationSec: p.locked ? null : p.audio.dur,
      // Die Kostprobe gibt es NUR am gesperrten Stopp. An einem offenen waere sie sinnlos
      // und wuerde die Oberflaeche nur vor die Wahl zwischen zwei Play-Knoepfen stellen.
      teaserUrl:
        p.locked && p.audio.teaserUrl ? (signed.get(p.audio.teaserUrl) ?? null) : null,
      teaserSec: p.locked ? p.audio.teaserSec : null,
    };
  });

  const detail: TourDetail = {
    slug: tt.slug as string,
    region: tt.region as string,
    emoji: (tt.emoji as string | null) ?? null,
    coverUrl: (tt.cover_url as string | null) ?? null,
    title: tr?.title ?? (tt.slug as string),
    subtitle: tr?.subtitle ?? null,
    description: tr?.description ?? null,
    stopCount: stops.length,
    isPro,
    freeStops,
    durationMin: (tt.duration_min as number | null) ?? null,
    distanceKm: (tt.distance_km as number | null) ?? null,
    // Fortbewegungsart aus der DB (0064). Sie entscheidet, ob
    // /touren/[slug]/navigation überhaupt ausgeliefert wird (docs/40).
    mode: tourModeOf(tt.mode),
    // Nur gesetzt, wenn ein Admin gerade einen Entwurf ansieht. Die Oberfläche zeigt es an,
    // damit niemand einen Entwurf für die veröffentlichte Runde hält.
    isDraftPreview: istEntwurf,
    voice: voiceInfoFromEmbed(tt.tts_voices),
    stops,
    canSeePro,
    // Gesnappte Geh-Route + Start/Ziel (Migration 0061). Fehlen sie, zeichnet die
    // Karte wie bisher die Linie über die Stationen (TourView).
    routeGeo: cleanRouteGeo(tt.route_geo),
    start: coordOf(tt.start_lat, tt.start_lng),
    end: coordOf(tt.end_lat, tt.end_lng),
    // Wegpunkte (0071) an die VEROEFFENTLICHTE Kette angepasst: Abschnitte an einem
    // Entwurfs-Punkt werden zusammengeklebt, und keine Entwurfs-ID verlaesst den Server.
    routeVia: reconcileVia(
      cleanRouteVia(tt.route_via),
      chainKeys(
        coordOf(tt.start_lat, tt.start_lng),
        coordOf(tt.end_lat, tt.end_lng),
        stops.map((s) => s.spotSlug),
      ),
    ).legs,
  };

  // Gezeichnet wird die Linie, die die Navigation fährt (tour_nav_routes), sobald es sie zur
  // veröffentlichten Kette gibt; sonst route_geo aus dem Editor. Die Länge bleibt die aus dem
  // Editor (tours.distance_km), damit Liste und Tour-Seite dieselbe Zahl nennen.
  if (opts.navLine !== false) {
    const line = await storedNavLine(supabaseNavRouteStore(supabase), tt.id as string, detail);
    if (line) detail.routeGeo = line;
  }
  return detail;
}

// Ein Koordinatenpaar aus zwei Spalten – nur wenn BEIDE gesetzt sind.
function coordOf(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)
    ? { lat, lng }
    : null;
}

/** Name und Art der Stimme aus dem eingebetteten tts_voices-Objekt, nie die ID. */
export function voiceInfoFromEmbed(v: unknown): VoiceInfo | null {
  const r = (Array.isArray(v) ? v[0] : v) as Record<string, unknown> | null | undefined;
  if (!r || typeof r.name !== "string") return null;
  const kind = (["synthetic", "cloned", "human"] as const).includes(r.kind as VoiceKind)
    ? (r.kind as VoiceKind)
    : "synthetic";
  return { name: r.name, kind, personName: (r.person_name as string | null) ?? null };
}

/**
 * Audio je Punkt und Sprache für den Player: Text + Dauer aus tour_point_audio, Dateien aus
 * tour_point_voice_files für GENAU EINE Stimme. Ohne Stimme (vor Migration 0068) die alten
 * Pfadspalten der Textzeile. Rückgabe in der Form, die die Auswahl-Schleife erwartet.
 */
export async function loadStopAudio(
  supabase: ReturnType<typeof createServiceClient>,
  pointIds: string[],
  voiceId: string | null,
): Promise<Record<string, unknown>[]> {
  const textCols = "point_id, lang, audio_text, duration_sec, teaser_sec";
  const { data: texts, error } = await supabase.from("tour_point_audio").select(textCols).in("point_id", pointIds);
  if (error) {
    // Vor Migration 0065 gab es teaser_sec nicht; die Seite darf deshalb nicht ausfallen.
    const plain = await supabase.from("tour_point_audio").select("point_id, lang, audio_text, duration_sec").in("point_id", pointIds);
    return (plain.data as Record<string, unknown>[] | null) ?? [];
  }
  const rows = (texts as Record<string, unknown>[] | null) ?? [];
  if (!voiceId) {
    const legacy = await supabase
      .from("tour_point_audio")
      .select("point_id, lang, audio_url, teaser_url")
      .in("point_id", pointIds);
    const byKey = new Map(
      ((legacy.data as Record<string, unknown>[] | null) ?? []).map((r) => [`${r.point_id}|${r.lang}`, r]),
    );
    return rows.map((r) => ({ ...r, ...(byKey.get(`${r.point_id}|${r.lang}`) ?? {}) }));
  }
  const { data: files } = await supabase
    .from("tour_point_voice_files")
    .select("point_id, lang, audio_url, teaser_url")
    .in("point_id", pointIds)
    .eq("voice_id", voiceId);
  const byKey = new Map(
    ((files as Record<string, unknown>[] | null) ?? []).map((r) => [`${r.point_id}|${r.lang}`, r]),
  );
  return rows.map((r) => {
    const f = byKey.get(`${r.point_id}|${r.lang}`);
    return { ...r, audio_url: f?.audio_url ?? null, teaser_url: f?.teaser_url ?? null };
  });
}

// Veröffentlichte Gebiete (für den KI-Runden-Builder / Gebiets-Auswahl).
export type PublicArea = {
  id: string;
  name: string;
  startLat: number | null;
  startLng: number | null;
};

export async function getPublishedAreas(locale: string): Promise<PublicArea[]> {
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("tour_areas")
    .select("id, start_lat, start_lng, tour_area_translations(lang, name)")
    .eq("status", "published")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true }); // sort_order ist überall 0 -> ohne Zweitschlüssel wäre die Reihenfolge Postgres-Zufall
  return ((data as unknown as Record<string, unknown>[]) ?? []).map((a) => {
    const trs = (a.tour_area_translations as { lang: string; name: string }[] | null) ?? [];
    const tr = trs.find((r) => r.lang === locale) ?? trs.find((r) => r.lang === "de") ?? trs[0];
    return {
      id: a.id as string,
      name: tr?.name ?? "",
      startLat: (a.start_lat as number | null) ?? null,
      startLng: (a.start_lng as number | null) ?? null,
    };
  });
}

// ── Admin-Lesehilfen (nur hinter dem Admin-Rollen-Guard aufgerufen) ──────────
export type AdminTourRow = {
  id: string;
  slug: string;
  region: string;
  status: "draft" | "published";
  isPro: boolean;
  stopCount: number;
  title: string;
  // Übersetzungs-Status wie in der Punkte-Liste: wie viele Zielsprachen sind da und
  // stammen aus dem aktuellen deutschen Stand.
  trPresent: number;
  trTotal: number;
  trComplete: boolean;
};

export async function getToursAdmin(): Promise<AdminTourRow[]> {
  await assertAdminRead();
  const supabase = createServiceClient();
  const targets = routing.locales.filter((l) => l !== DE);
  const cols = "id, slug, region, status, is_pro, tour_stops(id)";
  // source_hash gibt es erst ab Migration 0060 -> mit Fallback abfragen.
  const withHash = await supabase
    .from("tours")
    .select(`${cols}, tour_translations(lang, title, source_hash)`)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true }); // sort_order ist überall 0 -> ohne Zweitschlüssel wäre die Reihenfolge Postgres-Zufall
  let rows = withHash.error
    ? null
    : ((withHash.data as unknown as Record<string, unknown>[] | null) ?? null);
  if (withHash.error) {
    const plain = await supabase
      .from("tours")
      .select(`${cols}, tour_translations(lang, title)`)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    rows = (plain.data as unknown as Record<string, unknown>[] | null) ?? null;
  }
  return (rows ?? []).map((t) => {
    const trs =
      (t.tour_translations as
        | { lang: string; title: string; source_hash?: string | null }[]
        | null) ?? [];
    const tr = trs.find((r) => r.lang === DE) ?? trs[0];
    const st = translationStatus(trs, targets);
    return {
      id: t.id as string,
      slug: t.slug as string,
      region: t.region as string,
      status: t.status as "draft" | "published",
      isPro: Boolean(t.is_pro),
      stopCount: ((t.tour_stops as unknown[] | null) ?? []).length,
      title: tr?.title ?? (t.slug as string),
      trPresent: st.present,
      trTotal: st.total,
      trComplete: st.state === "complete",
    };
  });
}

export type TourEditStop = {
  pointId: string;
  title: string;
  /** Stimme -> Zahl der Sprachen mit Volldatei (für die Chips im Runden-Editor). */
  voicedLangs: Record<string, number>;
};

export type TourTextData = { title: string; subtitle: string; description: string };

export type TourEditData = {
  id: string;
  areaId: string | null;
  emoji: string;
  coverUrl: string | null;
  isPro: boolean;
  freeStops: number;
  status: "draft" | "published";
  mode: TourMode;
  // Die Stimme der Runde (0068). null nur vor der Migration; das Formular nimmt dann den Standard.
  voiceId: string | null;
  durationMin: number | null;
  distanceKm: number | null;
  de: TourTextData;
  // Alle weiteren Sprachen wie bei Punkten/Gebieten: eine Zeile je Sprache, Deutsch
  // bleibt die Quelle. translationsSourceHash = Stand, aus dem übersetzt wurde.
  translations: Record<string, TourTextData>;
  translationsSourceHash?: string;
  startLat: number | null;
  startLng: number | null;
  endLat: number | null;
  endLng: number | null;
  routeGeo: [number, number][] | null;
  routeHash: string | null;
  /** Wegpunkte ohne Geschichte je Abschnitt (0071), roh; das Formular passt sie an seine Kette an. */
  routeVia: ViaLeg[];
  stops: TourEditStop[];
};

export async function getTourForEdit(id: string): Promise<TourEditData | null> {
  await assertAdminRead();
  const supabase = createServiceClient();
  // source_hash (0060) und die Route-Spalten (0061) mit Fallback abfragen, damit das
  // Admin-Formular auch vor den Migrationen aufgeht (Muster: getAreaForEdit).
  const baseCols =
    "id, area_id, emoji, cover_url, is_pro, free_stops, status, duration_min, distance_km";
  const extCols = `${baseCols}, start_lat, start_lng, end_lat, end_lng, route_geo, route_hash, mode, ` +
    "tour_translations(lang, title, subtitle, description, source_hash)";
  // voice_id kommt mit 0068, route_via mit 0071; je eine eigene Stufe, damit das Formular
  // auch vor den Migrationen aufgeht.
  let full = await supabase.from("tours").select(`${extCols}, voice_id, route_via`).eq("id", id).maybeSingle();
  if (full.error) full = await supabase.from("tours").select(`${extCols}, voice_id`).eq("id", id).maybeSingle();
  if (full.error) full = await supabase.from("tours").select(extCols).eq("id", id).maybeSingle();
  let tour: Record<string, unknown> | null = full.error
    ? null
    : ((full.data as unknown as Record<string, unknown> | null) ?? null);
  if (full.error) {
    const plain = await supabase
      .from("tours")
      .select(`${baseCols}, tour_translations(lang, title, subtitle, description)`)
      .eq("id", id)
      .maybeSingle();
    tour = (plain.data as unknown as Record<string, unknown> | null) ?? null;
  }
  if (!tour) return null;
  const tt = tour;
  const trs =
    (tt.tour_translations as
      | {
          lang: string;
          title: string;
          subtitle: string | null;
          description: string | null;
          source_hash?: string | null;
        }[]
      | null) ?? [];
  const build = (lang: string): TourTextData => {
    const r = trs.find((x) => x.lang === lang);
    return {
      title: r?.title ?? "",
      subtitle: r?.subtitle ?? "",
      description: r?.description ?? "",
    };
  };
  const translations: Record<string, TourTextData> = {};
  for (const l of routing.locales) {
    if (l === DE) continue;
    if (trs.some((r) => r.lang === l)) translations[l] = build(l);
  }
  // Die Marke steht auf den ZIEL-Zeilen (saveTour stempelt sie), nicht auf der
  // DE-Zeile, die jeder Save auf aktuell setzt – wie bei Punkten und Gebieten.
  const deHash = trs.find((r) => r.lang !== DE && r.source_hash)?.source_hash ?? undefined;

  const stopSel = (files: boolean) =>
    supabase
      .from("tour_stops")
      .select(
        "point_id, sort_order, tour_points(id, tour_point_translations(lang, title)" +
          (files ? ", tour_point_voice_files(lang, voice_id, audio_url))" : ")"),
      )
      .eq("tour_id", id)
      .order("sort_order", { ascending: true });
  // Die Datei-Zeilen (0068) für die Stimmen-Chips; ohne die Tabelle ohne Chips.
  let stopRes = await stopSel(true);
  if (stopRes.error) stopRes = await stopSel(false);
  const rows = (stopRes.data as unknown as Record<string, unknown>[] | null) ?? [];

  const stops: TourEditStop[] = rows.map((r) => {
    const point = (r.tour_points as Record<string, unknown>) ?? {};
    const strs = (point.tour_point_translations as { lang: string; title: string }[] | null) ?? [];
    const title =
      strs.find((x) => x.lang === "de")?.title ?? strs[0]?.title ?? "(ohne Titel)";
    return {
      pointId: r.point_id as string,
      title,
      voicedLangs: countVoicedLangs(
        point.tour_point_voice_files as { lang: string; voice_id: string; audio_url: string | null }[] | null,
      ),
    };
  });

  return {
    id: tt.id as string,
    areaId: (tt.area_id as string | null) ?? null,
    emoji: (tt.emoji as string | null) ?? "",
    coverUrl: (tt.cover_url as string | null) ?? null,
    isPro: Boolean(tt.is_pro),
    freeStops: (tt.free_stops as number) ?? 0,
    status: (tt.status as "draft" | "published") ?? "draft",
    mode: tourModeOf(tt.mode),
    voiceId: (tt.voice_id as string | null) ?? null,
    durationMin: (tt.duration_min as number | null) ?? null,
    distanceKm: (tt.distance_km as number | null) ?? null,
    de: build(DE),
    translations,
    translationsSourceHash: deHash ?? undefined,
    startLat: (tt.start_lat as number | null) ?? null,
    startLng: (tt.start_lng as number | null) ?? null,
    endLat: (tt.end_lat as number | null) ?? null,
    endLng: (tt.end_lng as number | null) ?? null,
    routeGeo: cleanRouteGeo(tt.route_geo),
    routeHash: (tt.route_hash as string | null) ?? null,
    routeVia: cleanRouteVia(tt.route_via),
    stops,
  };
}
