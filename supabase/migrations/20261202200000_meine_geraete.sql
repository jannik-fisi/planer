-- Etappe 3c: „Meine Geräte“ und Warnmail bei einer neuen Anmeldung
--
-- • Profil → „Meine Geräte“: Wo bin ich angemeldet (Handy/Browser, seit wann, zuletzt aktiv)? Einzelne Geräte
--   abmelden. Die Liste kommt direkt aus den Anmeldungen von Supabase (auth.sessions), nur die eigenen.
-- • Neue Anmeldung → Warnmail an die eigene Adresse mit Gerät und Uhrzeit und dem Knopf „Das war ich nicht“.
--   Läuft auf dem Server und lässt sich darum nicht umgehen:
--     1. Ein Auslöser an auth.sessions merkt sich jede neue Anmeldung (privat.anmeldungen).
--     2. Jede Minute schaut die Datenbank nach (pg_cron) und ruft, nur wenn es etwas Neues gibt, die
--        Server-Funktion „geraete“ auf. Die verschickt die Mails (über das web.de-Postfach wie „mails“).
--     3. „Das war ich nicht“ öffnet die App (/nicht-ich) – erst dort ein Tipp meldet alle Geräte ab.
--        (Mail-Programme öffnen Links manchmal von selbst; so passiert dabei nichts.)
--   Keine Mail bei der allerersten Anmeldung einer Person und nicht für Gast-Zugänge der Gemeinden.
-- • Wird eine Anmeldung beendet (Abmelden, Gerät abmelden, „überall abmelden“), werden die
--   Erinnerungen (Web-Push) dieses Geräts mit entfernt.
--
-- Alle Auslöser an auth.sessions fangen Fehler ab: Anmelden und Abmelden dürfen daran nie scheitern.
-- Gespeichert wird nur die Geräte-Kennung des Browsers (User-Agent), keine IP-Adresse.

-- Gemerkte Anmeldungen (nur Server) ----------------------------------------------------------
create table privat.anmeldungen (
  sitzung_id      uuid primary key,
  user_id         uuid not null,
  geraet          text,
  angemeldet_am   timestamptz not null default now(),
  gemeldet_am     timestamptz,           -- Warnmail verschickt (oder bewusst keine)
  token_hash      text unique,           -- für „Das war ich nicht“ (nur der Hash, der Link steht nur in der Mail)
  token_benutzt_am timestamptz
);
create index on privat.anmeldungen (user_id);
create index on privat.anmeldungen (angemeldet_am) where gemeldet_am is null;
comment on table privat.anmeldungen is 'Neue Anmeldungen für die Warnmail. Nicht über die API erreichbar.';
revoke all on privat.anmeldungen from public, anon, authenticated;
grant select, insert, update, delete on privat.anmeldungen to service_role;

-- Was schon vor dieser Etappe angemeldet war, gilt als bekannt (keine Warnmail rückwirkend)
insert into privat.anmeldungen (sitzung_id, user_id, geraet, angemeldet_am, gemeldet_am)
select s.id, s.user_id, left(s.user_agent, 300), s.created_at, now()
from auth.sessions s
on conflict do nothing;

-- Push-Abos gehören zu einer Anmeldung (damit sie beim Abmelden mit verschwinden)
alter table public.push_abos add column sitzung_id uuid;
create index on public.push_abos (sitzung_id);

create or replace function public.push_abo_speichern(p_endpoint text, p_p256dh text, p_auth text, p_geraet text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ich     uuid := privat.ich();
  sitzung uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Erinnerungen einschalten.' using errcode = '42501';
  end if;
  delete from public.push_abos where endpoint = p_endpoint;
  insert into public.push_abos (person_id, endpoint, p256dh, auth, geraet, sitzung_id)
  values (ich, p_endpoint, p_p256dh, p_auth, left(p_geraet, 120), sitzung);
end $$;

-- Auslöser an den Anmeldungen von Supabase --------------------------------------------------
create function privat.sitzung_neu() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    -- Gast-Zugänge der Gemeinden (gemeinde-…@gaeste.juki-planer.invalid) bekommen keine Warnmail
    if not exists (select 1 from auth.users u where u.id = new.user_id and u.email like '%@gaeste.juki-planer.invalid') then
      insert into privat.anmeldungen (sitzung_id, user_id, geraet, angemeldet_am)
      values (new.id, new.user_id, left(new.user_agent, 300), coalesce(new.created_at, now()))
      on conflict do nothing;
    end if;
  exception when others then
    raise warning 'Meine Geräte: Anmeldung nicht gemerkt (%).', sqlerrm;
  end;
  return null;
end $$;

create function privat.sitzung_weg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    delete from public.push_abos where sitzung_id = old.id;
  exception when others then
    raise warning 'Meine Geräte: Erinnerungen nicht entfernt (%).', sqlerrm;
  end;
  return null;
end $$;

revoke all on function privat.sitzung_neu(), privat.sitzung_weg() from public, anon, authenticated;

create trigger juki_sitzung_neu after insert on auth.sessions
  for each row execute function privat.sitzung_neu();
create trigger juki_sitzung_weg after delete on auth.sessions
  for each row execute function privat.sitzung_weg();

-- Für die App: eigene Geräte sehen und abmelden ---------------------------------------------
create function public.meine_geraete()
returns table (id uuid, geraet text, angemeldet_am timestamptz, zuletzt_aktiv timestamptz, dieses boolean)
language sql stable security definer set search_path = '' as $$
  select s.id,
         left(s.user_agent, 300),
         s.created_at,
         greatest(s.created_at, s.updated_at, s.refreshed_at::timestamptz),
         s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
  from auth.sessions s
  where s.user_id = auth.uid()
    and (s.not_after is null or s.not_after > now())
  order by 5 desc, 4 desc nulls last
$$;
comment on function public.meine_geraete() is 'Profil → Meine Geräte: nur die eigenen Anmeldungen.';
revoke all on function public.meine_geraete() from public, anon;
grant execute on function public.meine_geraete() to authenticated;

create function public.geraet_abmelden(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Bitte zuerst anmelden.' using errcode = '42501';
  end if;
  if p_id = nullif(auth.jwt() ->> 'session_id', '')::uuid then
    raise exception 'Dieses Gerät meldest du unten mit „Auf diesem Gerät abmelden“ ab.' using errcode = 'P0001';
  end if;
  -- Nur eigene Anmeldungen; fremde oder unbekannte werden still ignoriert
  delete from auth.sessions s where s.id = p_id and s.user_id = auth.uid();
end $$;
comment on function public.geraet_abmelden(uuid) is
  'Ein anderes eigenes Gerät abmelden. Es kann noch höchstens eine Stunde lesen, dann ist die Anmeldung weg.';
revoke all on function public.geraet_abmelden(uuid) from public, anon;
grant execute on function public.geraet_abmelden(uuid) to authenticated;

-- Für die Server-Funktion „geraete“ (nur service_role) ---------------------------------------
-- Offene Meldungen: neue Anmeldungen, für die noch keine Mail raus ist (höchstens 1 Tag alt)
create function public.geraete_offene_meldungen()
returns table (sitzung_id uuid, user_id uuid, email text, name text, geraet text, angemeldet_am timestamptz, erste boolean)
language sql stable security definer set search_path = '' as $$
  select a.sitzung_id, a.user_id, u.email::text, p.name, a.geraet, a.angemeldet_am,
         not exists (select 1 from privat.anmeldungen b where b.user_id = a.user_id and b.angemeldet_am < a.angemeldet_am)
  from privat.anmeldungen a
  join auth.users u on u.id = a.user_id
  left join public.personen p on p.auth_user_id = a.user_id
  where a.gemeldet_am is null and a.angemeldet_am > now() - interval '1 day'
  order by a.angemeldet_am
  limit 50
$$;

create function public.geraete_gemeldet(p_sitzung uuid, p_token_hash text)
returns void
language sql security definer set search_path = '' as $$
  update privat.anmeldungen set gemeldet_am = now(), token_hash = p_token_hash where sitzung_id = p_sitzung
$$;

-- „Das war ich nicht“: alle Anmeldungen der Person beenden. Gibt die betroffene Person zurück (oder nichts).
create function public.geraete_nicht_ich(p_token_hash text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  wer uuid;
begin
  update privat.anmeldungen a
     set token_benutzt_am = now()
   where a.token_hash = p_token_hash
     and a.token_benutzt_am is null
     and a.gemeldet_am > now() - interval '7 days'
  returning a.user_id into wer;
  if wer is null then
    return null;
  end if;
  delete from auth.sessions where user_id = wer;
  delete from auth.refresh_tokens where user_id = wer::text;
  delete from public.push_abos where person_id in (select p.id from public.personen p where p.auth_user_id = wer);
  return wer;
end $$;

revoke all on function public.geraete_offene_meldungen(), public.geraete_gemeldet(uuid, text), public.geraete_nicht_ich(text)
  from public, anon, authenticated;
grant execute on function public.geraete_offene_meldungen(), public.geraete_gemeldet(uuid, text), public.geraete_nicht_ich(text)
  to service_role;

-- Jede Minute nachsehen, ob es neue Anmeldungen gibt (nur dann wird die Funktion aufgerufen) -----------
-- Die Adresse ergibt sich aus der Adresse der Funktion „erinnerungen“, die sich selbst einträgt.
create function privat.geraete_pruefen()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ziel  text := (select wert from public.app_schluessel where name = 'funktion_url');
  token text := (select wert from public.app_schluessel where name = 'job_token');
begin
  if not exists (select 1 from privat.anmeldungen where gemeldet_am is null and angemeldet_am > now() - interval '1 day') then
    return;
  end if;
  if ziel is null or token is null then
    raise notice 'Meine Geräte: Adresse der Funktionen noch unbekannt (wird beim ersten Öffnen der App eingetragen).';
    return;
  end if;
  perform net.http_post(
    url := regexp_replace(ziel, '/erinnerungen/?$', '/geraete'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-juki-job', token),
    body := jsonb_build_object('aktion', 'neu'),
    timeout_milliseconds := 30000
  );
end $$;
revoke all on function privat.geraete_pruefen() from public, anon, authenticated;

do $plan$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron/pg_net nicht verfügbar – Zeitplan übersprungen.';
    return;
  end if;
  create extension if not exists pg_net with schema extensions;
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('geraete-warnmail', '* * * * *', $job$select privat.geraete_pruefen()$job$);
end
$plan$;
