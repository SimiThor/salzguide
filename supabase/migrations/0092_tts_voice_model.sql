-- ═══════════════════════════════════════════════════════════════════════════════════════
--  0092: Das ElevenLabs-Modell JE STIMME (dazu Clone Strength fuer v4-Profi-Klone).
-- ═══════════════════════════════════════════════════════════════════════════════════════
--
-- WARUM: Bis hierher stand das Modell fest in lib/tts.ts (eleven_multilingual_v2). Antons
-- eigene Stimme (Profi-Klon, auf eleven_v4 trainiert) klingt mit v4 deutlich besser
-- (Hoervergleich 28.12.2026). Eine globale Umstellung haette aber Toni, die Standard- und
-- Navi-Stimme mit hunderten fertigen v2-Dateien, mitgezogen, und in einer Runde haetten alte
-- und neue Dateien hoerbar verschieden geklungen. Also gehoert das Modell zur Stimme.
--
-- Bestehende Stimmen bekommen den Standard eleven_multilingual_v2 und schicken damit exakt
-- dieselbe Anfrage wie vorher. Kein Datei-Hash aendert sich (der Hash ist nur der Text).
--
-- Nur Spalten, keine Daten: Antons Stimme wird im Admin angelegt, ihre ElevenLabs-ID kommt
-- nie ins Repo.

alter table public.tts_voices
  add column if not exists model text not null default 'eleven_multilingual_v2'
    check (model in ('eleven_multilingual_v2', 'eleven_v4')),
  add column if not exists clone_strength real
    check (clone_strength is null or clone_strength between 0 and 1);

comment on column public.tts_voices.model is 'ElevenLabs model_id dieser Stimme. v4 kennt nur stability und similarity (plus clone_strength), Stil und Tempo werden dann nicht geschickt.';
comment on column public.tts_voices.clone_strength is 'ElevenLabs voice_settings.clone_strength (0..1), nur eleven_v4 mit einem auf v4 trainierten Profi-Klon. NULL = nicht schicken.';
