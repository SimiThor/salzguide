-- 0080: Neuigkeiten als Mitteilung (docs/43). Admin schreibt eine Ankündigung, sie geht nur an Geräte, deren App
-- den Schalter „Neuigkeiten“ eingeschaltet hat (App 1.4+, Standard aus, Apple 4.5.4). Höchstens eine Neuigkeit je
-- Gerät in 14 Tagen, und wie immer höchstens eine Mitteilung je Gerät und Tag (unique in push_messages).
--
-- Reihenfolge: VOR dem Merge des Codes einspielen. push_register_device bekommt einen Parameter mit Standardwert,
-- der alte Code (ohne p_wants_news) läuft damit unverändert weiter.

-- ── Gerät: Schalter Neuigkeiten ─────────────────────────────────────────────────────────
alter table public.push_devices add column if not exists wants_news boolean not null default false;

-- ── Die Neuigkeit selbst (Text in allen Sprachen, eingefroren beim Planen) ─────────────────
create table if not exists public.push_news (
  id              uuid primary key default gen_random_uuid(),
  created_by      uuid references auth.users (id) on delete set null,
  -- scheduled -> sent (verteilt, die Zeilen in push_messages schickt push-send) | canceled
  status          text not null default 'scheduled' check (status in ('scheduled', 'sent', 'canceled')),
  audience        text not null check (audience in ('all', 'guests', 'locals')),
  send_at         timestamptz not null,
  spot_id         uuid references public.spots (id) on delete set null,
  event_id        uuid references public.events (id) on delete set null,
  -- Was der Admin als Anlass eingetippt hat (für später nachvollziehbar, nie an Nutzer).
  source_text     text not null check (char_length(source_text) between 1 and 2000),
  -- { "de": { "title": …, "body": … }, "en": { … }, … }. Deutsch ist Pflicht (Rückfall).
  -- Deutsch mit Titel und Text muss da sein. coalesce: Fehlt 'de', wäre der Vergleich NULL, und NULL lässt ein
  -- check durch.
  texts           jsonb not null check (jsonb_typeof(texts) = 'object'
                                        and coalesce(jsonb_typeof(texts -> 'de' -> 'title') = 'string'
                                                     and char_length(texts -> 'de' ->> 'title') between 1 and 120, false)
                                        and coalesce(jsonb_typeof(texts -> 'de' -> 'body') = 'string'
                                                     and char_length(texts -> 'de' ->> 'body') between 1 and 240, false)),
  devices_planned integer,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  canceled_at     timestamptz,
  constraint push_news_one_target check (spot_id is null or event_id is null)
);

create index if not exists push_news_due_idx on public.push_news (send_at) where status = 'scheduled';

alter table public.push_news enable row level security;
revoke all on public.push_news from anon, authenticated;

do $block$
begin
  execute 'drop policy if exists "no_anonymous_insert" on public.push_news';
  execute 'drop policy if exists "no_anonymous_update" on public.push_news';
  execute 'drop policy if exists "no_anonymous_delete" on public.push_news';
  execute 'create policy "no_anonymous_insert" on public.push_news as restrictive for insert to authenticated with check (not public.jwt_is_anonymous())';
  execute 'create policy "no_anonymous_update" on public.push_news as restrictive for update to authenticated using (not public.jwt_is_anonymous()) with check (not public.jwt_is_anonymous())';
  execute 'create policy "no_anonymous_delete" on public.push_news as restrictive for delete to authenticated using (not public.jwt_is_anonymous())';
end
$block$;

-- ── Mitteilungen: neue Art news, Verweis auf die Neuigkeit ──────────────────────────────
alter table public.push_messages drop constraint if exists push_messages_kind_check;
alter table public.push_messages add constraint push_messages_kind_check
  check (kind in ('fog', 'clear', 'swim', 'snow', 'trip', 'news'));
alter table public.push_messages add column if not exists news_id uuid references public.push_news (id) on delete set null;
create index if not exists push_messages_news_idx on public.push_messages (news_id) where news_id is not null;
-- Für die 14-Tage-Pause: letzte Neuigkeit je Gerät schnell finden.
create index if not exists push_messages_device_news_idx on public.push_messages (device_id, local_date desc) where kind = 'news';

-- ── Gerät melden: wie 0079, dazu p_wants_news (Standard false) ───────────────────────────
drop function if exists public.push_register_device(uuid, uuid, text, text, text, boolean, date, date, boolean, boolean);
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
  p_wants_trip boolean,
  p_wants_news boolean default false
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  -- Unverändert aus 0079 (Begründungen dort): Kennung gehört genau einer Installation.
  if exists (select 1 from public.push_devices where installation_id = p_installation_id) then
    delete from public.push_devices
     where apns_token = p_token and installation_id <> p_installation_id;
  else
    update public.push_devices set installation_id = p_installation_id
     where apns_token = p_token;
  end if;

  insert into public.push_devices as d (
    user_id, installation_id, apns_token, apns_env, lang, is_local, trip_from, trip_until,
    wants_conditions, wants_trip, wants_news, last_seen_at, updated_at, disabled_at, disabled_reason, unopened_streak)
  values (
    p_user_id, p_installation_id, p_token, p_env, p_lang, p_is_local, p_trip_from, p_trip_until,
    p_wants_conditions, p_wants_trip, coalesce(p_wants_news, false), now(), now(), null, null, 0)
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
    wants_news = excluded.wants_news,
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

-- ── Wer bekäme eine Neuigkeit? (Zahl für die Rückfrage im Admin) ─────────────────────────
-- reach  = bekäme sie, paused = Neuigkeit in den letzten 14 Tagen, busy = an dem Tag schon eine Mitteilung.
-- Dieselben Bedingungen wie push_news_fanout; ändert man eine, die andere mit.
create or replace function public.push_news_reach(p_audience text, p_day date)
returns table (reach integer, paused integer, busy integer)
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select d.id,
           exists (select 1 from public.push_messages m
                    where m.device_id = d.id and m.kind = 'news' and m.status not in ('skipped', 'dry')
                      and m.local_date > p_day - 14 and m.local_date <= p_day) as paused,
           exists (select 1 from public.push_messages m
                    where m.device_id = d.id and m.local_date = p_day) as busy
      from public.push_devices d
     where d.disabled_at is null
       and d.wants_news
       and d.unopened_streak < 3
       and (p_audience = 'all'
            or (p_audience = 'locals' and d.is_local)
            or (p_audience = 'guests' and not d.is_local and d.trip_from <= p_day and d.trip_until >= p_day)))
  select count(*) filter (where not paused and not busy)::integer,
         count(*) filter (where paused)::integer,
         count(*) filter (where busy and not paused)::integer
    from base;
$$;

-- ── Verteilen: eine fällige Neuigkeit in Mitteilungen je Gerät umwandeln (atomar) ─────────
-- Nur eine Neuigkeit, die noch 'scheduled' und fällig ist. Der Statuswechsel und das Einfügen passieren in
-- EINER Transaktion: Zwei Läufe gleichzeitig (Knopf + Zeitplan) verteilen nie doppelt, ein Abbruch lässt
-- nichts halb zurück. p_dry = Probebetrieb (PUSH_MODE nicht live): Zeilen nur aufschreiben.
-- Rückgabe: Zahl der angelegten Mitteilungen, null = nichts zu tun (schon verteilt, abgesagt, nicht fällig).
create or replace function public.push_news_fanout(p_news_id uuid, p_dry boolean)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_news public.push_news;
  v_day date := (now() at time zone 'Europe/Vienna')::date;
  v_slug text;
  v_event uuid;
  v_n integer;
begin
  update public.push_news
     set status = 'sent', sent_at = now()
   where id = p_news_id and status = 'scheduled' and send_at <= now()
  returning * into v_news;
  if not found then
    return null;
  end if;

  -- Nur veröffentlichte Gratis-Spots öffnen sich (Pro-Spots wären für Gratis-Nutzer gesperrt).
  select s.slug into v_slug from public.spots s
   where s.id = v_news.spot_id and s.status = 'published' and not s.is_pro;
  -- Event beim Verteilen neu prüfen wie den Spot: abgesagt, versteckt oder vorbei = die App öffnet nur sich.
  select e.id into v_event from public.events e
   where e.id = v_news.event_id and e.status = 'published'
     and coalesce(e.ends_at, e.starts_at) > now() - interval '12 hours';

  -- Sprache je Gerät: seine eigene, sonst Englisch, sonst Deutsch. Immer Titel UND Text aus derselben Sprache
  -- (nie „koreanischer Titel, englischer Text"). Die Admin-Aktion verlangt ohnehin jede Sprache; das ist die
  -- zweite Sicherung.
  with eligible as (
    select d.id,
           case when v_news.texts -> d.lang ->> 'title' <> '' and v_news.texts -> d.lang ->> 'body' <> '' then d.lang
                when v_news.texts -> 'en' ->> 'title' <> '' and v_news.texts -> 'en' ->> 'body' <> '' then 'en'
                else 'de' end as tl
      from public.push_devices d
     where d.disabled_at is null
       and d.wants_news
       and d.unopened_streak < 3
       and (v_news.audience = 'all'
            or (v_news.audience = 'locals' and d.is_local)
            or (v_news.audience = 'guests' and not d.is_local and d.trip_from <= v_day and d.trip_until >= v_day))
       and not exists (select 1 from public.push_messages m
                        where m.device_id = d.id and m.kind = 'news' and m.status not in ('skipped', 'dry')
                          and m.local_date > v_day - 14 and m.local_date <= v_day)
  ), ins as (
    insert into public.push_messages (device_id, kind, spot_id, local_date, send_after, status, title, body, payload, news_id)
    select e.id, 'news', case when v_slug is null then null else v_news.spot_id end, v_day, now(),
           case when p_dry then 'dry' else 'planned' end,
           v_news.texts -> e.tl ->> 'title',
           v_news.texts -> e.tl ->> 'body',
           jsonb_build_object(
             'k', 'news',
             'id', case when v_slug is null then null else v_news.spot_id end,
             's', v_slug,
             'img', null,
             'lvl', 'active',
             'ev', v_event),
           v_news.id
      from eligible e
    on conflict (device_id, local_date) do nothing
    returning 1)
  select count(*)::integer into v_n from ins;

  update public.push_news set devices_planned = v_n where id = v_news.id;
  return v_n;
end;
$$;

-- ── Admin: Neuigkeiten mit gesendet/geöffnet ────────────────────────────────────────────
create or replace function public.push_news_list(p_limit integer)
returns table (
  id uuid, status text, audience text, send_at timestamptz, title text, body text,
  devices_planned integer, sent bigint, opened bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select n.id, n.status, n.audience, n.send_at, n.texts -> 'de' ->> 'title', n.texts -> 'de' ->> 'body',
         n.devices_planned,
         count(m.id) filter (where m.status = 'sent'),
         count(m.opened_at)
    from public.push_news n
    left join public.push_messages m on m.news_id = n.id
   group by n.id
   order by n.send_at desc
   limit greatest(1, least(p_limit, 100));
$$;

revoke all on function public.push_register_device(uuid, uuid, text, text, text, boolean, date, date, boolean, boolean, boolean)
  from public, anon, authenticated;
revoke all on function public.push_news_reach(text, date) from public, anon, authenticated;
revoke all on function public.push_news_fanout(uuid, boolean) from public, anon, authenticated;
revoke all on function public.push_news_list(integer) from public, anon, authenticated;
grant execute on function public.push_register_device(uuid, uuid, text, text, text, boolean, date, date, boolean, boolean, boolean)
  to service_role;
grant execute on function public.push_news_reach(text, date) to service_role;
grant execute on function public.push_news_fanout(uuid, boolean) to service_role;
grant execute on function public.push_news_list(integer) to service_role;
