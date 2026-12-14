-- 0085: Regionen in Entdecken = die Gaue (Anton 14.12.2026). Statt "Gastein & Pongau" oder "Tennengau & Werfen" heissen
-- sie wie auf der Landkarte: Stadt Salzburg, Flachgau, Tennengau, Pongau, Pinzgau, Lungau. Bekannte Orte (Gastein,
-- Wolfgangsee, Kaprun) stehen in der Zeile darunter und bleiben über die Suche erreichbar (Ortsnamen, search_terms).
--
-- Die Orte gehören jetzt zu ihrem echten Gau:
--   * Werfen, Pfarrwerfen, Werfenweng, Bischofshofen, Mühlbach am Hochkönig, Hochkönig, St. Martin am Tennengebirge
--     -> Pongau (vorher Tennengau)
--   * Dienten am Hochkönig -> Pinzgau (vorher Tennengau)
--   * Anif, Anthering, Bergheim, Elsbethen, Eugendorf, Großgmain, Grödig, Hallwang, Untersberg, Wals-Siezenheim
--     -> Flachgau (vorher Stadt). Gaisberg und Heuberg bleiben Stadt: Hausberge, über die Stadtgrenze hinweg.
-- Der Schlüssel "salzkammergut" bleibt (Adressen /region/salzkammergut, App, Suchwörter), nur Name und Zeile ändern sich.
-- Mondsee und St. Wolfgang (Oberösterreich) bleiben beim Flachgau, ihrem nächsten Gau.
--
-- Die Stadt behält ihren Namen, bekommt aber eine kurze Zeile: Sie steht auf ihrer Kachel (keine Fahrzeit), und die
-- Kachel ist am kleinsten Handy nur 128 px breit.
--
-- Nur Daten. Darf erneut eingespielt werden. Name und Zeile werden je Sprache überschrieben (das ist der Zweck),
-- alle anderen Felder in texts bleiben. Reihenfolge: nach 0084, vor dem Merge (der Code braucht sie nicht, die Seite
-- zeigt einfach die neuen Namen).

begin;

-- ── Namen und Zeilen in allen 13 Sprachen ──────────────────────────────────────────────────────────────────────
update public.explore_regions r
   set texts = (
         select coalesce(jsonb_object_agg(l.key, coalesce(r.texts -> l.key, '{}'::jsonb) || l.value), '{}'::jsonb)
           from jsonb_each(v.texts) l
       ) || (select coalesce(jsonb_object_agg(o.key, o.value), '{}'::jsonb)
               from jsonb_each(r.texts) o where not v.texts ? o.key),
       updated_at = now()
  from (values
    ('stadt', $j${
      "de": {"line": "Altstadt und Hausberge"},
      "en": {"line": "Old town and hills"},
      "it": {"line": "Centro storico e colline"},
      "fr": {"line": "Vieille ville et collines"},
      "es": {"line": "Casco antiguo y colinas"},
      "pt": {"line": "Centro histórico e colinas"},
      "nl": {"line": "Oude stad en huisbergen"},
      "pl": {"line": "Stare miasto i wzgórza"},
      "cs": {"line": "Staré město a vrchy"},
      "sk": {"line": "Staré mesto a vrchy"},
      "hu": {"line": "Óváros és hegyek"},
      "zh": {"line": "老城与近郊山丘"},
      "ko": {"line": "구시가지와 근교 산"}
    }$j$::jsonb),
    ('salzkammergut', $j${
      "de": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee und das Seenland"},
      "en": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee and the lake district"},
      "it": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee e la regione dei laghi"},
      "fr": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee et la région des lacs"},
      "es": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee y la región de los lagos"},
      "pt": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee e a região dos lagos"},
      "nl": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee en het merengebied"},
      "pl": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee i kraina jezior"},
      "cs": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee a jezerní kraj"},
      "sk": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee a jazerný kraj"},
      "hu": {"name": "Flachgau", "line": "Wolfgangsee, Fuschlsee és a tóvidék"},
      "zh": {"name": "弗拉赫高", "line": "沃尔夫冈湖、富施尔湖和湖区"},
      "ko": {"name": "플라흐가우", "line": "볼프강 호수, 푸슐 호수, 호수 지대"}
    }$j$::jsonb),
    ('tennengau', $j${
      "de": {"name": "Tennengau", "line": "Salzbergwerk, Klammen und Almen"},
      "en": {"name": "Tennengau", "line": "Salt mine, gorges and alpine pastures"},
      "it": {"name": "Tennengau", "line": "Miniera di sale, gole e alpeggi"},
      "fr": {"name": "Tennengau", "line": "Mine de sel, gorges et alpages"},
      "es": {"name": "Tennengau", "line": "Mina de sal, gargantas y prados alpinos"},
      "pt": {"name": "Tennengau", "line": "Mina de sal, desfiladeiros e pastagens alpinas"},
      "nl": {"name": "Tennengau", "line": "Zoutmijn, kloven en bergweiden"},
      "pl": {"name": "Tennengau", "line": "Kopalnia soli, wąwozy i hale"},
      "cs": {"name": "Tennengau", "line": "Solný důl, soutěsky a horské pastviny"},
      "sk": {"name": "Tennengau", "line": "Soľná baňa, rokliny a salaše"},
      "hu": {"name": "Tennengau", "line": "Sóbánya, szurdokok és havasi legelők"},
      "zh": {"name": "特能高", "line": "盐矿、峡谷和高山牧场"},
      "ko": {"name": "테넨가우", "line": "소금 광산, 협곡, 알프스 목초지"}
    }$j$::jsonb),
    ('pongau', $j${
      "de": {"name": "Pongau", "line": "Gastein, Burg Hohenwerfen und der Hochkönig"},
      "en": {"name": "Pongau", "line": "Gastein, Hohenwerfen Castle and the Hochkönig"},
      "it": {"name": "Pongau", "line": "Gastein, il castello di Hohenwerfen e l'Hochkönig"},
      "fr": {"name": "Pongau", "line": "Gastein, le château de Hohenwerfen et le Hochkönig"},
      "es": {"name": "Pongau", "line": "Gastein, el castillo de Hohenwerfen y el Hochkönig"},
      "pt": {"name": "Pongau", "line": "Gastein, o castelo de Hohenwerfen e o Hochkönig"},
      "nl": {"name": "Pongau", "line": "Gastein, burcht Hohenwerfen en de Hochkönig"},
      "pl": {"name": "Pongau", "line": "Gastein, zamek Hohenwerfen i Hochkönig"},
      "cs": {"name": "Pongau", "line": "Gastein, hrad Hohenwerfen a Hochkönig"},
      "sk": {"name": "Pongau", "line": "Gastein, hrad Hohenwerfen a Hochkönig"},
      "hu": {"name": "Pongau", "line": "Gastein, Hohenwerfen vára és a Hochkönig"},
      "zh": {"name": "蓬高", "line": "加施泰因、霍恩韦尔芬城堡和霍赫柯尼希山"},
      "ko": {"name": "퐁가우", "line": "가슈타인, 호엔베르펜 성, 호흐쾨니히"}
    }$j$::jsonb),
    ('pinzgau', $j${
      "de": {"name": "Pinzgau", "line": "Zell am See, Kaprun und der Großglockner"},
      "en": {"name": "Pinzgau", "line": "Zell am See, Kaprun and the Grossglockner"},
      "it": {"name": "Pinzgau", "line": "Zell am See, Kaprun e il Grossglockner"},
      "fr": {"name": "Pinzgau", "line": "Zell am See, Kaprun et le Grossglockner"},
      "es": {"name": "Pinzgau", "line": "Zell am See, Kaprun y el Grossglockner"},
      "pt": {"name": "Pinzgau", "line": "Zell am See, Kaprun e o Grossglockner"},
      "nl": {"name": "Pinzgau", "line": "Zell am See, Kaprun en de Grossglockner"},
      "pl": {"name": "Pinzgau", "line": "Zell am See, Kaprun i Grossglockner"},
      "cs": {"name": "Pinzgau", "line": "Zell am See, Kaprun a Grossglockner"},
      "sk": {"name": "Pinzgau", "line": "Zell am See, Kaprun a Grossglockner"},
      "hu": {"name": "Pinzgau", "line": "Zell am See, Kaprun és a Grossglockner"},
      "zh": {"name": "平茨高", "line": "滨湖采尔、卡普伦和大格洛克纳山"},
      "ko": {"name": "핀츠가우", "line": "첼 암 제, 카프룬, 그로스글로크너"}
    }$j$::jsonb)
  ) as v(key, texts)
 where r.key = v.key;

-- ── Orte ihrem Gau zuordnen ───────────────────────────────────────────────────────────────────────────────────
insert into public.explore_area_regions (area, region_key) values
  ('Werfen', 'pongau'), ('Pfarrwerfen', 'pongau'), ('Werfenweng', 'pongau'), ('Bischofshofen', 'pongau'),
  ('Mühlbach am Hochkönig', 'pongau'), ('Hochkönig', 'pongau'), ('St. Martin am Tennengebirge', 'pongau'),
  ('Dienten am Hochkönig', 'pinzgau'),
  ('Anif', 'salzkammergut'), ('Anthering', 'salzkammergut'), ('Bergheim', 'salzkammergut'),
  ('Elsbethen', 'salzkammergut'), ('Eugendorf', 'salzkammergut'), ('Großgmain', 'salzkammergut'),
  ('Grödig', 'salzkammergut'), ('Hallwang', 'salzkammergut'), ('Untersberg', 'salzkammergut'),
  ('Wals-Siezenheim', 'salzkammergut')
on conflict (area) do update set region_key = excluded.region_key;

-- Suchwort "Hochkönig" führt jetzt in den Pongau.
update public.search_terms set target_key = 'pongau'
 where target_kind = 'region' and target_key = 'tennengau' and term = public.sg_fold('hochkönig')
   and not exists (select 1 from public.search_terms t2
                    where t2.lang = search_terms.lang and t2.term = search_terms.term
                      and t2.target_kind = 'region' and t2.target_key = 'pongau');
delete from public.search_terms
 where target_kind = 'region' and target_key = 'tennengau' and term = public.sg_fold('hochkönig');

-- ── Titelbilder ───────────────────────────────────────────────────────────────────────────────────────────────
-- Die bisherigen Titelbilder des Tennengaus (Hochkeil, Burg Hohenwerfen) liegen jetzt im Pongau. Ein Titelbild muss
-- ein freier Spot DIESER Region sein, sonst zeigte die Kachel einen fremden Ort: Steht keiner fest, nimmt die Seite
-- den ersten Spot der Region (explore-feed.ts). Darum hier nur leeren, wo das Bild nicht mehr in der Region liegt.
update public.explore_regions r set cover_summer = null, updated_at = now()
 where r.cover_summer is not null
   and not exists (select 1 from public.spots s join public.explore_area_regions ar on ar.area = s.area
                    where s.id = r.cover_summer and ar.region_key = r.key);
update public.explore_regions r set cover_winter = null, updated_at = now()
 where r.cover_winter is not null
   and not exists (select 1 from public.spots s join public.explore_area_regions ar on ar.area = s.area
                    where s.id = r.cover_winter and ar.region_key = r.key);

-- ── Titelbild "Eine Stimme im Ohr" ──────────────────────────────────────────────────────────────────────────────
-- Die Kachel steht im Sommer und im Winter, ihr Titelbild (Kapuzinerberg) ist aber nur ein Sommer-Spot: Im Winter
-- fiel das Bild weg und nur das Emoji blieb (Anton 15.12.2026). Der Dom ist in beiden Saisonen frei und passt zu den
-- Hörtouren durch die Altstadt. Nur ändern, solange noch der Kapuzinerberg eingetragen ist (im Admin Gewähltes bleibt).
update public.explore_ideas i set cover_spot = d.id, updated_at = now()
  from public.spots d
 where i.key = 'touren' and d.slug = 'dom-zu-salzburg'
   and (i.cover_spot is null or i.cover_spot = (select k.id from public.spots k where k.slug = 'kapuzinerberg'));

commit;
