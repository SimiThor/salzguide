-- 0088: Was Gäste in Entdecken interessiert (Tabelle explore_interest + Monatssummen + Auswertung).
--
-- Wozu (Anton 15.12.2026): sehen, wonach gesucht wird, welche Kategorien, Regionen und Ideen geöffnet werden, Sommer
-- oder Winter, und wo dafür Spots fehlen. Ersetzt die Zählung "Suchen ohne Treffer" aus 0084 (Tabelle und Funktion
-- entfallen, siehe Abschnitt 6).
--
-- WAS GESPEICHERT WIRD: nur Tageszahlen. Je Zeile Tag, Plattform (web/app), Sprache, Saison, Art (dim), Schlüssel und
-- eine Anzahl. NIE eine Person, ein Konto, eine IP, ein Hashwert oder ein Gerät, keine Uhrzeit. Die Schlüssel sind
-- feste Kürzel (Kategorie, Region, Idee, Spot-Slug, Saison) und nur bei der Suche ein Text: die Normalform des
-- fertigen Suchworts (klein, ohne Akzente, höchstens 6 Wörter, 2 bis 40 Zeichen), nie mit Ziffern oder @.
--
-- FRISTEN (lib/data-retention.ts, steht so in der Datenschutzerklärung):
--   · Suchwörter (search, search_empty) als Tageszahl 90 Tage.
--   · Davor werden sie je Kalendermonat zusammengezählt (explore_interest_monthly): je Wort nur Monat, Art und
--     Anzahl (ohne Plattform, Sprache, Saison), und nur Wörter mit mindestens 5 Suchen im Monat; dazu je Art eine
--     Gesamtzahl ohne Wort. Die Monatszahlen bleiben 14 Monate (Vergleich mit dem Vorjahr).
--   · Feste Kürzel (category, region, idea, season, spot) als Tageszahl 14 Monate.
--
-- Schreiben darf nur der Server (service_role) über log_explore_interest. Lesen nur der Server für das Admin-Dashboard
-- (explore_interest_summary) und Anton im SQL Editor.
--
-- Reihenfolge: VOR dem Merge des Codes einspielen. Der alte Code ruft log_explore_search_miss auf und fängt deren
-- Fehlen still ab; das nächtliche Aufräumen des alten Codes würde aber an der fehlenden Tabelle explore_search_misses
-- scheitern. Darum nach dem Einspielen bald mergen. Darf erneut eingespielt werden.

-- ── 1. Tageszahlen ───────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.explore_interest (
  day      date    not null,
  platform text    not null check (platform in ('web', 'app')),
  lang     text    not null check (lang ~ '^[a-z]{2}$'),
  season   text    not null check (season in ('summer', 'winter', 'all')),
  dim      text    not null check (dim in ('search', 'search_empty', 'category', 'region', 'idea', 'season', 'spot')),
  key      text    not null check (
             char_length(key) between 1 and 200
             and (dim not in ('search', 'search_empty')
                  or (char_length(key) between 2 and 40 and key !~ '[[:digit:]@＠[:cntrl:]]'))),
  hits     integer not null default 1 check (hits > 0),
  primary key (day, platform, lang, season, dim, key)
);

create index if not exists explore_interest_dim_day on public.explore_interest (dim, day);

comment on table public.explore_interest is
  'Entdecken: Interesse je Tag (Suchwort, Kategorie, Region, Idee, Saison, Spot). Kein Personenbezug. Fristen: 0088, data-retention.ts.';

-- ── 2. Monatszahlen der Suchwörter ───────────────────────────────────────────────────────────────────────────────
-- Je Monat und Art (search, search_empty): eine Zeile je Wort mit mindestens 5 Suchen (die Schwelle gilt für die Suchen;
-- ein solches Wort behält auch seine Zahl "ohne Treffer") und eine Gesamtzeile mit leerem Schlüssel (alle Wörter zusammen, auch die seltenen; die Gesamtzahl verrät kein Wort). Ohne Plattform,
-- Sprache und Saison: Für den Vergleich mit dem Vorjahr reicht das Wort, und weniger Merkmale heißt kleinere Spuren.
-- Eine frühe Fassung dieser Migration hatte hier Plattform, Sprache und Saison. Steht die noch irgendwo, weg damit:
-- Die Tabelle hält nur abgeleitete Zahlen, das nächste Aufräumen füllt sie neu.
do $block$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'explore_interest_monthly' and column_name = 'platform') then
    drop table public.explore_interest_monthly;
  end if;
end
$block$;

create table if not exists public.explore_interest_monthly (
  month    date    not null check (extract(day from month) = 1),
  dim      text    not null check (dim in ('search', 'search_empty')),
  key      text    not null check (key = '' or (char_length(key) between 2 and 40 and key !~ '[[:digit:]@＠[:cntrl:]]')),
  hits     integer not null check (hits > 0 and (key = '' or dim <> 'search' or hits >= 5)),
  primary key (month, dim, key)
);

comment on table public.explore_interest_monthly is
  'Entdecken: Suchwörter je Monat, nur ab 5 Suchen, plus Gesamtzahl (key leer). Kein Personenbezug. 14 Monate.';

-- Zugriff: niemand außer dem Server. Dazu die no_anonymous_*-Riegel wie bei jeder neuen Tabelle (0078).
do $block$
declare t text;
begin
  foreach t in array array['explore_interest', 'explore_interest_monthly'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists "no_anonymous_insert" on public.%I', t);
    execute format('drop policy if exists "no_anonymous_update" on public.%I', t);
    execute format('drop policy if exists "no_anonymous_delete" on public.%I', t);
    execute format('create policy "no_anonymous_insert" on public.%I as restrictive for insert to authenticated '
                   'with check (not public.jwt_is_anonymous())', t);
    execute format('create policy "no_anonymous_update" on public.%I as restrictive for update to authenticated '
                   'using (not public.jwt_is_anonymous()) with check (not public.jwt_is_anonymous())', t);
    execute format('create policy "no_anonymous_delete" on public.%I as restrictive for delete to authenticated '
                   'using (not public.jwt_is_anonymous())', t);
  end loop;
end
$block$;

-- ── 3. Zählen ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Prüft alles noch einmal, auch wenn der Server schon gefiltert hat: Feste Kürzel müssen in ihrer Tabelle stehen,
-- sonst könnte jemand beliebigen Text als "Kategorie" einschleusen. Neue Zeilen je Tag sind gedeckelt, und zwar
-- GETRENNT: Suchwörter höchstens 2000, feste Kürzel höchstens 5000. Wer mit erfundenen Wörtern flutet, füllt so nur
-- den Topf der Suchwörter; Kategorien, Regionen und Spots zählen weiter. Bekannte Zeilen zählen auch über der Grenze.
-- Rückgabe: 'ok', 'skip' (ungültig, still verworfen) oder 'capped' (Grenze erreicht, der Server meldet das einmal).
-- Wirft nie.
drop function if exists public.log_explore_interest(text, text, text, text, text);
create function public.log_explore_interest(
  p_platform text, p_lang text, p_season text, p_dim text, p_key text)
returns text
language plpgsql volatile security definer
set search_path = public, pg_temp
as $fn$
declare
  v_day  date := (now() at time zone 'Europe/Vienna')::date;
  v_key  text := btrim(coalesce(p_key, ''));
  v_text boolean := p_dim in ('search', 'search_empty');
begin
  if p_platform is null or p_platform not in ('web', 'app') then return 'skip'; end if;
  if p_lang is null or p_lang !~ '^[a-z]{2}$' then return 'skip'; end if;
  if p_season is null or p_season not in ('summer', 'winter', 'all') then return 'skip'; end if;
  if p_dim is null then return 'skip'; end if;

  if v_text then
    if char_length(v_key) < 2 or char_length(v_key) > 40 or v_key ~ '[[:digit:]@＠[:cntrl:]]' then return 'skip'; end if;
  elsif p_dim = 'category' then
    if not exists (select 1 from public.categories where key = v_key) then return 'skip'; end if;
  elsif p_dim = 'region' then
    if not exists (select 1 from public.explore_regions where key = v_key) then return 'skip'; end if;
  elsif p_dim = 'idea' then
    if not exists (select 1 from public.explore_ideas where key = v_key) then return 'skip'; end if;
  elsif p_dim = 'season' then
    if v_key not in ('summer', 'winter') then return 'skip'; end if;
  elsif p_dim = 'spot' then
    if not exists (select 1 from public.spots where slug = v_key and status = 'published') then return 'skip'; end if;
  else
    return 'skip';
  end if;

  update public.explore_interest
     set hits = hits + 1
   where day = v_day and platform = p_platform and lang = p_lang and season = p_season
     and dim = p_dim and key = v_key;
  if found then return 'ok'; end if;

  if (select count(*) from public.explore_interest
       where day = v_day and (dim in ('search', 'search_empty')) = v_text) >= (case when v_text then 2000 else 5000 end)
  then
    return 'capped';
  end if;

  insert into public.explore_interest (day, platform, lang, season, dim, key)
  values (v_day, p_platform, p_lang, p_season, p_dim, v_key)
  on conflict (day, platform, lang, season, dim, key)
  do update set hits = public.explore_interest.hits + 1;
  return 'ok';
exception when others then
  return 'skip'; -- Zählen ist best effort, eine Suche oder ein Tipp darf daran nie scheitern
end
$fn$;

revoke all on function public.log_explore_interest(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.log_explore_interest(text, text, text, text, text) to service_role;

-- ── 4. Monatszahlen bilden ───────────────────────────────────────────────────────────────────────────────────────
-- Läuft jede Nacht mit dem Aufräumen (data-retention.ts), VOR dem Löschen. Zählt jeden abgeschlossenen Monat, dessen
-- Tageszahlen noch vollständig da sind, neu zusammen (idempotent: die Summe ersetzt, sie addiert nicht). Die Schwelle
-- von 5 gilt je Wort und Monat über alle Plattformen, Sprachen und Saisonen und zählt die Suchen; ein Wort darüber
-- behält auch seine Zahl "ohne Treffer". Gibt die Zahl der Zeilen zurück.
create or replace function public.explore_interest_rollup()
returns integer
language plpgsql volatile security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Europe/Vienna')::date;
  -- Ältester Monat, dessen erster Tag noch innerhalb der 90 Tage liegt: nur der ist vollständig.
  v_first date := (date_trunc('month', v_today - 89) + interval '1 month')::date;
  v_this  date := date_trunc('month', v_today)::date;
  v_rows  integer;
begin
  with src as (
    select date_trunc('month', day)::date as month, dim, key, hits
      from public.explore_interest
     where dim in ('search', 'search_empty') and day >= v_first and day < v_this
  ),
  qualified as (
    select month, key from src where dim = 'search' group by month, key having sum(hits) >= 5
  )
  insert into public.explore_interest_monthly (month, dim, key, hits)
  select s.month, s.dim, s.key, sum(s.hits)::integer
    from src s join qualified q on q.month = s.month and q.key = s.key
   group by 1, 2, 3
  union all
  select month, dim, '', sum(hits)::integer from src group by 1, 2
  on conflict (month, dim, key) do update set hits = excluded.hits;
  get diagnostics v_rows = row_count;
  return v_rows;
end
$fn$;

revoke all on function public.explore_interest_rollup() from public, anon, authenticated;
grant execute on function public.explore_interest_rollup() to service_role;

-- ── 5. Auswertung fürs Admin-Dashboard ───────────────────────────────────────────────────────────────────────────
-- Ein JSON mit allem, was der Block "Was suchen die Leute in Entdecken?" zeigt. Suchwörter erscheinen erst ab p_k
-- Suchen (seltenere nur als Anzahl "verborgen").
-- Suchwörter vor der 90-Tage-Grenze kommen aus den Monatszahlen (ganze Monate; der Monat, in dem die Tageszahlen
-- beginnen, ebenfalls aus der Monatszahl, damit nichts doppelt zählt). Die Monatszahlen kennen weder Plattform noch
-- Sprache: Mit einem dieser Filter zählen nur die Tageszahlen ('wordsDailyFrom' sagt das).
-- Angebot (Spots je Kategorie und Region) zählt alle veröffentlichten Spots, auch Geheimtipps: Es geht um Inhalt.
-- Saison-Anteil: nur Suchen und geöffnete Kacheln/Spots mit bekannter Saison (keine leeren Suchen doppelt, kein
-- Umschalten; Web-Seitenaufrufe kennen keine Saison).
create or replace function public.explore_interest_summary(
  p_from date, p_to date, p_lang text default null, p_platform text default null, p_k integer default 3)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $fn$
  with
  bounds as (
    select (date_trunc('month', (now() at time zone 'Europe/Vienna')::date - 89) + interval '1 month')::date as b
  ),
  daily as (
    select * from public.explore_interest
     where day between p_from and p_to
       and (p_lang is null or lang = p_lang)
       and (p_platform is null or platform = p_platform)
  ),
  use_monthly as (select p_lang is null and p_platform is null as yes),
  months as (
    select m.* from public.explore_interest_monthly m, bounds, use_monthly
     where use_monthly.yes and m.month < bounds.b
       and m.month <= p_to and (m.month + interval '1 month')::date > p_from
  ),
  words as (
    select dim, key, hits from daily, bounds where dim in ('search', 'search_empty') and day >= bounds.b
    union all
    select dim, key, hits from months where key <> ''
  ),
  word_sums as (
    select key,
           coalesce(sum(hits) filter (where dim = 'search'), 0)::integer as searches,
           coalesce(sum(hits) filter (where dim = 'search_empty'), 0)::integer as empty
      from words group by key
  ),
  word_totals as (
    select dim, platform, hits from daily, bounds where dim in ('search', 'search_empty') and day >= bounds.b
    union all
    select dim, null, hits from months where key = ''
  ),
  shown as (select * from word_sums where searches >= p_k or empty >= p_k),
  closed as (select dim, key, sum(hits)::integer as hits from daily
              where dim in ('category', 'region', 'idea', 'season', 'spot') group by dim, key),
  pub as (select id, slug, area from public.spots where status = 'published'),
  spot_cat as (
    select distinct p.slug, c.key as cat from pub p
      join public.spot_categories sc on sc.spot_id = p.id
      join public.categories c on c.id = sc.category_id
  ),
  spot_reg as (
    select p.slug, ar.region_key as reg from pub p join public.explore_area_regions ar on ar.area = p.area
  ),
  spot_views as (select key as slug, hits from closed where dim = 'spot'),
  cats as (
    select k.cat as key,
           coalesce((select hits from closed where dim = 'category' and key = k.cat), 0) as opens,
           coalesce((select sum(v.hits) from spot_views v join spot_cat s on s.slug = v.slug where s.cat = k.cat), 0)::integer as spot_views,
           (select count(*) from spot_cat s where s.cat = k.cat)::integer as spots
      from (select distinct key as cat from public.categories) k
  ),
  regs as (
    select r.key,
           coalesce((select hits from closed where dim = 'region' and key = r.key), 0) as opens,
           coalesce((select sum(v.hits) from spot_views v join spot_reg s on s.slug = v.slug where s.reg = r.key), 0)::integer as spot_views,
           (select count(*) from spot_reg s where s.reg = r.key)::integer as spots
      from public.explore_regions r
  ),
  seasonal as (
    select season, sum(hits) as hits from daily
     where dim in ('search', 'category', 'region', 'idea', 'spot') and season in ('summer', 'winter')
     group by season
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'searches', coalesce((select sum(hits) from word_totals where dim = 'search'), 0),
      'empty', coalesce((select sum(hits) from word_totals where dim = 'search_empty'), 0),
      'searchesWeb', coalesce((select sum(hits) from word_totals where dim = 'search' and platform = 'web'), 0),
      'searchesApp', coalesce((select sum(hits) from word_totals where dim = 'search' and platform = 'app'), 0),
      'category', coalesce((select sum(hits) from closed where dim = 'category'), 0),
      'region', coalesce((select sum(hits) from closed where dim = 'region'), 0),
      'idea', coalesce((select sum(hits) from closed where dim = 'idea'), 0),
      'spot', coalesce((select sum(hits) from closed where dim = 'spot'), 0)
    ),
    'searches', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'searches', searches, 'empty', empty)
                                           order by searches desc, key)
                            from (select * from shown where searches >= p_k order by searches desc, key limit 30) s), '[]'),
    'empty', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'empty', empty, 'searches', searches)
                                        order by empty desc, key)
                         from (select * from shown where empty >= p_k order by empty desc, key limit 30) s), '[]'),
    'hiddenWords', (select count(*) from word_sums where searches < p_k and empty < p_k),
    -- Ab diesem Tag zählen Suchwörter als Tageszahl; davor nur ganze Monate ab 5 Suchen je Wort, mit Plattform- oder
    -- Sprachfilter gar nicht. null = der Zeitraum liegt ganz in den Tageszahlen.
    'wordsDailyFrom', (select case when p_from < b then b end from bounds),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'opens', opens, 'spotViews', spot_views, 'spots', spots)
                                             order by opens + spot_views desc, key) from cats), '[]'),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'opens', opens, 'spotViews', spot_views, 'spots', spots)
                                          order by opens + spot_views desc, key) from regs), '[]'),
    'ideas', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'opens', hits) order by hits desc, key)
                         from closed where dim = 'idea'), '[]'),
    'seasons', jsonb_build_object(
      'summer', coalesce((select hits from seasonal where season = 'summer'), 0),
      'winter', coalesce((select hits from seasonal where season = 'winter'), 0),
      'switchSummer', coalesce((select hits from closed where dim = 'season' and key = 'summer'), 0),
      'switchWinter', coalesce((select hits from closed where dim = 'season' and key = 'winter'), 0)
    )
  );
$fn$;

revoke all on function public.explore_interest_summary(date, date, text, text, integer) from public, anon, authenticated;
grant execute on function public.explore_interest_summary(date, date, text, text, integer) to service_role;

-- ── 6. Alte Zählung aus 0084 entfernen ───────────────────────────────────────────────────────────────────────────
-- Die alten Zeilen werden NICHT übernommen: Sie entstanden bei jeder Server-Anfrage, also auch für halbe Wörter beim
-- Tippen ("wan", "wand"), und hätten die neuen, fertigen Suchwörter verfälscht. Es sind nur wenige Tage. Wer sie
-- noch ansehen will: VOR dem Einspielen im SQL Editor "select * from explore_search_misses order by hits desc".
drop table if exists public.explore_search_misses;
drop function if exists public.log_explore_search_miss(text, text, text);
