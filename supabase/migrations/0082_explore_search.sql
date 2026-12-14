-- 0082: Suche für Entdecken neu (Etappe 2). Eine Funktion, die NUR der Server aufrufen darf (Service-Schlüssel).
-- Sie sucht in Titeln und Texten der Spots, die der Betrachter sehen darf, und zählt gesperrte Geheimtipps nur über
-- grobe Merkmale (Kategorie, Region). Titel, Texte und Ort eines Geheimtipps fließen für Nicht-Pro-Betrachter nie in
-- die Trefferprüfung ein, darum lässt sich auch kein Name erraten.
--
-- Wer Pro sehen darf, entscheidet der Server (Web: viewerCanSeePro, App: appCanSeePro, inklusive Apple-Käufen) und
-- gibt es als p_can_see_pro mit. Die Funktion vertraut diesem Wert; deshalb darf sie außer service_role niemand
-- ausführen (sonst könnte jeder p_can_see_pro = true schicken).
--
-- Kosten: keine fremde Schnittstelle, keine Schlüssel, nur die eigene Datenbank. Die Texte werden beim Suchen
-- aufbereitet (unaccent, Kleinschreibung). Tippfehler-Toleranz (Trigramme, teuer) gilt nur für Titel und Kurztext,
-- der lange Text wird nur auf das genaue Wort geprüft. Lokal gemessen mit 1000 Spots in zwei Sprachen (~5 KB Text je
-- Übersetzung): 3 Wörter ~75 ms, 6 Wörter ~150 ms. Dazu cacht der Server gleiche Suchen 5 Minuten. Wächst der Katalog
-- weit darüber, kommt eine gespeicherte Suchspalte mit Trigramm-Index dazu (jetzt bewusst nicht: das hieße, die viel
-- beschriebene Tabelle spot_translations umzubauen).
--
-- Reihenfolge: nach 0081, vor dem Merge des Codes, der sie aufruft. Darf erneut eingespielt werden (alles
-- "if not exists", "or replace", "on conflict do nothing").

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ── Text falten: klein, ohne Akzente, ß -> ss. Schema von unaccent zur Laufzeit gesucht, denn je nach Projekt liegt
-- die Erweiterung in "extensions" oder (alt) in "public".
do $do$
declare v_schema text;
begin
  select n.nspname into v_schema
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'unaccent';
  execute format(
    $f$create or replace function public.sg_fold(t text) returns text
       language sql immutable parallel safe strict
       as $b$ select replace(lower(%I.unaccent(%L::regdictionary, t)), 'ß', 'ss') $b$$f$,
    v_schema, v_schema || '.unaccent');
end
$do$;

-- sg_fold verrät nichts, kostet aber Rechenzeit: nicht über die öffentliche Schnittstelle aufrufbar.
revoke all on function public.sg_fold(text) from public, anon, authenticated;
grant execute on function public.sg_fold(text) to service_role;

-- Genaues Wort im gefalteten langen Text (ohne Tippfehler-Toleranz, darum billig).
create or replace function public.sg_token_in(doc text, tok text) returns boolean
language sql immutable parallel safe
set search_path = public, extensions, pg_temp
as $$
  select case
    when doc is null or tok is null or char_length(tok) < 2 then false
    when tok !~ '^[a-z0-9]+$' then strpos(doc, tok) > 0
    when char_length(tok) <= 3 then doc ~ ('(^|[^a-z0-9])' || tok)
    else strpos(doc, tok) > 0
  end
$$;

-- Trifft ein Suchwort (schon gefaltet, nur a-z0-9 oder Nicht-ASCII) den gefalteten KURZEN Text (Titel, Kurztext)?
--  * Nicht-lateinische Schrift (Chinesisch, Koreanisch …): Teilstring, denn dort trennen keine Leerzeichen die Wörter.
--  * 2 bis 3 Zeichen: nur als Wortanfang ("see" trifft "seealm", nicht "Gämse").
--  * ab 4 Zeichen: Teilstring oder Tippfehler-tolerant über Trigramme ("fuschelsee" trifft "Fuschlsee").
create or replace function public.sg_token_hit(doc text, tok text) returns boolean
language sql immutable parallel safe
set search_path = public, extensions, pg_temp
as $$
  select case
    when doc is null or tok is null or char_length(tok) < 2 then false
    when tok !~ '^[a-z0-9]+$' then strpos(doc, tok) > 0
    when char_length(tok) <= 3 then doc ~ ('(^|[^a-z0-9])' || tok)
    -- Kurze Wörter brauchen mehr Übereinstimmung, sonst trifft "badn" schon "Bad Gastein".
    else strpos(doc, tok) > 0 or word_similarity(tok, doc) >= case when char_length(tok) <= 5 then 0.75 else 0.6 end
  end
$$;

-- Ausschnitt um die erste Fundstelle (für "„… im Sommer zum Baden …“"). Nur aus Texten sichtbarer Spots.
-- Die Fundstelle liegt im gefalteten Text, der länger sein kann (ß -> ss, … -> ...). Darum wird die Stelle im
-- Original gesucht: die erste Position, deren gefalteter Vortext die Fundstelle erreicht.
create or replace function public.sg_snippet(body text, tok text) returns text
language plpgsql immutable parallel safe
set search_path = public, extensions, pg_temp
as $$
declare p integer; k integer;
begin
  if body is null or tok is null then return null; end if;
  p := strpos(public.sg_fold(body), tok);
  if p = 0 then return null; end if;
  k := p;
  while k > 1 and char_length(public.sg_fold(left(body, k - 1))) >= p loop
    k := k - 1;
  end loop;
  return case when k > 40 then '…' else '' end
         || btrim(substr(body, greatest(k - 40, 1), 110))
         || case when char_length(body) > k + 70 then '…' else '' end;
end
$$;

revoke all on function public.sg_token_in(text, text) from public, anon, authenticated;
grant execute on function public.sg_token_in(text, text) to service_role;
revoke all on function public.sg_token_hit(text, text) from public, anon, authenticated;
revoke all on function public.sg_snippet(text, text) from public, anon, authenticated;
grant execute on function public.sg_token_hit(text, text) to service_role;
grant execute on function public.sg_snippet(text, text) to service_role;

-- ── Suchbegriffe: Synonyme, Mundart, Ideen-Wörter ─────────────────────────────────────────
-- lang '*' gilt in jeder Sprache (Orts- und Mundartwörter). term ist gefaltet gespeichert und ein einzelnes Wort
-- (Suchwörter enthalten nie Leerzeichen).
create table if not exists public.search_terms (
  id           bigint generated always as identity primary key,
  lang         text not null check (lang = '*' or lang ~ '^[a-z]{2}$'),
  term         text not null check (char_length(term) between 2 and 40 and term = public.sg_fold(term) and term !~ '\s'),
  target_kind  text not null check (target_kind in ('category', 'region', 'idea')),
  target_key   text not null check (char_length(target_key) between 1 and 40),
  unique (lang, term, target_kind, target_key)
);

alter table public.search_terms enable row level security;
revoke all on public.search_terms from anon, authenticated;

do $block$
begin
  execute 'drop policy if exists "no_anonymous_insert" on public.search_terms';
  execute 'drop policy if exists "no_anonymous_update" on public.search_terms';
  execute 'drop policy if exists "no_anonymous_delete" on public.search_terms';
  execute 'create policy "no_anonymous_insert" on public.search_terms as restrictive for insert to authenticated with check (not public.jwt_is_anonymous())';
  execute 'create policy "no_anonymous_update" on public.search_terms as restrictive for update to authenticated using (not public.jwt_is_anonymous()) with check (not public.jwt_is_anonymous())';
  execute 'create policy "no_anonymous_delete" on public.search_terms as restrictive for delete to authenticated using (not public.jwt_is_anonymous())';
end
$block$;

insert into public.search_terms (lang, term, target_kind, target_key)
select v.lang, public.sg_fold(v.term), v.kind, v.target
from (values
  -- Deutsch
  ('de', 'baden', 'category', 'lakes'), ('de', 'schwimmen', 'category', 'lakes'), ('de', 'badesee', 'category', 'lakes'),
  ('de', 'see', 'category', 'lakes'), ('de', 'seen', 'category', 'lakes'), ('de', 'bergsee', 'category', 'lakes'),
  ('de', 'wandern', 'category', 'hike-ez'), ('de', 'wandern', 'category', 'hike-hard'),
  ('de', 'wanderung', 'category', 'hike-ez'), ('de', 'wanderung', 'category', 'hike-hard'),
  ('de', 'spaziergang', 'category', 'hike-ez'), ('de', 'spazieren', 'category', 'hills'),
  ('de', 'gipfel', 'category', 'hike-hard'), ('de', 'bergtour', 'category', 'hike-hard'),
  ('de', 'essen', 'category', 'food'), ('de', 'restaurant', 'category', 'food'), ('de', 'einkehr', 'category', 'food'),
  ('de', 'hütte', 'category', 'food'), ('de', 'jause', 'category', 'food'), ('de', 'kaffee', 'category', 'food'),
  ('de', 'cafe', 'category', 'food'), ('de', 'frühstück', 'category', 'food'), ('de', 'bier', 'category', 'food'),
  ('de', 'aussicht', 'category', 'view'), ('de', 'ausblick', 'category', 'view'), ('de', 'fotospot', 'category', 'view'),
  ('de', 'sonnenuntergang', 'category', 'view'), ('de', 'panorama', 'category', 'view'),
  ('de', 'klamm', 'category', 'gorges'), ('de', 'schlucht', 'category', 'gorges'), ('de', 'wasserfall', 'category', 'gorges'),
  ('de', 'burg', 'category', 'sights'), ('de', 'schloss', 'category', 'sights'), ('de', 'museum', 'category', 'sights'),
  ('de', 'kirche', 'category', 'sights'), ('de', 'kultur', 'category', 'sights'),
  ('de', 'park', 'category', 'hills'), ('de', 'garten', 'category', 'hills'),
  ('de', 'seilbahn', 'category', 'action'), ('de', 'gondel', 'category', 'action'), ('de', 'bergbahn', 'category', 'action'),
  ('de', 'panoramastraße', 'category', 'roads'), ('de', 'motorrad', 'category', 'roads'),
  ('de', 'regen', 'idea', 'regen'), ('de', 'schlechtwetter', 'idea', 'regen'), ('de', 'regenwetter', 'idea', 'regen'),
  ('de', 'kinder', 'idea', 'kinder'), ('de', 'familie', 'idea', 'kinder'),
  ('de', 'audiotour', 'idea', 'touren'), ('de', 'führung', 'idea', 'touren'), ('de', 'veranstaltung', 'idea', 'events'),
  -- Englisch
  ('en', 'swim', 'category', 'lakes'), ('en', 'swimming', 'category', 'lakes'), ('en', 'lake', 'category', 'lakes'),
  ('en', 'lakes', 'category', 'lakes'), ('en', 'hike', 'category', 'hike-ez'), ('en', 'hike', 'category', 'hike-hard'),
  ('en', 'hiking', 'category', 'hike-ez'), ('en', 'hiking', 'category', 'hike-hard'), ('en', 'summit', 'category', 'hike-hard'),
  ('en', 'food', 'category', 'food'), ('en', 'eat', 'category', 'food'), ('en', 'restaurant', 'category', 'food'),
  ('en', 'coffee', 'category', 'food'), ('en', 'beer', 'category', 'food'), ('en', 'view', 'category', 'view'),
  ('en', 'viewpoint', 'category', 'view'), ('en', 'sunset', 'category', 'view'), ('en', 'gorge', 'category', 'gorges'),
  ('en', 'waterfall', 'category', 'gorges'), ('en', 'castle', 'category', 'sights'), ('en', 'museum', 'category', 'sights'),
  ('en', 'church', 'category', 'sights'), ('en', 'garden', 'category', 'hills'), ('en', 'gondola', 'category', 'action'),
  ('en', 'rain', 'idea', 'regen'), ('en', 'rainy', 'idea', 'regen'), ('en', 'kids', 'idea', 'kinder'),
  ('en', 'family', 'idea', 'kinder'), ('en', 'audio', 'idea', 'touren'), ('en', 'events', 'idea', 'events'),
  -- Jede Sprache: Mundart und Orte, die Reisende anders schreiben
  ('*', 'bodn', 'category', 'lakes'), ('*', 'hüttn', 'category', 'food'), ('*', 'jausn', 'category', 'food'),
  ('*', 'gastein', 'region', 'pongau'), ('*', 'kaprun', 'region', 'pinzgau'), ('*', 'glockner', 'region', 'pinzgau'),
  ('*', 'grossglockner', 'region', 'pinzgau'), ('*', 'wolfgangsee', 'region', 'salzkammergut'),
  ('*', 'hochkönig', 'region', 'tennengau'),
  ('*', 'altstadt', 'region', 'stadt'), ('*', 'salzburg', 'region', 'stadt')
) as v(lang, term, kind, target)
on conflict do nothing;

-- ── Die Suche ────────────────────────────────────────────────────────────────────────────
-- Antwort: { spots: [{slug, match: title|text|category|region, snippet}], locked_count, regions: [key], ideas: [key],
--            categories: [key] }. Spots nur, die der Betrachter sehen darf; gesperrte nur als Anzahl.
create or replace function public.search_explore(
  p_lang          text,
  p_query         text,
  p_season        text    default null,
  p_can_see_pro   boolean default false,
  p_limit         integer default 8
) returns jsonb
language plpgsql stable security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
  v_lang    text    := case when p_lang ~ '^[a-z]{2}$' then p_lang else 'de' end;
  v_season  text    := case when p_season in ('summer', 'winter') then p_season end;
  v_pro     boolean := coalesce(p_can_see_pro, false);
  v_lim     integer := least(greatest(coalesce(p_limit, 8), 1), 20);
  v_q       text;
  v_tok     text[];
  v_cat_tok text[];
  v_place   text[];
  v_long    text;
  v_cats    text[];
  v_regs    text[];
  v_ideas   text[];
  v_spots   jsonb;
  v_locked  integer;
begin
  -- Höchstens 60 Zeichen, gefaltet; alles außer a-z, 0-9 und Nicht-ASCII wird Leerzeichen. Danach enthält kein
  -- Suchwort mehr Zeichen, die in LIKE oder einem regulären Ausdruck etwas bedeuten.
  v_q := btrim(regexp_replace(public.sg_fold(left(coalesce(p_query, ''), 60)),
                              '[\x01-\x2f\x3a-\x60\x7b-\x7f]+', ' ', 'g'));
  select coalesce(array_agg(t), '{}') into v_tok
    from (select t from regexp_split_to_table(v_q, '\s+') as t where char_length(t) >= 2 limit 6) x;

  if cardinality(v_tok) = 0 then
    return jsonb_build_object('spots', '[]'::jsonb, 'locked_count', 0, 'regions', '[]'::jsonb,
                              'ideas', '[]'::jsonb, 'categories', '[]'::jsonb);
  end if;
  select t into v_long from unnest(v_tok) t order by char_length(t) desc limit 1;

  -- 1. Orte: Kern des Ortsnamens ohne Zusatz ("Hof bei Salzburg" -> "hof"), ganzes Wort oder Tippfehler ab 4 Zeichen.
  --    Die Wörter getroffener Orte merken: "Bad Gastein" und "Zell am See" sollen nicht über "bad"/"see" alle Seen
  --    als Kategorie ziehen.
  select coalesce(array_agg(distinct ar.region_key), '{}'),
         coalesce(array_agg(distinct w) filter (where w <> ''), '{}')
    into v_regs, v_place
    from explore_area_regions ar
    cross join lateral (select public.sg_fold(ar.area) as full_name) f
    cross join lateral (select regexp_replace(f.full_name, '\s+(bei|am|an der|an|im|in)\s.*$', '') as core) c
    cross join lateral regexp_split_to_table(f.full_name, '[^a-z0-9]+') as w
   where exists (select 1 from unnest(v_tok) tok
                  where char_length(tok) >= 4
                    and (tok = any (regexp_split_to_array(c.core, '[^a-z0-9]+'))
                         or similarity(c.core, tok) >= 0.6));

  -- 2. Regionsnamen in der Sprache des Betrachters und auf Deutsch. Wörter, die selbst eine Kategorie sind, zählen
  --    hier nicht: "Seen" soll alle Seen finden, nicht die Region "Salzkammergut & Seen".
  v_regs := v_regs || coalesce((
    select array_agg(r.key)
      from explore_regions r
     where r.is_active
       and exists (select 1 from unnest(v_tok) tok
                    where char_length(tok) >= 4
                      and not exists (select 1 from search_terms st
                                       where st.term = tok and st.target_kind = 'category' and st.lang in (v_lang, '*'))
                      and (public.sg_token_hit(public.sg_fold(coalesce(r.texts -> v_lang ->> 'name', '')), tok)
                           or public.sg_token_hit(public.sg_fold(r.texts -> 'de' ->> 'name'), tok)))), '{}');

  -- 3. Suchbegriffe (Synonyme, Mundart) nur mit den Wörtern, die nicht schon zu einem getroffenen Ort gehören.
  --    Ganzes Wort; angefangenes Wort ab 4 Zeichen, höchstens 2 Zeichen kürzer ("schwimm" -> "schwimmen", nicht
  --    "berg" -> "bergsee"); Tippfehler ab 4 Zeichen bei fast gleicher Länge.
  select coalesce(array_agg(t), '{}') into v_cat_tok
    from unnest(v_tok) t where not (t = any (v_place));
  select coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'category'), '{}'),
         v_regs || coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'region'), '{}'),
         coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'idea'), '{}')
    into v_cats, v_regs, v_ideas
    from search_terms st
   where st.lang in (v_lang, '*')
     and exists (select 1 from unnest(v_cat_tok) tok
                  where st.term = tok
                     or (char_length(tok) >= 4 and st.term like tok || '%'
                         and char_length(st.term) - char_length(tok) <= 2)
                     -- Tippfehler: ähnlich UND fast gleich lang, sonst wäre "berg" schon "bergsee"
                     or (char_length(tok) >= 4 and abs(char_length(st.term) - char_length(tok)) <= 2
                         and similarity(st.term, tok) >= 0.5)
                     -- kurzer Tippfehler mit gleichem Anfang: "badn" -> "baden"
                     or (char_length(tok) >= 4 and abs(char_length(st.term) - char_length(tok)) <= 1
                         and left(st.term, 2) = left(tok, 2) and similarity(st.term, tok) >= 0.35));
  v_regs := coalesce(v_regs, '{}');

  select coalesce(array_agg(distinct x), '{}') into v_regs
    from unnest(v_regs) x where exists (select 1 from explore_regions r where r.key = x and r.is_active);

  -- Kategorien gibt es je Saison (food im Sommer und im Winter, view nur im Winter): nur die der Saison.
  select coalesce(array_agg(distinct x), '{}') into v_cats
    from unnest(v_cats) x
   where exists (select 1 from categories k where k.key = x and (v_season is null or k.season = v_season));

  -- Ideen über ihren Titel und die Suchbegriffe, nur aktive der Saison.
  v_ideas := v_ideas || coalesce((
    select array_agg(i.key) from explore_ideas i
     where i.placement = 'ideas'
       and exists (select 1 from unnest(v_tok) tok
                    where char_length(tok) >= 4
                      and (public.sg_token_hit(public.sg_fold(coalesce(i.texts -> v_lang ->> 'title', '')), tok)
                           or public.sg_token_hit(public.sg_fold(i.texts -> 'de' ->> 'title'), tok)))), '{}');
  select coalesce(array_agg(distinct x), '{}') into v_ideas
    from unnest(v_ideas) x
   where exists (select 1 from explore_ideas i
                  where i.key = x and i.is_active and i.placement = 'ideas'
                    and (v_season is null or v_season = any (i.seasons)));

  -- Sichtbare Spots: freie, für Pro-Betrachter auch Pro. Sprache des Betrachters, dazu Deutsch (Ortsnamen,
  -- Rückfall). Ein Ausschnitt kommt nur aus der Sprache des Betrachters.
  with cand as (
    select s.id, s.slug, s.area, t.lang, t.title,
           public.sg_fold(t.title) as f_title,
           public.sg_fold(t.title || ' ' || coalesce(t.short_desc, '')) as f_head,
           public.sg_fold(coalesce(t.general, '') || ' ' ||
                          coalesce(t.section_a, '') || ' ' || coalesce(t.section_b, '') || ' ' ||
                          coalesce(t.location_text, '') || ' ' || coalesce(t.insider_tip, '')) as f_body,
           t.short_desc, t.general, t.section_a, t.section_b, t.location_text, t.insider_tip
      from spots s
      join spot_translations t on t.spot_id = s.id
     where s.status = 'published'
       and (v_season is null or v_season = any (s.seasons))
       and (s.is_pro = false or v_pro)
       and t.lang in (v_lang, 'de')
  ), cat_ids as (
    select distinct sc.spot_id
      from spot_categories sc join categories k on k.id = sc.category_id
     where k.key = any (v_cats) and (v_season is null or k.season = v_season)
  ), scored as (
    -- "not exists … where not" hört beim ersten fehlenden Wort auf (bool_and prüfte jedes Wort).
    select c.*,
           not exists (select 1 from unnest(v_tok) tok where not public.sg_token_hit(c.f_title, tok)) as in_title,
           not exists (select 1 from unnest(v_tok) tok
                        where not (public.sg_token_hit(c.f_head, tok) or public.sg_token_in(c.f_body, tok))) as in_text,
           c.id in (select spot_id from cat_ids) as in_cat,
           exists (select 1 from explore_area_regions ar where ar.area = c.area and ar.region_key = any (v_regs)) as in_reg
      from cand c
  ), ranked as (
    -- Punkte addieren sich: ein See, der "See" auch im Text hat, steht vor einem Text, der nur "kein See" sagt.
    -- Kategorie UND Region gesucht ("wandern pongau"): ohne Treffer im Titel oder Text müssen beide passen, wie
    -- bei der Zahl der Geheimtipps unten. Sonst kämen Wanderungen aus der Stadt und Spots aus Pongau ohne Wanderung.
    select s.*,
           case when s.in_title then 3.0 when s.in_text then 2.0 else 0 end
           + case when s.in_cat then 1.5 else 0 end
           + case when s.in_reg then 1.0 else 0 end
           + case when s.lang = v_lang then 0.01 else 0 end as score,
           s.in_title or s.in_text
             or (case when cardinality(v_cats) > 0 and cardinality(v_regs) > 0 then s.in_cat and s.in_reg
                      else s.in_cat or s.in_reg end) as keep
      from scored s
  ), best as (
    select distinct on (id) * from ranked where keep order by id, score desc
  ), top as (
    select * from best order by score desc, title limit v_lim
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', t.slug,
           'match', case when t.in_title then 'title' when t.in_text then 'text'
                         when t.in_cat then 'category' else 'region' end,
           'snippet', case when not t.in_title and t.in_text and t.lang = v_lang then
                        coalesce(public.sg_snippet(t.short_desc, v_long), public.sg_snippet(t.general, v_long),
                                 public.sg_snippet(t.section_a, v_long), public.sg_snippet(t.section_b, v_long),
                                 public.sg_snippet(t.location_text, v_long), public.sg_snippet(t.insider_tip, v_long))
                      end)
         order by t.score desc, t.title), '[]'::jsonb)
    into v_spots
    from top t;

  -- Gesperrte Geheimtipps: NUR Anzahl, NUR über Kategorie und Region. Titel und Text werden nicht angesehen.
  if v_pro then
    v_locked := 0;
  else
    select count(distinct s.id) into v_locked
      from spots s
     where s.status = 'published'
       and s.is_pro
       and (v_season is null or v_season = any (s.seasons))
       -- Kategorie und Region gesucht: beide müssen passen; sonst das eine, das gesucht wurde.
       and (cardinality(v_cats) > 0 or cardinality(v_regs) > 0)
       and (cardinality(v_cats) = 0
            or s.id in (select sc.spot_id from spot_categories sc join categories k on k.id = sc.category_id
                         where k.key = any (v_cats) and (v_season is null or k.season = v_season)))
       and (cardinality(v_regs) = 0
            or exists (select 1 from explore_area_regions ar where ar.area = s.area and ar.region_key = any (v_regs)));
  end if;

  return jsonb_build_object('spots', v_spots, 'locked_count', v_locked, 'regions', to_jsonb(v_regs),
                            'ideas', to_jsonb(v_ideas), 'categories', to_jsonb(v_cats));
end
$fn$;

revoke all on function public.search_explore(text, text, text, boolean, integer) from public, anon, authenticated;
grant execute on function public.search_explore(text, text, text, boolean, integer) to service_role;
