-- Erinnerungen zweimal am Tag: morgens und nachmittags gegen 16 Uhr (für alle, die vormittags in der Schule sind)
--
-- 1. Nachmittags gibt es eine zweite Erinnerung für Aufgaben, die heute oder morgen fällig sind
--    (neue Arten „nm_heute“ und „nm_morgen“ – jeweils höchstens einmal pro Aufgabe).
-- 2. Die Zeitplanung läuft jetzt in der Datenbank (pg_cron) statt nur bei GitHub. GitHub startet
--    zeitgesteuerte Abläufe oft 1–2 Stunden zu spät; pg_cron ist pünktlich. Der GitHub-Ablauf bleibt als Reserve
--    (doppelt verschickt wird nichts).
--    pg_cron rechnet in UTC. Damit es im Winter und im Sommer passt, läuft jeder Durchgang zu zwei Uhrzeiten,
--    und die Server-Funktion macht nur weiter, wenn es in Deutschland schon so spät ist (7 bzw. 16 Uhr).
-- 3. Der Aufruf aus der Datenbank weist sich mit einem eigenen Zufalls-Schlüssel aus („job_token“), den nur
--    Datenbank und Server-Funktion kennen. Die Adresse der Funktion trägt die Funktion selbst ein.

alter table public.erinnerungen_gesendet drop constraint erinnerungen_gesendet_art_check;
alter table public.erinnerungen_gesendet add constraint erinnerungen_gesendet_art_check
  check (art in ('in3', 'heute', 'ueberfaellig', 'kein_techniker', 'nm_heute', 'nm_morgen'));

-- Zufalls-Schlüssel für den Aufruf aus der Datenbank (2 × 122 Bit Zufall)
insert into public.app_schluessel (name, wert)
values ('job_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

-- Ruft die Server-Funktion auf (über pg_net, läuft im Hintergrund weiter)
create function privat.erinnerungen_ausloesen(p_durchgang text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ziel  text := (select wert from public.app_schluessel where name = 'funktion_url');
  token text := (select wert from public.app_schluessel where name = 'job_token');
begin
  if ziel is null or token is null then
    raise notice 'Erinnerungen: Adresse der Funktion noch unbekannt (wird beim ersten Öffnen der App eingetragen).';
    return;
  end if;
  perform net.http_post(
    url := ziel,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-juki-job', token),
    body := jsonb_build_object('aktion', 'taeglich', 'durchgang', p_durchgang),
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function privat.erinnerungen_ausloesen(text) from public, anon, authenticated;

-- Zeitplan (nur, wo pg_cron und pg_net verfügbar sind – also bei Supabase, nicht in einfachen Probe-Datenbanken)
do $plan$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron/pg_net nicht verfügbar – Zeitplan übersprungen.';
    return;
  end if;
  create extension if not exists pg_net with schema extensions;
  create extension if not exists pg_cron with schema pg_catalog;

  -- morgens: 5:05 und 6:05 UTC → im Sommer 7:05, im Winter 7:05 Uhr deutscher Zeit (der jeweils frühere Lauf wird übersprungen)
  perform cron.schedule('erinnerungen-morgens', '5 5,6 * * *', $job$select privat.erinnerungen_ausloesen('morgens')$job$);
  -- nachmittags: 14:05 und 15:05 UTC → 16:05 Uhr deutscher Zeit
  perform cron.schedule('erinnerungen-nachmittags', '5 14,15 * * *', $job$select privat.erinnerungen_ausloesen('nachmittags')$job$);
end
$plan$;
