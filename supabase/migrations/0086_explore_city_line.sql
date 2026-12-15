-- 0086: Zeile der Stadt-Kachel in Entdecken (Anton 15.12.2026). „Altstadt und Hausberge" war ungenau: Zur Stadt
-- gehören auch Hellbrunn, Gaisberg und Hangar-7. Neu „Stadt & Berge", kurz genug für die 128 px breite Kachel am
-- kleinsten Handy. Überall „Berge" (nicht „Hügel"), wie im Deutschen. Nur die Zeile der Stadt, alle anderen Felder in texts bleiben.
--
-- Nur Daten. Darf erneut eingespielt werden. Reihenfolge: nach 0085; der Code braucht sie nicht.

begin;

update public.explore_regions r
   set texts = (
         select coalesce(jsonb_object_agg(l.key, coalesce(r.texts -> l.key, '{}'::jsonb) || l.value), '{}'::jsonb)
           from jsonb_each(v.texts) l
       ) || (select coalesce(jsonb_object_agg(o.key, o.value), '{}'::jsonb)
               from jsonb_each(r.texts) o where not v.texts ? o.key),
       updated_at = now()
  from (values
    ('stadt', $j${
      "de": {"line": "Stadt & Berge"},
      "en": {"line": "City & mountains"},
      "it": {"line": "Città e montagne"},
      "fr": {"line": "Ville et montagnes"},
      "es": {"line": "Ciudad y montañas"},
      "pt": {"line": "Cidade e montanhas"},
      "nl": {"line": "Stad en bergen"},
      "pl": {"line": "Miasto i góry"},
      "cs": {"line": "Město a hory"},
      "sk": {"line": "Mesto a hory"},
      "hu": {"line": "Város és hegyek"},
      "zh": {"line": "城区与群山"},
      "ko": {"line": "시내와 산"}
    }$j$::jsonb)
  ) as v(key, texts)
 where r.key = v.key;

commit;
