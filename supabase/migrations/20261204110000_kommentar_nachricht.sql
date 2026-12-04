-- Paket 3b: Sofort-Nachricht bei neuen Kommentaren, Gemeinden mit Push und Mail (Owner, 03.12.2026)
--
-- • Neuer Kommentar → die Datenbank stößt sofort die Funktion „erinnerungen“ an (wie die täglichen
--   Erinnerungen: pg_net + Ausweis „x-juki-job“). Die Funktion schickt Push an Veranstaltungsleitung,
--   zuständige Person und alle, die bei der Aufgabe schon kommentiert haben – nie an die Schreibenden.
--   Gemeinden bekommen Push (Gast-Zugang) und zusätzlich eine Mail an ihre Kontakt-Adresse.
-- • Gemeinden: Kontakt-Mail pflegt die Leitung (eigene Tabelle, nur Leitung sieht sie).
-- • Push-Abos gibt es jetzt auch für Gast-Zugänge (gemeinde_id statt person_id).

-- Kontakt-Mail der Gemeinden ---------------------------------------------------------------
create table public.gemeinde_kontakte (
  gemeinde_id  uuid primary key references public.gemeinden (id) on delete cascade,
  email        text not null check (length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  geaendert_am timestamptz not null default now()
);
comment on table public.gemeinde_kontakte is 'Mail-Adresse einer Gemeinde für Benachrichtigungen. Nur die Leitung sieht und pflegt sie.';
alter table public.gemeinde_kontakte enable row level security;
revoke all on public.gemeinde_kontakte from anon, authenticated;
grant select, insert, update, delete on public.gemeinde_kontakte to authenticated;
grant all on public.gemeinde_kontakte to service_role;
create policy "Gemeinde-Kontakte: nur Leitung" on public.gemeinde_kontakte
  for all to authenticated
  using ((select privat.ist_leitung())) with check ((select privat.ist_leitung()));

-- Push-Abos für Gast-Zugänge ----------------------------------------------------------------
alter table public.push_abos
  alter column person_id drop not null,
  add column gemeinde_id uuid references public.gemeinden (id) on delete cascade,
  add constraint push_abos_wem check (num_nonnulls(person_id, gemeinde_id) = 1);
create index on public.push_abos (gemeinde_id);

drop policy "Push: nur die eigenen Geräte sehen" on public.push_abos;
create policy "Push: nur die eigenen Geräte sehen" on public.push_abos for select to authenticated
  using (person_id = (select privat.ich()) or gemeinde_id = (select privat.meine_gemeinde()));
drop policy "Push: nur die eigenen Geräte abmelden" on public.push_abos;
create policy "Push: nur die eigenen Geräte abmelden" on public.push_abos for delete to authenticated
  using (person_id = (select privat.ich()) or gemeinde_id = (select privat.meine_gemeinde()));

create or replace function public.push_abo_speichern(p_endpoint text, p_p256dh text, p_auth text, p_geraet text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ich      uuid := privat.ich();
  gemeinde uuid := case when privat.ich() is null then privat.meine_gemeinde() end;
  sitzung  uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if ich is null and gemeinde is null then
    raise exception 'Nur Mitglieder der JuKi und eingeladene Gemeinden können Nachrichten einschalten.' using errcode = '42501';
  end if;
  -- Ein Handy gehört immer dem, der zuletzt darauf eingeschaltet hat
  delete from public.push_abos where endpoint = p_endpoint;
  insert into public.push_abos (person_id, gemeinde_id, endpoint, p256dh, auth, geraet, sitzung_id)
  values (ich, gemeinde, p_endpoint, p_p256dh, p_auth, left(p_geraet, 120), sitzung);
end $$;

-- Kommentar → Nachricht --------------------------------------------------------------------
alter table public.kommentare add column benachrichtigt_am timestamptz; -- setzt nur der Server (kein Recht für die App)
comment on column public.kommentare.benachrichtigt_am is 'Wann die Nachricht zu diesem Kommentar verschickt wurde (nur einmal).';

create function privat.kommentar_melden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ziel  text := (select wert from public.app_schluessel where name = 'funktion_url');
  token text := (select wert from public.app_schluessel where name = 'job_token');
begin
  -- Ein Kommentar darf nie daran scheitern, dass die Nachricht nicht rausgeht
  begin
    if ziel is not null and token is not null then
      perform net.http_post(
        url := ziel,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-juki-job', token),
        body := jsonb_build_object('aktion', 'kommentar', 'kommentar', new.id),
        timeout_milliseconds := 30000
      );
    end if;
  exception when others then
    raise warning 'Kommentar-Nachricht nicht angestoßen (%).', sqlerrm;
  end;
  return null;
end $$;
revoke all on function privat.kommentar_melden() from public, anon, authenticated;
create trigger kommentar_melden
  after insert on public.kommentare
  for each row execute function privat.kommentar_melden();
