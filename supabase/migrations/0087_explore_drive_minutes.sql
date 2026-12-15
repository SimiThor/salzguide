-- 0087: Fahrzeiten der Gau-Kacheln in Entdecken (Anton 15.12.2026). Gemeint ist „ab Stadt Salzburg bis in den Gau",
-- also bis zum ersten größeren Ort, nicht bis zur Mitte oder zum nächsten Spot, gerundet auf 5 min. EIN fester
-- Wert je Gau, keine Berechnung: Er soll ein Gefühl für die Entfernung geben, neue Spots ändern ihn nie.
-- Flachgau 20, Tennengau 25 (Hallein), Pongau 40 (Werfen), Pinzgau 50 (Lofer), Lungau 70 (St. Michael).
-- Die Stadt bleibt ohne Zeit (null).
--
-- Nur Daten. Darf erneut eingespielt werden. Reihenfolge: nach 0085; der Code braucht sie nicht.

begin;

update public.explore_regions r
   set drive_minutes = v.minutes, updated_at = now()
  from (values
    ('salzkammergut', 20),
    ('tennengau',     25),
    ('pongau',        40),
    ('pinzgau',       50),
    ('lungau',        70)
  ) as v(key, minutes)
 where r.key = v.key;

commit;
