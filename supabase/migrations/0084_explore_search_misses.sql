-- 0084: Entdecken neu, Etappe 5 (Web): Suchen ohne Treffer zählen (Tabelle explore_search_misses + Funktion
-- log_explore_search_miss). Die Übersetzungen der Regionen und Ideen kommen mit 0083 (eigene Sitzung).
--
-- Reihenfolge: nach 0081 bis 0083, VOR dem Merge des Codes, der log_explore_search_miss aufruft (der Code fängt
-- eine fehlende Funktion still ab, es ginge also nichts kaputt, es würde nur nichts gezählt). Darf erneut
-- eingespielt werden ("if not exists", "or replace").
--
-- ── 1. Suchen ohne Treffer ─────────────────────────────────────────────────────────────────────────────────
-- Wozu: sehen, wonach Gäste suchen und nichts finden (fehlende Spots, fehlende Wörter in Texten, Tippfehler).
-- Was gespeichert wird: Tag, Sprache, Saison, der Suchtext in der Normalform der Suche (klein, ohne Akzente,
-- höchstens 6 Wörter) und eine Anzahl. NIE eine Person, ein Konto, eine IP oder ein Gerät. Der Server filtert vorher
-- alles mit Ziffern oder @ heraus (searchMissKey in explore-home-shape.ts), die Funktion prüft das hier noch einmal,
-- damit eine Telefonnummer, Adresse, ein Datum oder eine Mail-Adresse nie in der Tabelle landen kann.
-- Gelöscht nach 90 Tagen vom täglichen Aufräumen (data-retention.ts, exploreSearchMisses). Steht so in der
-- Datenschutzerklärung.
--
-- Schreiben darf nur der Server (service_role) über die Funktion. Lesen nur Anton im SQL Editor oder der Server.

create table if not exists public.explore_search_misses (
  day    date    not null,
  lang   text    not null check (lang ~ '^[a-z]{2}$'),
  season text    not null check (season in ('summer', 'winter', 'all')),
  q      text    not null check (char_length(q) between 2 and 40 and q !~ '[[:digit:]@＠]'),
  hits   integer not null default 1 check (hits > 0),
  primary key (day, lang, season, q)
);

comment on table public.explore_search_misses is
  'Entdecken: Suchen ohne Treffer, je Tag gezählt. Kein Personenbezug, 90 Tage (data-retention.ts).';

do $block$
begin
  alter table public.explore_search_misses enable row level security;
  revoke all on public.explore_search_misses from anon, authenticated;
  drop policy if exists "no_anonymous_insert" on public.explore_search_misses;
  drop policy if exists "no_anonymous_update" on public.explore_search_misses;
  drop policy if exists "no_anonymous_delete" on public.explore_search_misses;
  create policy "no_anonymous_insert" on public.explore_search_misses as restrictive for insert to authenticated
    with check (not public.jwt_is_anonymous());
  create policy "no_anonymous_update" on public.explore_search_misses as restrictive for update to authenticated
    using (not public.jwt_is_anonymous()) with check (not public.jwt_is_anonymous());
  create policy "no_anonymous_delete" on public.explore_search_misses as restrictive for delete to authenticated
    using (not public.jwt_is_anonymous());
end
$block$;

-- Zählt eine Suche ohne Treffer. Höchstens 2000 verschiedene Suchtexte je Tag: Eine Schleife, die Unsinn schickt,
-- kann die Tabelle so nicht vollschreiben (die Such-Grenze je IP bremst zusätzlich). Bereits bekannte Suchtexte
-- zählen auch über der Grenze weiter hoch. Gibt nichts zurück und wirft bei ungültigen Werten nicht, sondern
-- ignoriert sie (Protokoll ist best effort).
create or replace function public.log_explore_search_miss(p_lang text, p_q text, p_season text)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $fn$
declare
  v_day date := (now() at time zone 'Europe/Vienna')::date;
  v_q   text := btrim(coalesce(p_q, ''));
begin
  if p_lang is null or p_lang !~ '^[a-z]{2}$' then return; end if;
  if p_season is null or p_season not in ('summer', 'winter', 'all') then return; end if;
  if char_length(v_q) < 2 or char_length(v_q) > 40 or v_q ~ '[[:digit:]@＠]' then return; end if;

  update public.explore_search_misses
     set hits = hits + 1
   where day = v_day and lang = p_lang and season = p_season and q = v_q;
  if found then return; end if;

  if (select count(*) from public.explore_search_misses where day = v_day) >= 2000 then return; end if;

  insert into public.explore_search_misses (day, lang, season, q)
  values (v_day, p_lang, p_season, v_q)
  on conflict (day, lang, season, q) do update set hits = public.explore_search_misses.hits + 1;
end
$fn$;

revoke all on function public.log_explore_search_miss(text, text, text) from public, anon, authenticated;
grant execute on function public.log_explore_search_miss(text, text, text) to service_role;
