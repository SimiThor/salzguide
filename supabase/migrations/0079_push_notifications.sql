-- 0079: Mitteilungen (Push) für die iOS-App.
--
-- Konzept und Regeln: salzguide-ios/doku/MITTEILUNGEN.md. Kurz: Der Server plant alle
-- Mitteilungen außer den gemerkten Events (die plant das Gerät selbst). Er sagt Bescheid, wenn sich
-- ein Spot morgen lohnt (Sonne über dem Nebel, klare Sicht, Badewetter, Neuschnee) und schickt
-- Gästen an ihren Reisetagen einen leisen Tipp. Höchstens eine Mitteilung am Tag.
--
-- NUR DER SERVER liest und schreibt diese Tabellen (Service-Rolle). RLS ist an, es gibt keine
-- erlaubende Policy, und die Rechte für anon/authenticated sind entzogen. Die App spricht nur über
-- /api/app/v1/push/* mit dem Server, nie direkt mit der Tabelle.
--
-- Wiederholbar (if not exists / or replace / drop policy if exists).

-- ── Geräte ──────────────────────────────────────────────────────────────────────────────
create table if not exists public.push_devices (
  id               uuid primary key default gen_random_uuid(),
  -- Löscht mit dem Konto (auch dem anonymen Gast-Konto): keine verwaisten Push-Kennungen.
  user_id          uuid not null references auth.users (id) on delete cascade,
  -- Von der App erzeugt, bleibt pro Installation gleich. Ein Gerät = eine Zeile, auch wenn
  -- Apple die Push-Kennung wechselt oder sich jemand ab- und anmeldet.
  installation_id  uuid not null unique,
  -- Apples Gerätekennung, Hex. Eindeutig: Nach einer Neuinstallation bekommt dieselbe Kennung
  -- eine neue installation_id, die alte Zeile wird dann übernommen (push_register_device).
  apns_token       text not null unique check (apns_token ~ '^[0-9a-f]{64,200}$'),
  apns_env         text not null check (apns_env in ('sandbox', 'production')),
  lang             text not null check (lang ~ '^[a-z]{2}$'),
  is_local         boolean not null default false,
  -- Reisetage (Wiener Kalendertage). Ohne beide: Gast ohne Datum, bekommt vom Server nichts.
  trip_from        date,
  trip_until       date,
  -- Schalter aus Profil › Mitteilungen.
  wants_conditions boolean not null default true,
  wants_trip       boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Letzter Start der App. Setzt die Selbstbremse zurück (wer die App öffnet, nervt sich nicht).
  last_seen_at     timestamptz not null default now(),
  -- Selbstbremse: gesendete Mitteilungen in Folge, die nicht geöffnet wurden. Der Versand zählt hoch,
  -- Öffnen einer Mitteilung und jede Meldung der App (App-Start) setzen auf 0. Ab 3 plant der
  -- Server nichts mehr, bis die App wieder geöffnet wird (dauerhaft, nicht nur 14 Tage).
  unopened_streak  integer not null default 0 check (unopened_streak >= 0),
  -- Gesetzt, wenn Apple die Kennung ablehnt (410 / BadDeviceToken, Grund apns_rejected) oder die App alles
  -- ausschaltet (user_off, Verlauf bleibt 14 Tage für die Regeln). Nächste Meldung der App schaltet wieder ein.
  disabled_at      timestamptz,
  disabled_reason  text,
  constraint push_devices_trip_pair check ((trip_from is null) = (trip_until is null)),
  constraint push_devices_trip_order check (trip_until is null or trip_until >= trip_from),
  constraint push_devices_trip_len check (trip_until is null or trip_until - trip_from <= 60)
);

create index if not exists push_devices_user_idx on public.push_devices (user_id);
create index if not exists push_devices_active_idx on public.push_devices (id) where disabled_at is null;

-- ── Mitteilungen: Ausgang und Verlauf zugleich ──────────────────────────────────────────
create table if not exists public.push_messages (
  id            uuid primary key default gen_random_uuid(),
  device_id     uuid not null references public.push_devices (id) on delete cascade,
  -- fog = Sonne über dem Nebel, clear = klare Sicht, swim = Badewetter, snow = Neuschnee,
  -- trip = Tipp für heute (Reisetag).
  kind          text not null check (kind in ('fog', 'clear', 'swim', 'snow', 'trip')),
  spot_id       uuid references public.spots (id) on delete set null,
  -- Für Gratis-Nutzer gesperrter Pro-Spot: Text ohne Namen, Tippen öffnet das Pro-Sheet.
  spot_locked   boolean not null default false,
  -- Wiener Kalendertag des Versands. Höchstens EINE Mitteilung je Gerät und Tag, als Regel der
  -- Datenbank (unique unten), nicht nur im Code.
  local_date    date not null,
  send_after    timestamptz not null,
  -- planned -> sending -> sent | failed | skipped; dry = Probebetrieb (nur aufgeschrieben).
  status        text not null default 'planned'
                check (status in ('planned', 'sending', 'sent', 'failed', 'skipped', 'dry')),
  attempts      integer not null default 0,
  locked_at     timestamptz,
  sent_at       timestamptz,
  opened_at     timestamptz,
  error         text,
  -- Fertiger Text in der Sprache des Geräts, beim Planen gesetzt. Der Versand rechnet nichts mehr.
  title         text not null check (char_length(title) between 1 and 120),
  body          text not null check (char_length(body) between 1 and 240),
  -- Was die App beim Tippen braucht (Slug, Bild-URL, leise/aktiv). Klein und ohne Personenbezug.
  payload       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  unique (device_id, local_date)
);

create index if not exists push_messages_due_idx
  on public.push_messages (send_after) where status in ('planned', 'sending');
create index if not exists push_messages_device_idx on public.push_messages (device_id, local_date desc);
create index if not exists push_messages_date_idx on public.push_messages (local_date);

-- ── Wetterbefund je Tag (Probebetrieb und Nachvollziehen) ───────────────────────────────
-- Was der Planer für den Zieltag gemessen hat, je Art und Spot, auch wenn es nicht gereicht hat.
-- Damit kann Anton im Admin prüfen, ob „Sonne über dem Nebel" gestimmt hätte. Kein Personenbezug.
create table if not exists public.push_conditions (
  target_date   date not null,
  kind          text not null check (kind in ('fog', 'clear', 'swim', 'snow')),
  spot_id       uuid not null references public.spots (id) on delete cascade,
  met           boolean not null,
  score         double precision not null default 0,
  data          jsonb not null default '{}'::jsonb,
  evaluated_at  timestamptz not null default now(),
  primary key (target_date, kind, spot_id)
);

-- ── Spot-Merkmale für Mitteilungen ──────────────────────────────────────────────────────
alter table public.spots add column if not exists push_traits text[] not null default '{}';
alter table public.spots drop constraint if exists spots_push_traits_known;
alter table public.spots add constraint spots_push_traits_known
  check (push_traits <@ array['nebel', 'aussicht', 'baden', 'schnee', 'drinnen']::text[]);

-- ── Rechte: nur der Server ──────────────────────────────────────────────────────────────
alter table public.push_devices    enable row level security;
alter table public.push_messages   enable row level security;
alter table public.push_conditions enable row level security;
revoke all on public.push_devices, public.push_messages, public.push_conditions from anon, authenticated;

-- Restriktive Regeln gegen anonyme Anmeldung wie in 0078 (Gürtel zu den fehlenden Policies).
do $block$
declare
  t text;
begin
  foreach t in array array['push_devices', 'push_messages', 'push_conditions'] loop
    execute format('drop policy if exists "no_anonymous_insert" on public.%I', t);
    execute format('drop policy if exists "no_anonymous_update" on public.%I', t);
    execute format('drop policy if exists "no_anonymous_delete" on public.%I', t);
    execute format(
      'create policy "no_anonymous_insert" on public.%I as restrictive for insert to authenticated with check (not public.jwt_is_anonymous())', t);
    execute format(
      'create policy "no_anonymous_update" on public.%I as restrictive for update to authenticated using (not public.jwt_is_anonymous()) with check (not public.jwt_is_anonymous())', t);
    execute format(
      'create policy "no_anonymous_delete" on public.%I as restrictive for delete to authenticated using (not public.jwt_is_anonymous())', t);
  end loop;
end
$block$;

-- ── Gerät melden (atomar) ───────────────────────────────────────────────────────────────
-- Eine Kennung gehört genau einer Installation. Taucht sie bei einer neuen Installation auf
-- (Neuinstallation), übernimmt die neue Installation die alte Zeile samt Verlauf: Die Regeln
-- (2 je Woche, Spot nicht in 14 Tagen, höchstens 1 am Tag) gelten über die Neuinstallation hinweg.
-- Hat die neue Installation schon eine eigene Zeile, wird die alte mit dieser Kennung entfernt.
-- Abgeschaltete Geräte werden durch eine frische Meldung wieder aktiv, die Selbstbremse löst sich
-- (die App wurde geöffnet). Höchstens 5 Geräte je Konto: Ältere (zuletzt gesehen) fallen weg,
-- damit niemand mit erfundenen Kennungen Planer und Versand füllt.
create or replace function public.push_register_device(
  p_user_id uuid,
  p_installation_id uuid,
  p_token text,
  p_env text,
  p_lang text,
  p_is_local boolean,
  p_trip_from date,
  p_trip_until date,
  p_wants_conditions boolean,
  p_wants_trip boolean
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  -- Dieselbe Apple-Kennung unter neuer installation_id (App neu installiert, Gast wird Konto): die alte
  -- Zeile geht an die neue Meldung über. Bewusst ohne user_id-Prüfung: Die Kennung kennen nur das Gerät
  -- und Apple, und wer sie übernimmt, kann dem Gerät nur unsere eigenen Mitteilungen schicken lassen.
  if exists (select 1 from public.push_devices where installation_id = p_installation_id) then
    delete from public.push_devices
     where apns_token = p_token and installation_id <> p_installation_id;
  else
    update public.push_devices set installation_id = p_installation_id
     where apns_token = p_token;
  end if;

  insert into public.push_devices as d (
    user_id, installation_id, apns_token, apns_env, lang, is_local, trip_from, trip_until,
    wants_conditions, wants_trip, last_seen_at, updated_at, disabled_at, disabled_reason, unopened_streak)
  values (
    p_user_id, p_installation_id, p_token, p_env, p_lang, p_is_local, p_trip_from, p_trip_until,
    p_wants_conditions, p_wants_trip, now(), now(), null, null, 0)
  on conflict (installation_id) do update set
    user_id = excluded.user_id,
    apns_token = excluded.apns_token,
    apns_env = excluded.apns_env,
    lang = excluded.lang,
    is_local = excluded.is_local,
    trip_from = excluded.trip_from,
    trip_until = excluded.trip_until,
    wants_conditions = excluded.wants_conditions,
    wants_trip = excluded.wants_trip,
    last_seen_at = now(),
    updated_at = now(),
    disabled_at = null,
    disabled_reason = null,
    unopened_streak = 0
  returning d.id into v_id;

  delete from public.push_devices
   where user_id = p_user_id
     and id not in (
       select id from public.push_devices
        where user_id = p_user_id
        order by last_seen_at desc, id
        limit 5);
  return v_id;
end;
$$;

-- ── Versand: Pakete mit Sperre holen ────────────────────────────────────────────────────
-- Mehrere Läufe gleichzeitig schaden nicht: skip locked gibt jede Zeile genau einem Lauf.
-- Geholt wird NUR 'planned', nie eine Zeile, die in 'sending' hängt: Dann ist der Lauf mitten im
-- Senden abgebrochen, und Apple hat sie wahrscheinlich schon. Nochmal schicken hiesse zweimal Ton
-- (apns-collapse-id ersetzt nur den Eintrag). runSend hält solche Zeilen als gescheitert fest.
-- Nie später als zwei Stunden nach der Sendezeit („Morgen Sonne über dem Nebel" darf nicht am
-- nächsten Morgen kommen).
create or replace function public.push_claim(p_limit integer)
returns setof public.push_messages
language sql
security invoker
set search_path = public
as $$
  -- Erst auswählen und sperren (materialized), dann ändern. Mit „where id in (select … limit …)"
  -- darf der Planer die Unterabfrage je Zeile neu auswerten, dann greift das Limit nicht (lokal
  -- bewiesen: push_claim(3) lieferte 6 Zeilen) und ein Lauf zieht den ganzen Stapel an sich.
  with picked as materialized (
    select id from public.push_messages
     where send_after <= now()
       and send_after > now() - interval '2 hours'
       and attempts < 3
       and status = 'planned'
     order by send_after
     limit greatest(1, least(p_limit, 1000))
     for update skip locked)
  update public.push_messages m
     set status = 'sending', locked_at = now(), attempts = m.attempts + 1
    from picked
   where m.id = picked.id
  returning m.*;
$$;

-- ── Versand: gesendet markieren und Selbstbremse zählen (eine Anweisung, atomar) ─────────
create or replace function public.push_mark_sent(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  with s as (
    update public.push_messages
       set status = 'sent', sent_at = now(), error = null
     where id = any(p_ids) and status = 'sending'
    returning device_id
  ), c as (
    select device_id, count(*)::integer as n from s group by device_id
  )
  update public.push_devices d
     set unopened_streak = d.unopened_streak + c.n
    from c
   where d.id = c.device_id;
end;
$$;

-- ── Geöffnet: nur eine Mitteilung an ein Gerät DIESES Nutzers; löst die Selbstbremse ─────
create or replace function public.push_mark_opened(p_user_id uuid, p_message_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_device uuid;
begin
  select m.device_id into v_device
    from public.push_messages m
    join public.push_devices d on d.id = m.device_id
   where m.id = p_message_id and d.user_id = p_user_id;
  if v_device is null then
    return;
  end if;
  update public.push_messages set opened_at = now()
   where id = p_message_id and opened_at is null;
  update public.push_devices set unopened_streak = 0 where id = v_device;
end;
$$;

-- ── Admin: Mitteilungen je Tag gezählt (die Seite rechnet nichts selbst) ─────────────────────
-- Auch RPC-Ergebnisse kappt PostgREST bei max-rows (1000): Die Seite holt seitenweise (range),
-- darum eine feste, eindeutige Reihenfolge.
create or replace function public.push_admin_summary(p_from date)
returns table (local_date date, kind text, status text, title text, body text, n bigint, opened bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select m.local_date, m.kind, m.status, m.title, m.body, count(*), count(m.opened_at)
    from public.push_messages m
   where m.local_date >= p_from
   group by 1, 2, 3, 4, 5
   order by 1 desc, 6 desc, 2, 3, 4, 5;
$$;

revoke all on function public.push_register_device(uuid, uuid, text, text, text, boolean, date, date, boolean, boolean)
  from public, anon, authenticated;
revoke all on function public.push_claim(integer) from public, anon, authenticated;
revoke all on function public.push_mark_sent(uuid[]) from public, anon, authenticated;
revoke all on function public.push_mark_opened(uuid, uuid) from public, anon, authenticated;
revoke all on function public.push_admin_summary(date) from public, anon, authenticated;
grant execute on function public.push_register_device(uuid, uuid, text, text, text, boolean, date, date, boolean, boolean)
  to service_role;
grant execute on function public.push_claim(integer) to service_role;
grant execute on function public.push_mark_sent(uuid[]) to service_role;
grant execute on function public.push_mark_opened(uuid, uuid) to service_role;
grant execute on function public.push_admin_summary(date) to service_role;
