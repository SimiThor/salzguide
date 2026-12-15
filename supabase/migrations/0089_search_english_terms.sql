-- 0089: Englische Suchwörter in jeder Sprache (Anton 15.12.2026: „food“ und „hike“ fanden auf Deutsch nichts).
--
-- Viele Gäste tippen englische Alltagswörter auch in der deutschen (oder polnischen, …) Oberfläche: „food“, „hike“,
-- „lake“, „kids“. Die Event-Suche versteht Deutsch und Englisch schon immer, die Spot-Suche nur die Sprache der Seite.
-- Jetzt zählen die englischen Suchbegriffe (search_terms, lang 'en') in jeder Sprache mit, aber NUR als ganzes Wort:
-- Die Tippfehler- und Anfangs-Regeln bleiben bei der eigenen Sprache, sonst würde aus dem deutschen „viel“ über
-- „view“ die Kategorie Aussicht.
--
-- Nur die Funktion ändert sich, gleiche Unterschrift, gleiche Rechte. Wiederholbar (create or replace).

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
         coalesce(array_agg(distinct st.target_key) filter (where st.target_kind = 'idea'), '{}')
    into v_cats, v_regs, v_ideas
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
                         and left(st.term, 2) = left(tok, 2) and similarity(st.term, tok) >= 0.35)));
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
