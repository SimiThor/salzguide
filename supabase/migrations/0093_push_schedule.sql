-- ═══════════════════════════════════════════════════════════════════════════════════════
--  0093: Der Fahrplan der Mitteilungen läuft in der Datenbank (pg_cron + pg_net).
-- ═══════════════════════════════════════════════════════════════════════════════════════
--
-- WARUM: Bis 29.12.2026 rief ein GitHub-Zeitplan die Routen push-plan und push-send auf. GitHub
-- startete ihn nur rund viermal am Tag und Stunden zu spät (Zeitpläne sind dort „best effort").
-- Eine Mitteilung darf höchstens zwei Stunden nach ihrer Sendezeit hinaus, also verfielen alle.
--
-- WIE: Ein Job alle 10 Minuten ruft push_cron_tick(). Was gerade dran ist, entscheidet die Wiener
-- Uhrzeit, damit die Sommerzeit nie eine Rolle spielt:
--   planen   07:10 07:40 08:10 (Versand 8:30)  ·  17:10 17:40 18:10 (Versand 18:30)
--   senden   alle 10 Minuten von 8:00 bis 20:50 (Ruhezeit ab 21 Uhr, lib/push/timing.ts)
-- Dreimal planen, weil die Wettervorhersage manchmal kurz ausfällt; Planen ist wiederholbar.
--
-- KEIN SCHLÜSSEL IN DER DATENBANK: Jeder Aufruf trägt ein eigenes Zufalls-Ticket, das nur fünf
-- Minuten und genau einmal gilt. Gespeichert wird nur der Hash. Der Server löst es mit
-- claim_cron_ticket ein (lib/cron-guard.ts). CRON_SECRET gilt daneben unverändert weiter.
--
-- REIHENFOLGE: ERST den zugehörigen Code mergen, DANN am selben Tag diese Datei einspielen (dazwischen läuft kein Fahrplan). Sie ist der
-- Einschalter: Ab dem nächsten Zehner gehen echte Mitteilungen hinaus (PUSH_MODE=live).
-- Anhalten: select cron.unschedule('salzguide-push'); oder im Dashboard unter Integrations › Cron den Schalter aus.
-- Gefahrlos mehrfach ausführbar.

-- Wie in der Supabase-Anleitung (Cron › Install, pg_net).
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
create extension if not exists pg_net with schema extensions;

create table if not exists public.cron_tickets (
  ticket_hash bytea primary key,
  job         text not null check (job in ('push-plan', 'push-send')),
  created_at  timestamptz not null default now()
);
comment on table public.cron_tickets is
  'Einmal-Tickets für Aufrufe des Datenbank-Fahrplans (0093). Nur der Hash, gültig fünf Minuten. Kein Zugriff für Nutzer.';
alter table public.cron_tickets enable row level security;
revoke all on public.cron_tickets from public, anon, authenticated, service_role;

-- ── Was ist zu dieser Zeit dran? Rein, damit man es für jede Uhrzeit prüfen kann. ─────────────────────────────────
create or replace function public.push_cron_due(p_at timestamptz)
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Auf den Zehner abgerundet: Startet der Job ein paar Sekunden oder Minuten später, gilt trotzdem sein Zehner.
  with t as (
    select extract(hour from p_at at time zone 'Europe/Vienna')::int * 60
         + (extract(minute from p_at at time zone 'Europe/Vienna')::int / 10) * 10 as m
  )
  select array_remove(array[
    case when t.m in (430, 460, 490, 1030, 1060, 1090) then 'push-plan' end,
    case when t.m between 480 and 1250 then 'push-send' end
  ], null)
  from t;
$$;

create or replace function public.push_cron_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  j      text;
  ticket text;
begin
  foreach j in array public.push_cron_due(now()) loop
    -- 244 Zufallsbits aus zwei UUIDs (gen_random_uuid ist kryptografisch), als 64 Hex-Zeichen.
    ticket := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    insert into public.cron_tickets (ticket_hash, job) values (sha256(convert_to(ticket, 'UTF8')), j);
    -- pg_net schickt erst nach dem Commit, das Ticket ist dann sichtbar. Auf die Antwort wartet hier niemand;
    -- ob der Lauf klappte, steht in ops_heartbeats. Das Zeitlimit liegt über maxDuration (300 s) der Routen.
    perform net.http_get(
      url := 'https://salzguide.com/api/cron/' || j,
      headers := jsonb_build_object('Authorization', 'Bearer ' || ticket),
      timeout_milliseconds := 310000
    );
  end loop;
  delete from public.cron_tickets where created_at < now() - interval '1 hour';
end;
$$;

-- ── Einlösen: genau einmal, höchstens fünf Minuten alt, nur für den Job, für den es ausgestellt ist. ───────────────
create or replace function public.claim_cron_ticket(p_job text, p_ticket text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cron_tickets
   where ticket_hash = sha256(convert_to(p_ticket, 'UTF8'))
     and job = p_job
     and created_at > now() - interval '5 minutes';
  return found;
end;
$$;

revoke all on function public.push_cron_due(timestamptz)      from public, anon, authenticated, service_role;
revoke all on function public.push_cron_tick()                from public, anon, authenticated, service_role;
revoke all on function public.claim_cron_ticket(text, text)   from public, anon, authenticated;
grant execute on function public.claim_cron_ticket(text, text) to service_role;

-- Erst entfernen, dann neu anlegen: So ist der Job nach dem Einspielen immer eingeschaltet, auch wenn ihn jemand im
-- Dashboard abgeschaltet hatte (cron.schedule allein ließe ihn aus).
select cron.unschedule(jobname) from cron.job where jobname in ('salzguide-push', 'salzguide-cron-log');
select cron.schedule('salzguide-push', '*/10 * * * *', 'select public.push_cron_tick()');
-- pg_cron räumt sein Protokoll nie selbst auf. Eigener Job, damit ein Fehler hier nie den Fahrplan anhält.
select cron.schedule('salzguide-cron-log', '20 2 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
