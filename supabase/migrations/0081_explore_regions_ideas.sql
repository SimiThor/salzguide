-- 0081: Entdecken neu, Datenteil (Etappe 2). Regionen ("Wohin geht's?"), die Zuordnung Ort -> Region und
-- die Ideen-Reihen ("Für deinen ersten Besuch", "Ideen für heute"). Nur Daten und Rechte, noch kein Code liest sie;
-- der alte Code läuft unverändert weiter.
--
-- Rechte: wie push_news (0080). RLS an, anon und authenticated bekommen GAR NICHTS, gelesen wird nur über den
-- Service-Schlüssel am Server (Cache je Sprache und Pro-Stufe). Dazu die restriktiven no_anonymous-Policies aus 0078,
-- damit eine spätere Schreib-Policy anonyme Gäste nicht versehentlich hereinlässt.
--
-- Warum eine Ort-Zuordnung statt einer Region-Spalte am Spot: spots.area ist schon gepflegt (175 Werte aus
-- facts-i18n.json, AREA_GROUPS). EINE Quelle für die Geografie; ein neuer Spot landet ohne Zusatzschritt in seiner Region.
-- Orte ohne Zuordnung meldet scripts/explore-check.ts.
--
-- Titelbilder: Verweis auf einen Spot. Der Server nimmt das Foto NUR, wenn der Spot frei ist; zeigt der Verweis auf
-- einen Pro-Spot, nimmt er den ersten freien Spot der Region (sonst ginge ein Pro-Foto unscharf-frei an alle).
--
-- Reihenfolge: jederzeit vor dem Merge einspielen; danach 0082.

-- ── Regionen ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.explore_regions (
  key            text primary key check (key ~ '^[a-z][a-z0-9-]{1,30}$'),
  sort_order     smallint not null default 0,
  -- Fahrzeit ab Salzburg Stadt in Minuten, von Hand gepflegt (kein Routing). NULL = die Stadt selbst.
  drive_minutes  smallint check (drive_minutes is null or drive_minutes between 1 and 600),
  cover_summer   uuid references public.spots (id) on delete set null,
  cover_winter   uuid references public.spots (id) on delete set null,
  -- Die Region erscheint erst, wenn sie in der Saison so viele Spots hat (frei + gesperrt). 2 auf Antons Wunsch
  -- (14.12.2026): im Winter haben Salzkammergut und Pinzgau nur je 2; dort sollen Spots dazukommen.
  min_spots      smallint not null default 2 check (min_spots between 1 and 50),
  is_active      boolean not null default true,
  -- { "de": { "name": …, "line": … }, "en": { … }, … }. Deutsch ist Pflicht (Rückfall). coalesce: fehlt 'de',
  -- wäre der Vergleich NULL, und NULL lässt einen check durch.
  texts          jsonb not null check (jsonb_typeof(texts) = 'object'
                                       and coalesce(jsonb_typeof(texts -> 'de' -> 'name') = 'string'
                                                    and char_length(texts -> 'de' ->> 'name') between 1 and 40, false)
                                       and coalesce(char_length(coalesce(texts -> 'de' ->> 'line', '')) <= 80, false)),
  updated_at     timestamptz not null default now()
);

create table if not exists public.explore_area_regions (
  area        text primary key check (char_length(area) between 1 and 80),
  region_key  text not null references public.explore_regions (key) on update cascade on delete cascade
);

-- ── Ideen ────────────────────────────────────────────────────────────────────────────────
-- placement 'first_visit' = die Reihe "Für deinen ersten Besuch" (höchstens eine aktive), 'ideas' = eine Kachel
-- in "Ideen für heute". kind 'spots' zeigt die Spots aus explore_idea_spots, 'tours' die Audio-Touren, 'events'
-- die Events der nächsten Tage.
create table if not exists public.explore_ideas (
  key               text primary key check (key ~ '^[a-z][a-z0-9-]{1,30}$'),
  placement         text not null default 'ideas' check (placement in ('ideas', 'first_visit')),
  kind              text not null default 'spots' check (kind in ('spots', 'tours', 'events')),
  seasons           text[] not null default '{summer,winter}'
                    check (cardinality(seasons) between 1 and 2 and seasons <@ array['summer', 'winter']),
  sort_order        smallint not null default 0,
  cover_spot        uuid references public.spots (id) on delete set null,
  -- Grobe Merkmale, über die gesperrte Geheimtipps als Anzahl zählen ("+4 Geheimtipps passen dazu"). Nie Titel.
  match_categories  text[] not null default '{}',
  is_active         boolean not null default true,
  texts             jsonb not null check (jsonb_typeof(texts) = 'object'
                                          and coalesce(jsonb_typeof(texts -> 'de' -> 'title') = 'string'
                                                       and char_length(texts -> 'de' ->> 'title') between 1 and 40, false)
                                          and coalesce(char_length(coalesce(texts -> 'de' ->> 'line', '')) <= 80, false)),
  updated_at        timestamptz not null default now()
);

create unique index if not exists explore_ideas_one_first_visit
  on public.explore_ideas (placement) where placement = 'first_visit' and is_active;

create table if not exists public.explore_idea_spots (
  idea_key    text not null references public.explore_ideas (key) on update cascade on delete cascade,
  spot_id     uuid not null references public.spots (id) on delete cascade,
  sort_order  smallint not null default 0,
  primary key (idea_key, spot_id)
);

create index if not exists explore_idea_spots_spot_idx on public.explore_idea_spots (spot_id);

-- ── Rechte ───────────────────────────────────────────────────────────────────────────────
do $block$
declare t text;
begin
  foreach t in array array['explore_regions', 'explore_area_regions', 'explore_ideas', 'explore_idea_spots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists "no_anonymous_insert" on public.%I', t);
    execute format('drop policy if exists "no_anonymous_update" on public.%I', t);
    execute format('drop policy if exists "no_anonymous_delete" on public.%I', t);
    execute format('create policy "no_anonymous_insert" on public.%I as restrictive for insert to authenticated with check (not public.jwt_is_anonymous())', t);
    execute format('create policy "no_anonymous_update" on public.%I as restrictive for update to authenticated using (not public.jwt_is_anonymous()) with check (not public.jwt_is_anonymous())', t);
    execute format('create policy "no_anonymous_delete" on public.%I as restrictive for delete to authenticated using (not public.jwt_is_anonymous())', t);
  end loop;
end
$block$;

-- ── Startwerte ───────────────────────────────────────────────────────────────────────────
-- Fahrzeiten sind Richtwerte (Auto, ohne Stau) und in der Datenbank jederzeit änderbar. Texte: Deutsch und Englisch;
-- die übrigen Sprachen kommen mit der Übersetzung (Rückfall bis dahin: Englisch, dann Deutsch).
insert into public.explore_regions (key, sort_order, drive_minutes, texts) values
  ('stadt',         10, null, '{"de":{"name":"Stadt Salzburg","line":"Altstadt, Hausberge und der Almkanal"},"en":{"name":"Salzburg City","line":"Old town, house mountains and the Almkanal"}}'),
  ('salzkammergut', 20, 30,   '{"de":{"name":"Salzkammergut & Seen","line":"Seen, Almen und der Schafberg"},"en":{"name":"Salzkammergut & Lakes","line":"Lakes, alpine pastures and the Schafberg"}}'),
  ('tennengau',     30, 40,   '{"de":{"name":"Tennengau & Werfen","line":"Klammen, Burgen und der Hochkönig"},"en":{"name":"Tennengau & Werfen","line":"Gorges, castles and the Hochkönig"}}'),
  ('pongau',        40, 70,   '{"de":{"name":"Gastein & Pongau","line":"Thermen, Wasserfall und hohe Berge"},"en":{"name":"Gastein & Pongau","line":"Thermal spas, a waterfall and high peaks"}}'),
  ('pinzgau',       50, 75,   '{"de":{"name":"Zell am See & Pinzgau","line":"Glockner, Wasserfälle und Bergseen"},"en":{"name":"Zell am See & Pinzgau","line":"Grossglockner, waterfalls and mountain lakes"}}'),
  ('lungau',        60, 90,   '{"de":{"name":"Lungau","line":"Ruhige Täler im Süden"},"en":{"name":"Lungau","line":"Quiet valleys in the south"}}')
on conflict (key) do nothing;

update public.explore_regions r set cover_summer = s.id
  from public.spots s where s.is_pro = false and s.slug = case r.key
    when 'stadt' then 'festung-hohensalzburg' when 'salzkammergut' then 'fuschlsee-steg'
    when 'tennengau' then 'hochkeil-spiegelsee' when 'pongau' then 'bad-gastein'
    when 'pinzgau' then 'grosglockner-hochalpenstrase' end
  and r.cover_summer is null;
update public.explore_regions r set cover_winter = s.id
  from public.spots s where s.is_pro = false and s.slug = case r.key
    when 'stadt' then 'festung-hohensalzburg' when 'salzkammergut' then 'fuschlsee-steg'
    when 'tennengau' then 'burg-hohenwerfen' when 'pongau' then 'stubnerkogel'
    when 'pinzgau' then 'schmittenhohe' end
  and r.cover_winter is null;

-- Alle Orte aus facts-i18n.json (AREA_GROUPS). Neue Orte dort ergänzen UND hier per Admin/SQL zuordnen.
-- Nur öffentlich bekannte Ortsnamen eintragen: Die Suche meldet, welche Region ein Ortswort trifft. Ein Ort, den es
-- nur bei einem Geheimtipp gibt, wäre darüber als vorhanden erkennbar.
insert into public.explore_area_regions (area, region_key) values
  ('Biosphärenpark Lungau', 'lungau'),
  ('Katschberg', 'lungau'),
  ('Lungau', 'lungau'),
  ('Mariapfarr', 'lungau'),
  ('Mauterndorf', 'lungau'),
  ('Muhr', 'lungau'),
  ('Prebersee', 'lungau'),
  ('Ramingstein', 'lungau'),
  ('St. Margarethen im Lungau', 'lungau'),
  ('St. Michael im Lungau', 'lungau'),
  ('Tamsweg', 'lungau'),
  ('Tweng', 'lungau'),
  ('Unternberg', 'lungau'),
  ('Zederhaus', 'lungau'),
  ('Bramberg am Wildkogel', 'pinzgau'),
  ('Bruck an der Großglocknerstraße', 'pinzgau'),
  ('Ferienregion Nationalpark Hohe Tauern', 'pinzgau'),
  ('Fusch an der Großglocknerstraße', 'pinzgau'),
  ('Großglockner Hochalpenstraße', 'pinzgau'),
  ('Hollersbach im Pinzgau', 'pinzgau'),
  ('Kaprun', 'pinzgau'),
  ('Krimml', 'pinzgau'),
  ('Lend', 'pinzgau'),
  ('Leogang', 'pinzgau'),
  ('Lofer', 'pinzgau'),
  ('Maishofen', 'pinzgau'),
  ('Maria Alm am Steinernen Meer', 'pinzgau'),
  ('Mittersill', 'pinzgau'),
  ('Neukirchen am Großvenediger', 'pinzgau'),
  ('Niedernsill', 'pinzgau'),
  ('Oberpinzgau', 'pinzgau'),
  ('Piesendorf', 'pinzgau'),
  ('Pinzgau', 'pinzgau'),
  ('Rauris', 'pinzgau'),
  ('Raurisertal', 'pinzgau'),
  ('Ritzensee', 'pinzgau'),
  ('Saalbach-Hinterglemm', 'pinzgau'),
  ('Saalfelden Leogang', 'pinzgau'),
  ('Saalfelden am Steinernen Meer', 'pinzgau'),
  ('Salzburger Saalachtal', 'pinzgau'),
  ('St. Martin bei Lofer', 'pinzgau'),
  ('Taxenbach', 'pinzgau'),
  ('Unken', 'pinzgau'),
  ('Uttendorf', 'pinzgau'),
  ('Viehhofen', 'pinzgau'),
  ('Wald im Pinzgau', 'pinzgau'),
  ('Weißbach bei Lofer', 'pinzgau'),
  ('Wildkogel-Arena', 'pinzgau'),
  ('Zell am See', 'pinzgau'),
  ('Zell am See-Kaprun', 'pinzgau'),
  ('Zeller See', 'pinzgau'),
  ('Altenmarkt im Pongau', 'pongau'),
  ('Bad Gastein', 'pongau'),
  ('Bad Hofgastein', 'pongau'),
  ('Dorfgastein', 'pongau'),
  ('Eben im Pongau', 'pongau'),
  ('Filzmoos', 'pongau'),
  ('Flachau', 'pongau'),
  ('Forstau', 'pongau'),
  ('Gasteinertal', 'pongau'),
  ('Goldegg im Pongau', 'pongau'),
  ('Goldegger See', 'pongau'),
  ('Großarl', 'pongau'),
  ('Großarltal', 'pongau'),
  ('Hüttschlag', 'pongau'),
  ('Jägersee', 'pongau'),
  ('Kleinarl', 'pongau'),
  ('Pongau', 'pongau'),
  ('Radstadt', 'pongau'),
  ('Region Obertauern', 'pongau'),
  ('Salzburger Sonnenterrasse', 'pongau'),
  ('Salzburger Sportwelt', 'pongau'),
  ('Schwarzach im Pongau', 'pongau'),
  ('St. Johann im Pongau', 'pongau'),
  ('St. Veit im Pongau', 'pongau'),
  ('Untertauern', 'pongau'),
  ('Wagrain', 'pongau'),
  ('Bürmoos', 'salzkammergut'),
  ('Ebenau', 'salzkammergut'),
  ('Faistenau', 'salzkammergut'),
  ('Flachgau', 'salzkammergut'),
  ('Fuschl am See', 'salzkammergut'),
  ('Fuschlsee', 'salzkammergut'),
  ('Fuschlseeregion', 'salzkammergut'),
  ('Grabensee', 'salzkammergut'),
  ('Henndorf am Wallersee', 'salzkammergut'),
  ('Hintersee', 'salzkammergut'),
  ('Hof bei Salzburg', 'salzkammergut'),
  ('Koppl', 'salzkammergut'),
  ('Lamprechtshausen', 'salzkammergut'),
  ('Mattsee', 'salzkammergut'),
  ('Mondseeland', 'salzkammergut'),
  ('Neumarkt am Wallersee', 'salzkammergut'),
  ('Nußdorf am Haunsberg', 'salzkammergut'),
  ('Oberndorf bei Salzburg', 'salzkammergut'),
  ('Obertrum am See', 'salzkammergut'),
  ('Obertrumer See', 'salzkammergut'),
  ('Salzburger Seenland', 'salzkammergut'),
  ('Salzkammergut', 'salzkammergut'),
  ('Seeham', 'salzkammergut'),
  ('Seekirchen am Wallersee', 'salzkammergut'),
  ('St. Georgen bei Salzburg', 'salzkammergut'),
  ('St. Gilgen', 'salzkammergut'),
  ('Stille-Nacht-Region', 'salzkammergut'),
  ('Straßwalchen', 'salzkammergut'),
  ('Strobl', 'salzkammergut'),
  ('Thalgau', 'salzkammergut'),
  ('Wallersee', 'salzkammergut'),
  ('Wolfgangsee', 'salzkammergut'),
  ('Wolfgangsee-Region', 'salzkammergut'),
  ('Aigen', 'stadt'),
  ('Altstadt', 'stadt'),
  ('Anif', 'stadt'),
  ('Anthering', 'stadt'),
  ('Bergheim', 'stadt'),
  ('Elisabeth-Vorstadt', 'stadt'),
  ('Elsbethen', 'stadt'),
  ('Eugendorf', 'stadt'),
  ('Gaisberg', 'stadt'),
  ('Gneis', 'stadt'),
  ('Gnigl', 'stadt'),
  ('Großgmain', 'stadt'),
  ('Grödig', 'stadt'),
  ('Hallwang', 'stadt'),
  ('Hellbrunn', 'stadt'),
  ('Heuberg', 'stadt'),
  ('Itzling', 'stadt'),
  ('Kapuzinerberg', 'stadt'),
  ('Kasern', 'stadt'),
  ('Langwied', 'stadt'),
  ('Lehen', 'stadt'),
  ('Leopoldskron', 'stadt'),
  ('Liefering', 'stadt'),
  ('Maxglan', 'stadt'),
  ('Morzg', 'stadt'),
  ('Mönchsberg', 'stadt'),
  ('Mülln', 'stadt'),
  ('Neustadt', 'stadt'),
  ('Nonntal', 'stadt'),
  ('Parsch', 'stadt'),
  ('Riedenburg', 'stadt'),
  ('Salzburg-Süd', 'stadt'),
  ('Schallmoos', 'stadt'),
  ('Stadt Salzburg', 'stadt'),
  ('Taxham', 'stadt'),
  ('Untersberg', 'stadt'),
  ('Wals-Siezenheim', 'stadt'),
  ('Abtenau', 'tennengau'),
  ('Adnet', 'tennengau'),
  ('Annaberg-Lungötz', 'tennengau'),
  ('Bad Vigaun', 'tennengau'),
  ('Bischofshofen', 'tennengau'),
  ('Bluntausee', 'tennengau'),
  ('Dachstein West', 'tennengau'),
  ('Dienten am Hochkönig', 'tennengau'),
  ('Golling an der Salzach', 'tennengau'),
  ('Hallein', 'tennengau'),
  ('Hochkönig', 'tennengau'),
  ('Krispl', 'tennengau'),
  ('Kuchl', 'tennengau'),
  ('Königssee', 'tennengau'),
  ('Lammertal', 'tennengau'),
  ('Mühlbach am Hochkönig', 'tennengau'),
  ('Oberalm', 'tennengau'),
  ('Pfarrwerfen', 'tennengau'),
  ('Puch bei Hallein', 'tennengau'),
  ('Rußbach am Paß Gschütt', 'tennengau'),
  ('Scheffau am Tennengebirge', 'tennengau'),
  ('Seewaldsee', 'tennengau'),
  ('St. Koloman', 'tennengau'),
  ('St. Martin am Tennengebirge', 'tennengau'),
  ('Tennengau', 'tennengau'),
  ('Tennengebirge', 'tennengau'),
  ('Werfen', 'tennengau'),
  ('Werfenweng', 'tennengau')
on conflict (area) do nothing;

insert into public.explore_ideas (key, placement, kind, seasons, sort_order, match_categories, is_active, texts) values
  ('first-visit', 'first_visit', 'spots', '{summer,winter}', 0, '{}', true,
   '{"de":{"title":"Für deinen ersten Besuch","line":""},"en":{"title":"For your first visit","line":""}}'),
  ('wasser',  'ideas', 'spots',  '{summer}',        10, '{lakes}', true,
   '{"de":{"title":"Rein ins Wasser","line":"Seen und Plätze zum Baden."},"en":{"title":"Into the water","line":"Lakes and places to swim."}}'),
  ('touren',  'ideas', 'tours',  '{summer,winter}', 20, '{}', true,
   '{"de":{"title":"Mit Stimme im Ohr","line":"Audio-Touren, Stopp für Stopp erzählt."},"en":{"title":"A voice in your ear","line":"Audio tours, told stop by stop."}}'),
  ('events',  'ideas', 'events', '{summer,winter}', 30, '{}', true,
   '{"de":{"title":"Diese Woche","line":"Was gerade los ist."},"en":{"title":"This week","line":"What is on right now."}}'),
  ('regen',   'ideas', 'spots',  '{summer}',        40, '{food,sights}', true,
   '{"de":{"title":"Wenn es regnet","line":"Für Tage, an denen es schüttet."},"en":{"title":"When it rains","line":"For days when it pours."}}'),
  ('berg',    'ideas', 'spots',  '{winter}',        10, '{action}', true,
   '{"de":{"title":"Rauf auf den Berg","line":"Mit der Bahn nach oben."},"en":{"title":"Up the mountain","line":"Take the lift to the top."}}'),
  ('einkehr', 'ideas', 'spots',  '{winter}',        40, '{food}', true,
   '{"de":{"title":"Hütten & Einkehr","line":"Warm werden nach dem Draußensein."},"en":{"title":"Huts & warm food","line":"Warm up after a day outside."}}'),
  -- Vorbereitet, aber aus: Die Startseite zeigt höchstens vier Ideen je Saison.
  ('kinder',  'ideas', 'spots',  '{summer}',        50, '{}', false,
   '{"de":{"title":"Mit Kindern","line":"Kurze Wege, viel zu schauen."},"en":{"title":"With kids","line":"Short walks, lots to see."}}'),
  ('abend',   'ideas', 'spots',  '{summer}',        60, '{view}', false,
   '{"de":{"title":"Zum Sonnenuntergang","line":"Wo du abends gut sitzt."},"en":{"title":"For the sunset","line":"Where to sit in the evening."}}')
on conflict (key) do nothing;

-- Startauswahl nur aus FREIEN Spots (öffentliche Slugs). Fehlt ein Slug, wird er übersprungen.
insert into public.explore_idea_spots (idea_key, spot_id, sort_order)
select v.idea_key, s.id, v.ord
from (values
  ('first-visit', 'fuschlsee-steg', 1), ('first-visit', 'festung-hohensalzburg', 2), ('first-visit', 'krimmler-wasserfalle', 3),
  ('first-visit', 'bad-gastein', 4), ('first-visit', 'grosglockner-hochalpenstrase', 5), ('first-visit', 'mirabellgarten', 6),
  ('first-visit', 'hochkeil-spiegelsee', 7), ('first-visit', 'stubnerkogel', 8), ('first-visit', 'schafberg', 9),
  ('first-visit', 'burg-hohenwerfen', 10), ('first-visit', 'wasserfall-bad-gastein', 11), ('first-visit', 'dom-zu-salzburg', 12),
  ('wasser', 'fuschlsee-steg', 1), ('wasser', 'bondlsee', 2), ('wasser', 'jagersee', 3), ('wasser', 'ritzensee', 4),
  ('wasser', 'hintersee-pinzgau', 5), ('wasser', 'almkanal', 6),
  ('regen', 'stiegl-brauwelt', 1), ('regen', 'hangar-7', 2), ('regen', 'dom-zu-salzburg', 3), ('regen', 'festung-hohensalzburg', 4),
  ('regen', 'burg-hohenwerfen', 5), ('regen', 'bad-gastein', 6),
  ('berg', 'stubnerkogelbahn', 1), ('berg', 'stubnerkogel', 2), ('berg', 'gaisberg', 3), ('berg', 'festung-hohensalzburg', 4),
  ('einkehr', 'gipfelrestaurant-stubner', 1), ('einkehr', 'stiegl-brauwelt', 2), ('einkehr', 'balkan-grill-walter', 3),
  ('kinder', 'seisenbergklamm', 1), ('kinder', 'krimmler-wasserfalle', 2), ('kinder', 'schlosspark-hellbrunn', 3),
  ('kinder', 'hintersee-pinzgau', 4), ('kinder', 'mirabellgarten', 5), ('kinder', 'jagersee', 6),
  ('abend', 'gaisberg', 1), ('abend', 'richterhohe', 2), ('abend', 'kapuzinerberg', 3), ('abend', 'fuschlsee-steg', 4), ('abend', 'schafberg', 5)
) as v(idea_key, slug, ord)
join public.spots s on s.slug = v.slug and s.is_pro = false
on conflict do nothing;

update public.explore_ideas i set cover_spot = s.id
  from public.spots s where s.is_pro = false and i.cover_spot is null and s.slug = case i.key
    when 'wasser' then 'fuschlsee-steg' when 'touren' then 'kapuzinerberg' when 'events' then 'mirabellgarten'
    when 'regen' then 'stiegl-brauwelt' when 'berg' then 'stubnerkogel' when 'einkehr' then 'gipfelrestaurant-stubner'
    when 'kinder' then 'seisenbergklamm' when 'abend' then 'gaisberg' end;
