-- Prüft Migration 0088 (Interesse in Entdecken) gegen einen Nachbau der nötigen Tabellen. NUR in einer leeren
-- Wegwerf-Datenbank ausführen, nie gegen Supabase: Die Datei legt Rollen und Tabellen an.
-- Aufruf (lokale Postgres ab 15, leere Datenbank, danach wegwerfen):
--   createdb sgtest && psql -d sgtest -f scripts/sql/explore-interest-check.sql; dropdb sgtest
\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

-- ── Nachbau: nur die Spalten, die 0088 liest ────────────────────────────────────────────────────────────────────
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create function public.jwt_is_anonymous() returns boolean language sql as $$ select false $$;
create type spot_status as enum ('draft', 'published');
create table public.spots (id uuid primary key default gen_random_uuid(), slug text unique, status spot_status, area text);
create table public.categories (id uuid primary key default gen_random_uuid(), key text, season text,
  title_translations jsonb default '{}', unique (key, season));
create table public.spot_categories (spot_id uuid references spots (id), category_id uuid references categories (id),
  primary key (spot_id, category_id));
create table public.explore_regions (key text primary key, texts jsonb);
create table public.explore_ideas (key text primary key, texts jsonb);
create table public.explore_area_regions (area text primary key, region_key text references explore_regions (key));
create table public.explore_search_misses (day date, lang text, season text, q text, hits int);
create function public.log_explore_search_miss(text, text, text) returns void language sql as $$ select $$;
-- Frühe Fassung von 0088 (mit Plattform, Sprache, Saison): muss beim Einspielen ersetzt werden.
create table public.explore_interest_monthly (month date, platform text not null, lang text, season text, dim text, key text, hits int);
insert into explore_regions values ('pongau', '{"de":{"name":"Pongau"}}'), ('lungau', '{"de":{"name":"Lungau"}}');
insert into explore_ideas values ('rainy', '{"de":{"title":"Regentag"}}');
insert into explore_area_regions values ('Werfen', 'pongau'), ('Tamsweg', 'lungau');
insert into categories (key, season) values ('lakes', 'summer'), ('hiking', 'summer'), ('hiking', 'winter');
insert into spots (slug, status, area) values ('a', 'published', 'Werfen'), ('b', 'published', 'Werfen'),
  ('c', 'draft', 'Tamsweg'), ('d', 'published', 'Tamsweg');
insert into spot_categories select s.id, c.id from spots s, categories c
 where (s.slug in ('a', 'b') and c.key = 'lakes') or (s.slug = 'd' and c.key = 'hiking' and c.season = 'summer');

-- ── Migration, zweimal (muss wiederholbar sein) ──────────────────────────────────────────────────────────────────
set client_min_messages = warning;
\ir ../../supabase/migrations/0088_explore_interest.sql
\ir ../../supabase/migrations/0088_explore_interest.sql

create function pg_temp.pruefe(ok boolean, was text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FEHLER: %', was; end if;
  raise notice '✓ %', was;
end $$;
set client_min_messages = notice;

select pg_temp.pruefe(to_regclass('public.explore_search_misses') is null, 'Alte Tabelle aus 0084 ist weg');
select pg_temp.pruefe(not exists (select 1 from information_schema.columns where table_name = 'explore_interest_monthly' and column_name = 'platform'),
  'Frühe Fassung der Monatstabelle ersetzt');

-- ── Zählen: gültig und ungültig ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.pruefe(log_explore_interest('web', 'de', 'summer', 'category', 'lakes') = 'ok', 'Kategorie zählt');
select log_explore_interest('web', 'de', 'summer', 'category', 'lakes');
select pg_temp.pruefe(log_explore_interest('app', 'de', 'winter', 'region', 'pongau') = 'ok', 'Region zählt');
select pg_temp.pruefe(log_explore_interest('app', 'en', 'all', 'spot', 'a') = 'ok', 'Spot zählt');
select pg_temp.pruefe(
  log_explore_interest('web', 'de', 'summer', 'category', 'nope') = 'skip'
  and log_explore_interest('web', 'de', 'summer', 'spot', 'c') = 'skip'
  and log_explore_interest('web', 'de', 'summer', 'search', '0664 12345') = 'skip'
  and log_explore_interest('web', 'de', 'summer', 'search', 'a@b') = 'skip'
  and log_explore_interest('web', 'de', 'summer', 'search', E'ab\u0007c') = 'skip'
  and log_explore_interest('ios', 'de', 'summer', 'search', 'wandern') = 'skip'
  and log_explore_interest('web', 'DE', 'summer', 'search', 'wandern') = 'skip'
  and log_explore_interest('web', 'de', 'herbst', 'search', 'wandern') = 'skip'
  and log_explore_interest('web', 'de', 'summer', 'pageview', 'x') = 'skip'
  and log_explore_interest('web', 'de', 'summer', 'season', 'herbst') = 'skip'
  and log_explore_interest(null, null, null, null, null) = 'skip',
  'Ungültiges wird still verworfen (fremdes Kürzel, Entwurf, Ziffern, @, Steuerzeichen, Plattform, Sprache, Saison)');
select pg_temp.pruefe((select sum(hits) from explore_interest) = 4, 'Genau die gültigen Aufrufe stehen in der Tabelle');

-- Getrennte Deckel: volle Suchwörter halten feste Kürzel nicht auf.
insert into explore_interest (day, platform, lang, season, dim, key)
select (now() at time zone 'Europe/Vienna')::date, 'web', 'de', 'all', 'search', 'wort' || chr(97 + i % 26) || chr(97 + i / 26 % 26) || chr(97 + i / 676)
  from generate_series(1, 2000) i;
select pg_temp.pruefe(log_explore_interest('web', 'de', 'all', 'search', 'ganz neu') = 'capped', 'Suchwörter über dem Tagesdeckel: capped');
select pg_temp.pruefe(log_explore_interest('web', 'de', 'all', 'search', 'wortbaa') = 'ok', 'Bekanntes Wort zählt über dem Deckel weiter');
select pg_temp.pruefe(log_explore_interest('web', 'de', 'all', 'idea', 'rainy') = 'ok', 'Feste Kürzel zählen trotz vollem Wort-Topf');
delete from explore_interest where key like 'wort%';

-- ── Rechte ──────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.pruefe(
  not has_function_privilege('anon', 'log_explore_interest(text,text,text,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'explore_interest_summary(date,date,text,text,integer)', 'execute')
  and not has_function_privilege('anon', 'explore_interest_rollup()', 'execute')
  and not has_table_privilege('anon', 'explore_interest', 'select')
  and not has_table_privilege('authenticated', 'explore_interest_monthly', 'select')
  and has_function_privilege('service_role', 'explore_interest_summary(date,date,text,text,integer)', 'execute'),
  'Nur der Server darf zählen und lesen');

-- ── Monatszahlen: Schwelle je Wort über alle Zellen, Gesamtzahl, idempotent ──────────────────────────────────────
-- Vor dem Vormonat: ein Monat, der sicher abgeschlossen und noch ganz in den 90 Tagen ist.
create temp table m as select (date_trunc('month', (now() at time zone 'Europe/Vienna')::date) - interval '1 month')::date as d;
insert into explore_interest (day, platform, lang, season, dim, key, hits)
select d + 2, 'web', 'de', 'summer', 'search', 'verteilt', 3 from m union all
select d + 3, 'app', 'en', 'winter', 'search', 'verteilt', 3 from m union all   -- 6 über zwei Zellen: zählt
select d + 4, 'web', 'de', 'summer', 'search', 'selten', 2 from m union all     -- 2: nur in der Gesamtzahl
select d + 4, 'web', 'de', 'summer', 'search_empty', 'fehlt', 5 from m union all
select d + 4, 'web', 'de', 'summer', 'search', 'fehlt', 5 from m union all
select d + 5, 'app', 'de', 'winter', 'search', 'rodeln', 6 from m union all
select d + 5, 'app', 'de', 'winter', 'search_empty', 'rodeln', 4 from m;   -- 6 Suchen, 4 leer: beides bleibt
select explore_interest_rollup();
select explore_interest_rollup();
select pg_temp.pruefe((select hits from explore_interest_monthly where key = 'verteilt') = 6, 'Schwelle je Wort über alle Zellen (3+3)');
select pg_temp.pruefe(not exists (select 1 from explore_interest_monthly where key = 'selten'), 'Seltenes Wort nicht in den Monatszahlen');
select pg_temp.pruefe((select hits from explore_interest_monthly where key = '' and dim = 'search') = 19, 'Gesamtzahl enthält auch seltene Wörter');
select pg_temp.pruefe((select hits from explore_interest_monthly where key = 'rodeln' and dim = 'search_empty') = 4,
  'Wort ab 5 Suchen behält seine Zahl ohne Treffer (auch unter 5)');
select pg_temp.pruefe((select count(*) from explore_interest_monthly) = 7, 'Zweiter Lauf schreibt nichts doppelt (5 Wortzeilen, 2 Gesamtzahlen)');

-- ── Auswertung ──────────────────────────────────────────────────────────────────────────────────────────────────
create temp table s as select explore_interest_summary((select d from m), (now() at time zone 'Europe/Vienna')::date, null, null, 3) j;
select pg_temp.pruefe((select (j -> 'totals' ->> 'searches')::int from s) = 19, 'Suchen gesamt');
select pg_temp.pruefe((select (j -> 'totals' ->> 'searchesApp')::int from s) = 9, 'Suchen je Plattform');
select pg_temp.pruefe((select j -> 'searches' -> 0 ->> 'key' from s) = 'rodeln' and (select j -> 'searches' -> 1 ->> 'key' from s) = 'verteilt',
  'Häufigste Wörter vorn, gleich oft nach Alphabet');
select pg_temp.pruefe((select (j ->> 'hiddenWords')::int from s) = 1, 'Seltenes Wort nur als Anzahl verborgen');
select pg_temp.pruefe((select j -> 'empty' -> 0 ->> 'key' from s) = 'fehlt', 'Ohne Treffer gelistet');
select pg_temp.pruefe((select (j -> 'regions' -> 0 ->> 'spotViews')::int from s) = 1
                      and (select (j -> 'regions' -> 0 ->> 'spots')::int from s) = 2, 'Region: Spot-Aufrufe und Angebot (ohne Entwurf)');
select pg_temp.pruefe((select (j -> 'seasons' ->> 'winter')::int from s) = 10, 'Saison zählt Suchen und Kacheln, keine leeren Suchen');
select pg_temp.pruefe(
  (select explore_interest_summary((select d from m), (now() at time zone 'Europe/Vienna')::date, 'en', null, 3) -> 'totals' ->> 'searches')::int = 3,
  'Sprachfilter wirkt');

-- Vor der 90-Tage-Grenze: ganze Monate aus den Monatszahlen, mit Sprachfilter gar nicht.
create temp table alt as select (date_trunc('month', (now() at time zone 'Europe/Vienna')::date - 89) - interval '2 month')::date as d;
insert into explore_interest_monthly (month, dim, key, hits)
select d, 'search', 'vorjahr', 7 from alt union all select d, 'search', '', 9 from alt;
create temp table s2 as select explore_interest_summary((select d + 10 from alt), (now() at time zone 'Europe/Vienna')::date, null, null, 3) j;
select pg_temp.pruefe((select (j -> 'totals' ->> 'searches')::int from s2) = 28, 'Monatszahl vor der Grenze zählt mit (9 + 19)');
select pg_temp.pruefe((select j -> 'searches' @> '[{"key": "vorjahr", "searches": 7}]' from s2), 'Wort aus der Monatszahl gelistet');
select pg_temp.pruefe((select j ->> 'wordsDailyFrom' from s2) is not null, 'Grenze wird angesagt');
select pg_temp.pruefe(
  (select explore_interest_summary((select d from alt), (now() at time zone 'Europe/Vienna')::date, 'de', null, 3) -> 'totals' ->> 'searches')::int = 16,
  'Mit Sprachfilter keine Monatszahlen (nur 16 aus den Tageszahlen)');
\echo 'explore-interest SQL: alles grün'
