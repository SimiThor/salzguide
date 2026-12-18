-- 0090: Suche versteht echte Wörter (Anton 17.12.2026: „testen mit Suchbegriffen, die jemand wirklich benutzen würde“).
--
-- Live gemessen: Im Winter fanden „wandern“, „skifahren“, „almhütte“, „regen“, „geheimtipp“ nichts, im Sommer
-- „aussicht“ und „fotospot“ keine Kategorie. Ursachen und was sich ändert:
--  1. Suchbegriffe zeigen auf Kategorie-Schlüssel einer Saison. Aussicht heisst im Winter view, im Sommer sights:
--     Jeder Begriff für view zeigt jetzt auch auf sights (alle Sprachen auf einmal, aus der Tabelle selbst).
--  2. Ski-Wörter (skifahren, piste, lift …) zeigen auf action (Winter: Bergbahnen).
--  3. Zusammengesetzte Wörter: „almhütte“ endet auf den Begriff „hütte“ und findet jetzt Essen & Hütten.
--  4. Die Spots einer getroffenen Idee zählen als Treffer, auch wenn die Idee in der Saison nicht auf der Startseite
--     steht: „regen“ zeigt im Winter die Drinnen-Spots von „Wenn es regnet“ (Anton: „Drinnen-Spots zeigen“).
--  5. „Geheimtipp“ (neues Ziel secrets): mit Pro die Geheimtipps der Saison, sonst ihre Anzahl (Anton: „Geheimtipps
--     zeigen“). Gesperrte bleiben wie immer nur eine Zahl, nie Titel oder Text.
-- Bewusst NICHT: rodeln, langlaufen, eislaufen, radtour. Dafür gibt es keinen passenden Spot; nie Scheintreffer.
--
-- Nach dem Review (17.12.2026, vor dem ersten Einspielen): Eine Idee zählt wie eine Kategorie („regen pinzgau“ nur
-- Pinzgau); „Geheimtipp“ ändert für Gäste die Treffer nicht, zeigt nur zusätzlich die Zahl; das Wort selbst wird
-- für Pro nicht im Titel gesucht; Zusammensetzungen erst ab 5 Zeichen („overview“ ist keine Aussicht).
--
-- Thermen (Anton 18.12.2026: „schwimmen“ im Winter fand nichts, die Alpentherme gibt es aber): Neues Ziel title,
-- ein Suchbegriff zeigt auf ein Wort im Spot-Namen. baden, schwimmen, hallenbad … finden Spots mit „therm“ im Namen.
-- Im Sommer bleiben die Seen vorn (gleiche Punkte wie eine Kategorie), im Winter ist die Therme die Antwort.
--
-- Reihenfolge: vor dem Merge des Codes (der Code ändert sich dafür nicht, nur das Prüf-Skript). Wiederholbar.

-- ── Ziel „secrets“ erlauben ────────────────────────────────────────────────────────────────────────────
alter table public.search_terms drop constraint if exists search_terms_target_kind_check;
alter table public.search_terms add constraint search_terms_target_kind_check
  check (target_kind in ('category', 'region', 'idea', 'secrets', 'title'));

-- ── Neue Suchbegriffe ────────────────────────────────────────────────────────────────────────────────
-- Aussicht in beiden Saisonen: was auf view zeigt, zeigt auch auf sights (Sommer). Jede Sprache.
insert into public.search_terms (lang, term, target_kind, target_key)
select lang, term, 'category', 'sights' from public.search_terms
 where target_kind = 'category' and target_key = 'view'
on conflict do nothing;

insert into public.search_terms (lang, term, target_kind, target_key)
select v.lang, public.sg_fold(v.term), v.kind, v.target
from (values
  -- Ski und Berg im Winter
  ('de', 'skifahren', 'category', 'action'), ('de', 'skifahrn', 'category', 'action'), ('de', 'skigebiet', 'category', 'action'),
  ('de', 'piste', 'category', 'action'), ('de', 'pisten', 'category', 'action'), ('de', 'skilift', 'category', 'action'),
  ('de', 'lift', 'category', 'action'), ('de', 'sessellift', 'category', 'action'), ('de', 'gondelbahn', 'category', 'action'),
  ('*', 'ski', 'category', 'action'),
  ('en', 'skiing', 'category', 'action'), ('en', 'slopes', 'category', 'action'), ('en', 'chairlift', 'category', 'action'),
  -- Essen: Wirtshaus und Gasthof
  ('de', 'gasthaus', 'category', 'food'), ('de', 'gasthof', 'category', 'food'), ('de', 'wirtshaus', 'category', 'food'),
  ('de', 'mittagessen', 'category', 'food'), ('de', 'abendessen', 'category', 'food'), ('de', 'kuchen', 'category', 'food'),
  ('en', 'lunch', 'category', 'food'), ('en', 'dinner', 'category', 'food'), ('en', 'hut', 'category', 'food'),
  -- Drinnen = Regen-Idee
  ('de', 'drinnen', 'idea', 'regen'), ('de', 'indoor', 'idea', 'regen'), ('en', 'indoor', 'idea', 'regen'),
  -- Thermen: Wort im Spot-Namen (Alpentherme, Felsentherme, Thermalbad)
  ('de', 'baden', 'title', 'therm'), ('de', 'schwimmen', 'title', 'therm'), ('de', 'schwimmbad', 'title', 'therm'),
  ('de', 'hallenbad', 'title', 'therm'), ('de', 'thermalbad', 'title', 'therm'), ('de', 'thermen', 'title', 'therm'),
  ('de', 'therme', 'title', 'therm'), ('de', 'wellness', 'title', 'therm'), ('de', 'bodn', 'title', 'therm'),
  ('en', 'swimming', 'title', 'therm'), ('en', 'swim', 'title', 'therm'), ('en', 'spa', 'title', 'therm'),
  ('en', 'thermal', 'title', 'therm'), ('en', 'pool', 'title', 'therm'),
  -- Geheimtipps
  ('de', 'geheimtipp', 'secrets', 'pro'), ('de', 'geheimtipps', 'secrets', 'pro'), ('de', 'geheimtip', 'secrets', 'pro'),
  ('de', 'insidertipp', 'secrets', 'pro'), ('de', 'insidertipps', 'secrets', 'pro'),
  ('en', 'secret', 'secrets', 'pro'), ('en', 'secrets', 'secrets', 'pro')
) as v(lang, term, kind, target)
on conflict do nothing;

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
  v_idea_all text[];
  v_secrets boolean;
  v_txt_tok text[];
  v_title_words text[];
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
                                       where st.term = tok and st.target_kind = 'category' and st.lang in (v_lang, 'en', '*'))
                      and (public.sg_token_hit(public.sg_fold(coalesce(r.texts -> v_lang ->> 'name', '')), tok)
                           or public.sg_token_hit(public.sg_fold(r.texts -> 'de' ->> 'name'), tok)))), '{}');

  -- 3. Suchbegriffe (Synonyme, Mundart) nur mit den Wörtern, die nicht schon zu einem getroffenen Ort gehören.
  --    Ganzes Wort; angefangenes Wort ab 4 Zeichen, höchstens 2 Zeichen kürzer ("schwimm" -> "schwimmen", nicht
  --    "berg" -> "bergsee"); Tippfehler ab 4 Zeichen bei fast gleicher Länge.
  select coalesce(array_agg(t), '{}') into v_cat_tok
    from unnest(v_tok) t where not (t = any (v_place));
  select coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'category'), '{}'),
         v_regs || coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'region'), '{}'),
         coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'idea'), '{}'),
         coalesce(bool_or(st.target_kind = 'secrets'), false),
         coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'title'), '{}')
    into v_cats, v_regs, v_ideas, v_secrets, v_title_words
    from search_terms st
   where (st.lang = 'en' and v_lang <> 'en' and st.term = any (v_cat_tok))
      or (st.lang in (v_lang, '*')
     and exists (select 1 from unnest(v_cat_tok) tok
                  where st.term = tok
                     or (char_length(tok) >= 4 and st.term like tok || '%'
                         and char_length(st.term) - char_length(tok) <= 2)
                     -- Tippfehler: ähnlich UND fast gleich lang, sonst wäre "berg" schon "bergsee"
                     or (char_length(tok) >= 4 and abs(char_length(st.term) - char_length(tok)) <= 2
                         and similarity(st.term, tok) >= 0.5)
                     -- kurzer Tippfehler mit gleichem Anfang: "badn" -> "baden"
                     or (char_length(tok) >= 4 and abs(char_length(st.term) - char_length(tok)) <= 1
                         and left(st.term, 2) = left(tok, 2) and similarity(st.term, tok) >= 0.35)
                     -- 0090: zusammengesetztes Wort, das auf einen Suchbegriff endet: "almhütte", "berghütte" ->
                     -- "hütte", "winterwandern" -> "wandern". Der Begriff hat mindestens 4 Zeichen und davor stehen
                     -- mindestens 3 ("bergsee" bleibt beim eigenen Begriff, "see" ist zu kurz). Ab 5 Zeichen: "park",
                     -- "view", "rain" fänden sonst "tierpark", "overview", "terrain".
                     -- Nur, wenn das Wort nicht selbst ein Begriff ist: "salzburg" endet auf "burg", meint aber die Stadt.
                     or (char_length(st.term) >= 5 and char_length(tok) >= char_length(st.term) + 3
                         and right(tok, char_length(st.term)) = st.term
                         and not exists (select 1 from search_terms own where own.term = tok))));
  v_secrets := coalesce(v_secrets, false);
  -- Pro sucht "geheimtipp hintersee": Titel und Text nur mit "hintersee", das Wort Geheimtipp steht in keinem Titel.
  -- Für Gäste bleibt jedes Wort, wie es ist (ein freier Spot darf "Geheimtipp" im Namen tragen).
  select coalesce(array_agg(tok), '{}') into v_txt_tok
    from unnest(v_tok) tok
   where not (v_secrets and v_pro and exists (select 1 from search_terms st
                                     where st.target_kind = 'secrets'
                                       and (st.term = tok
                                            or (char_length(tok) >= 4 and abs(char_length(st.term) - char_length(tok)) <= 2
                                                and similarity(st.term, tok) >= 0.5))));
  v_regs := coalesce(v_regs, '{}');

  select coalesce(array_agg(distinct x), '{}') into v_regs
    from unnest(v_regs) x where exists (select 1 from explore_regions r where r.key = x and r.is_active);

  -- Kategorien gibt es je Saison (food im Sommer und im Winter, view nur im Winter): nur die der Saison.
  select coalesce(array_agg(distinct x), '{}') into v_cats
    from unnest(v_cats) x
   where exists (select 1 from categories k where k.key = x and (v_season is null or k.season = v_season));

  -- 0090: Die Spots einer getroffenen Idee zählen als Treffer, auch wenn die Idee selbst in dieser Saison nicht auf
  -- der Startseite steht (Anton 17.12.2026: „regen“ im Winter zeigt die Drinnen-Spots der Idee „Wenn es regnet“, die
  -- es im Winter gibt). Darum hier alle getroffenen merken, bevor nach Saison und aktiv gefiltert wird.
  v_idea_all := coalesce(v_ideas, '{}');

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
    select s.id, s.slug, s.area, s.is_pro, t.lang, t.title,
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
  ), idea_ids as (
    select distinct eis.spot_id from explore_idea_spots eis where eis.idea_key = any (v_idea_all)
  ), scored as (
    -- "not exists … where not" hört beim ersten fehlenden Wort auf (bool_and prüfte jedes Wort).
    select c.*,
           cardinality(v_txt_tok) > 0
             and not exists (select 1 from unnest(v_txt_tok) tok where not public.sg_token_hit(c.f_title, tok)) as in_title,
           cardinality(v_txt_tok) > 0
             and not exists (select 1 from unnest(v_txt_tok) tok
                              where not (public.sg_token_hit(c.f_head, tok) or public.sg_token_in(c.f_body, tok))) as in_text,
           c.id in (select spot_id from cat_ids) as in_cat,
           c.id in (select spot_id from idea_ids) as in_idea,
           exists (select 1 from unnest(v_title_words) w where position(w in c.f_title) > 0) as in_alias,
           exists (select 1 from explore_area_regions ar where ar.area = c.area and ar.region_key = any (v_regs)) as in_reg
      from cand c
  ), ranked as (
    -- Punkte addieren sich: ein See, der "See" auch im Text hat, steht vor einem Text, der nur "kein See" sagt.
    -- Kategorie UND Region gesucht ("wandern pongau"): ohne Treffer im Titel oder Text müssen beide passen, wie
    -- bei der Zahl der Geheimtipps unten. Sonst kämen Wanderungen aus der Stadt und Spots aus Pongau ohne Wanderung.
    -- 0090: Spots einer Idee (von Hand ausgewählt) zählen wie eine Kategorie, auch mit Region nur die passenden, und
    -- stehen vor einem Zufallstreffer im Text ("nach Regen rutschig").
    -- "Geheimtipp" gesucht (Begriff mit Ziel secrets): Pro sieht nur die Geheimtipps, die zum Rest der Suche passen
    -- (allein: alle der Saison). Für Gäste ändert das Wort die Treffer nicht, unten kommt nur die Zahl dazu.
    select s.*,
           case when s.in_title then 3.0 when s.in_text then 2.0 else 0 end
           + case when s.in_cat then 1.5 else 0 end
           + case when s.in_reg then 1.0 else 0 end
           + case when s.in_idea then 2.5 else 0 end
           + case when s.in_alias then 1.5 else 0 end
           + case when s.lang = v_lang then 0.01 else 0 end as score,
           (not (v_secrets and v_pro) or s.is_pro)
           and (
             (v_secrets and v_pro and cardinality(v_txt_tok) = 0)
             or s.in_title or s.in_text
             or (case when (cardinality(v_cats) > 0 or cardinality(v_idea_all) > 0 or cardinality(v_title_words) > 0)
                           and cardinality(v_regs) > 0
                        then (s.in_cat or s.in_idea or s.in_alias) and s.in_reg
                      else s.in_cat or s.in_idea or s.in_alias or s.in_reg end)
           ) as keep
      from scored s
  ), best as (
    select distinct on (id) * from ranked where keep order by id, score desc
  ), top as (
    select * from best order by score desc, title limit v_lim
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', t.slug,
           'match', case when t.in_title then 'title' when t.in_text then 'text'
                         when t.in_cat or t.in_idea or t.in_alias or (v_secrets and not t.in_reg) then 'category'
                         else 'region' end,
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
       -- Kategorie und Region gesucht: beide müssen passen; sonst das eine, das gesucht wurde. "Geheimtipp" allein
       -- (0090) zählt alle Geheimtipps der Saison.
       and (v_secrets or cardinality(v_cats) > 0 or cardinality(v_regs) > 0)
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
