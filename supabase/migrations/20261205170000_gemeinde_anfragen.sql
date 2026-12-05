-- Gemeinden stellen selbst Anfragen + Rückfragen an Gemeinden in der App (Owner, 05.12.2026)
--
-- 1. Eine Gemeinde stellt im Gast-Zugang eine Anfrage (gast_anfrage_eintragen): was, wann, wo, Wunsch
--    „Technik“ und/oder „Helfende“ und eine Beschreibung. Die Anfrage ist zuerst „offen“ und nur für die
--    Leitung (und die Gemeinde) sichtbar; die Leitung bekommt eine Handy-Nachricht.
-- 2. Die Leitung entscheidet (anfrage_verteilen): an die Technik (Technik-Anfrage, Handy-Nachricht an alle aus
--    der Technik), an alle als Helfenden-Suche, oder beides – oder lehnt ab (anfrage_ablehnen, Mail + Nachricht).
-- 3. Rückfragen zu einer Anfrage einer Gemeinde erscheinen im Gast-Zugang (Handy-Nachricht + Mail an die
--    hinterlegte Adresse). Die Gemeinde antwortet direkt in der App (gast_antworten).

alter table public.veranstaltungen
  add column anfrage_gemeinde  uuid references public.gemeinden (id) on delete set null,
  add column anfrage_status    text check (anfrage_status in ('offen', 'verteilt', 'abgelehnt')),
  add column anfrage_ablehnung text check (length(anfrage_ablehnung) <= 1000),
  add column wunsch_technik    boolean not null default false,
  add column wunsch_helfende   int check (wunsch_helfende between 1 and 100);
comment on column public.veranstaltungen.anfrage_gemeinde is 'Gemeinde, die die Anfrage gestellt hat (Gast-Zugang).';
comment on column public.veranstaltungen.anfrage_status is 'Nur bei Anfragen aus dem Gast-Zugang: offen → verteilt / abgelehnt (setzen nur anfrage_verteilen/anfrage_ablehnen).';
create index on public.veranstaltungen (anfrage_status) where anfrage_status = 'offen';

-- Von welcher Gemeinde kommt eine Anfrage? (selbst gestellt oder von der JuKi für sie eingetragen)
create function privat.anfrage_gemeinde(v uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select e.anfrage_gemeinde from public.veranstaltungen e where e.id = v),
    (select t.angefragt_von_gemeinde from public.technik_anfragen t where t.veranstaltung_id = v))
$$;
revoke all on function privat.anfrage_gemeinde(uuid) from public, anon;
grant execute on function privat.anfrage_gemeinde(uuid) to authenticated, service_role;

-- Antworten, die eine Gemeinde in der App schreibt, tragen die Gemeinde als Absender
alter table public.anfrage_mails
  add column gemeinde_id uuid references public.gemeinden (id) on delete set null,
  add constraint anfrage_mails_ein_absender check (person_id is null or gemeinde_id is null);
comment on column public.anfrage_mails.gemeinde_id is 'Antwort einer Gemeinde aus dem Gast-Zugang (setzt nur gast_antworten).';
create index on public.anfrage_mails (veranstaltung_id, erstellt_am);
-- Aus der App dürfen Personen weiter nur ihre eigenen Antworten eintragen (Regel prüft person_id = ich)
revoke insert on public.anfrage_mails from authenticated;
grant insert (veranstaltung_id, art, text, person_id) on public.anfrage_mails to authenticated;
-- Die Leitung sieht die Nachrichten bei Anfragen von Gemeinden (sie stellt dort auch Rückfragen)
create policy "Anfrage-Mails: Leitung bei Anfragen von Gemeinden"
  on public.anfrage_mails for select to authenticated
  using ((select privat.ist_leitung()) and privat.anfrage_gemeinde(veranstaltung_id) is not null);

-- ---------------------------------------------------------------------------
-- Funktion „erinnerungen“ anstoßen (wie bei Kommentaren und Einladungen)
-- ---------------------------------------------------------------------------
create function privat.erinnerungen_anstossen(p_body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ziel  text := (select wert from public.app_schluessel where name = 'funktion_url');
  token text := (select wert from public.app_schluessel where name = 'job_token');
begin
  if ziel is null or token is null then return; end if;
  perform net.http_post(
    url := ziel,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-juki-job', token),
    body := p_body,
    timeout_milliseconds := 30000
  );
exception when others then
  raise warning 'Funktion „erinnerungen“ nicht angestoßen (%).', sqlerrm;
end $$;
revoke all on function privat.erinnerungen_anstossen(jsonb) from public, anon, authenticated;

-- Rückfrage an eine Gemeinde oder Antwort einer Gemeinde → Handy-Nachricht
create function privat.anfrage_nachricht_melden() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.art = 'rueckfrage' and privat.anfrage_gemeinde(new.veranstaltung_id) is not null)
     or (new.art = 'antwort' and new.gemeinde_id is not null) then
    perform privat.erinnerungen_anstossen(jsonb_build_object('aktion', 'anfrage_nachricht', 'mail', new.id));
  end if;
  return null;
end $$;
revoke all on function privat.anfrage_nachricht_melden() from public, anon, authenticated;
create trigger anfrage_nachricht_melden
  after insert on public.anfrage_mails
  for each row execute function privat.anfrage_nachricht_melden();

-- ---------------------------------------------------------------------------
-- Gast-Zugang: Anfrage stellen
-- ---------------------------------------------------------------------------
create function public.gast_anfrage_eintragen(
  p_titel         text,
  p_datum         date,
  p_ort           text,
  p_was           text,
  p_technik       boolean,
  p_helfende      int,
  p_kontakt_name  text default null,
  p_kontakt_handy text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gem   uuid := privat.meine_gemeinde();
  gname text;
  heute date := (now() at time zone 'Europe/Berlin')::date;
  neu   uuid;
begin
  if gem is null then
    raise exception 'Nur angemeldete Gemeinden können hier Anfragen stellen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_titel, ''))) = 0 or p_datum is null or length(btrim(coalesce(p_was, ''))) = 0 then
    raise exception 'Bitte ausfüllen: was stattfindet, wann und was ihr braucht.' using errcode = 'P0001';
  end if;
  if length(btrim(p_titel)) > 120 or length(btrim(coalesce(p_ort, ''))) > 120 or length(btrim(p_was)) > 2000
     or length(coalesce(p_kontakt_name, '')) > 100 or length(coalesce(p_kontakt_handy, '')) > 40 then
    raise exception 'Ein Feld ist zu lang.' using errcode = 'P0001';
  end if;
  if p_helfende is not null and (p_helfende < 1 or p_helfende > 100) then
    raise exception 'Bitte zwischen 1 und 100 Helfende angeben.' using errcode = 'P0001';
  end if;
  if p_datum < heute or p_datum > heute + 730 then
    raise exception 'Bitte ein Datum zwischen heute und in zwei Jahren wählen.' using errcode = 'P0001';
  end if;
  -- Schutz vor Versehen und Missbrauch: höchstens 5 neue Anfragen pro Tag und 10 offene
  if (select count(*) from public.veranstaltungen v
      where v.anfrage_gemeinde = gem and v.anfrage_status is not null and v.erstellt_am > now() - interval '1 day') >= 5 then
    raise exception 'Heute sind schon 5 Anfragen von euch eingegangen. Bitte morgen weiter, oder meldet euch direkt bei der JuKi.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.veranstaltungen v
      where v.anfrage_gemeinde = gem and v.anfrage_status = 'offen' and v.datum >= heute) >= 10 then
    raise exception 'Ihr habt schon 10 offene Anfragen. Bitte wartet, bis die JuKi sie bearbeitet hat.' using errcode = 'P0001';
  end if;

  select name into gname from public.gemeinden where id = gem;

  insert into public.veranstaltungen
    (titel, datum, art, ort, sichtbarkeit, leitung_id, erstellt_von, anfrage_von, anfrage_notiz,
     anfrage_gemeinde, anfrage_status, wunsch_technik, wunsch_helfende)
  values (btrim(p_titel), p_datum, 'anfrage', coalesce(nullif(btrim(p_ort), ''), 'Ort noch offen'), 'eingeladene',
          null, null, gname, btrim(p_was), gem, 'offen', coalesce(p_technik, false), p_helfende)
  returning id into neu;

  insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values (neu, gem);

  if coalesce(nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), '')) is not null then
    insert into public.ansprechpersonen (veranstaltung_id, name, handy)
    values (neu, nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), ''));
  end if;

  perform privat.erinnerungen_anstossen(jsonb_build_object('aktion', 'anfrage_neu', 'veranstaltung', neu));
  return neu;
end $$;
comment on function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text) is
  'Gast-Zugang: Gemeinde stellt eine Anfrage (art anfrage, Stand offen, zuerst nur für die Leitung sichtbar).';
revoke all on function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text) from public, anon;
grant execute on function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Leitung: offene Anfrage verteilen oder ablehnen
-- ---------------------------------------------------------------------------
create function public.anfrage_verteilen(p_veranstaltung uuid, p_technik boolean, p_helfende int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.veranstaltungen;
begin
  if not privat.ist_leitung() then
    raise exception 'Anfragen verteilt die Leitung.' using errcode = '42501';
  end if;
  select * into e from public.veranstaltungen where id = p_veranstaltung for update;
  if not found or e.anfrage_status is distinct from 'offen' then
    raise exception 'Diese Anfrage ist schon bearbeitet.' using errcode = 'P0001';
  end if;
  if not coalesce(p_technik, false) and p_helfende is null then
    raise exception 'Wähle Technik, Helfende oder beides.' using errcode = 'P0001';
  end if;
  if p_helfende is not null and (p_helfende < 1 or p_helfende > 100) then
    raise exception 'Bitte zwischen 1 und 100 Helfende angeben.' using errcode = 'P0001';
  end if;

  if coalesce(p_technik, false) then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person, angefragt_von_gemeinde)
    values (e.id, left(coalesce(e.anfrage_notiz, e.titel), 2000), 'angefragt', null, e.anfrage_gemeinde)
    on conflict (veranstaltung_id) do nothing;
  end if;

  -- Wer verteilt, ist bei der JuKi Ansprechperson der Anfrage (Veranstaltungsleitung)
  update public.veranstaltungen
     set anfrage_status = 'verteilt',
         helfende_gesucht = p_helfende,
         sichtbarkeit = case when p_helfende is not null then 'alle' else 'technik' end,
         leitung_id = coalesce(leitung_id, privat.ich())
   where id = e.id;

  if coalesce(p_technik, false) then
    perform privat.erinnerungen_anstossen(jsonb_build_object('aktion', 'anfrage_technik', 'veranstaltung', e.id));
  end if;
end $$;
revoke all on function public.anfrage_verteilen(uuid, boolean, int) from public, anon;
grant execute on function public.anfrage_verteilen(uuid, boolean, int) to authenticated;

create function public.anfrage_ablehnen(p_veranstaltung uuid, p_grund text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privat.ist_leitung() then
    raise exception 'Anfragen bearbeitet die Leitung.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_grund, ''))) = 0 or length(p_grund) > 1000 then
    raise exception 'Bitte kurz begründen (höchstens 1000 Zeichen).' using errcode = 'P0001';
  end if;
  update public.veranstaltungen set anfrage_status = 'abgelehnt', anfrage_ablehnung = btrim(p_grund)
   where id = p_veranstaltung and anfrage_status = 'offen';
  if not found then
    raise exception 'Diese Anfrage ist schon bearbeitet.' using errcode = 'P0001';
  end if;
  perform privat.erinnerungen_anstossen(jsonb_build_object('aktion', 'anfrage_abgelehnt', 'veranstaltung', p_veranstaltung));
end $$;
revoke all on function public.anfrage_ablehnen(uuid, text) from public, anon;
grant execute on function public.anfrage_ablehnen(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Gast-Zugang: Rückfragen lesen und beantworten (nur zu Anfragen der eigenen Gemeinde)
-- ---------------------------------------------------------------------------
create function public.gast_rueckfragen(p_veranstaltung uuid)
returns table (id uuid, art text, text text, erstellt_am timestamptz, von text, von_uns boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.art, m.text, m.erstellt_am,
         coalesce(p.name, g.name, 'JuKi'), m.gemeinde_id is not null
  from public.anfrage_mails m
  left join public.personen p on p.id = m.person_id
  left join public.gemeinden g on g.id = m.gemeinde_id
  where m.veranstaltung_id = p_veranstaltung
    and privat.meine_gemeinde() is not null
    and privat.anfrage_gemeinde(p_veranstaltung) = privat.meine_gemeinde()
    and (m.art = 'rueckfrage' or (m.art = 'antwort' and m.gemeinde_id is not null))
  order by m.erstellt_am, (m.art = 'antwort')
$$;
revoke all on function public.gast_rueckfragen(uuid) from public, anon;
grant execute on function public.gast_rueckfragen(uuid) to authenticated;

create function public.gast_antworten(p_veranstaltung uuid, p_text text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gem uuid := privat.meine_gemeinde();
  neu uuid;
begin
  if gem is null or privat.anfrage_gemeinde(p_veranstaltung) is distinct from gem then
    raise exception 'Antworten könnt ihr nur zu euren eigenen Anfragen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_text, ''))) = 0 or length(p_text) > 3000 then
    raise exception 'Bitte eine Antwort schreiben (höchstens 3000 Zeichen).' using errcode = 'P0001';
  end if;
  if (select count(*) from public.anfrage_mails m where m.gemeinde_id = gem and m.erstellt_am > now() - interval '1 hour') >= 20 then
    raise exception 'Das waren gerade sehr viele Nachrichten. Bitte später weiterschreiben.' using errcode = 'P0001';
  end if;
  insert into public.anfrage_mails (veranstaltung_id, art, text, person_id, gemeinde_id)
  values (p_veranstaltung, 'antwort', btrim(p_text), null, gem)
  returning id into neu;
  return neu;
end $$;
revoke all on function public.gast_antworten(uuid, text) from public, anon;
grant execute on function public.gast_antworten(uuid, text) to authenticated;

-- Für die Startseite der Gemeinde: zu welchen Anfragen wartet eine Rückfrage auf Antwort?
create function public.gast_offene_rueckfragen() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select x.veranstaltung_id from (
    select distinct on (m.veranstaltung_id) m.veranstaltung_id, m.art
    from public.anfrage_mails m
    where privat.meine_gemeinde() is not null
      and privat.anfrage_gemeinde(m.veranstaltung_id) = privat.meine_gemeinde()
      and (m.art = 'rueckfrage' or (m.art = 'antwort' and m.gemeinde_id is not null))
    -- bei gleicher Uhrzeit (z. B. in einem Zug eingetragen) zählt die Antwort als neuer
    order by m.veranstaltung_id, m.erstellt_am desc, (m.art = 'antwort') desc
  ) x
  where x.art = 'rueckfrage'
$$;
revoke all on function public.gast_offene_rueckfragen() from public, anon;
grant execute on function public.gast_offene_rueckfragen() to authenticated;
