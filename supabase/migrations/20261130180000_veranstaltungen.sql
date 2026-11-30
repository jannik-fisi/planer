-- Etappe 4a: Veranstaltungen anlegen (mit Vorlage)
--
-- Beim Anlegen passiert viel auf einmal: Veranstaltung, Aufgaben aus der Vorlage (mit Deadline-Abstand),
-- Standard-Zeitplan der Vorlage und bei „Nur Eingeladene“ die Liste der Eingeladenen.
-- Das läuft hier in EINEM Schritt auf dem Server: Entweder klappt alles oder gar nichts.
--
-- Warum nicht einfach aus der App? Wer anlegt und eine andere Person als Leitung einträgt, darf danach
-- keine Aufgaben mehr anlegen (das darf nur die Veranstaltungsleitung bzw. die Leitung). Die Funktion
-- prüft deshalb selbst, wer anlegen darf, und legt dann alles in einem Rutsch an.

create function public.veranstaltung_anlegen(
  p_titel        text,
  p_datum        date,
  p_vorlage_id   uuid,
  p_ort          text,
  p_sichtbarkeit text,
  p_leitung_id   uuid,
  p_eingeladene  uuid[] default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ich     uuid := privat.ich();
  leitung uuid := coalesce(p_leitung_id, privat.ich());
  neu     uuid;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Veranstaltungen anlegen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_titel, ''))) = 0 or p_datum is null then
    raise exception 'Bitte Name und Datum eintragen.' using errcode = 'P0001';
  end if;
  if p_sichtbarkeit not in ('alle', 'technik', 'eingeladene') then
    raise exception 'Unbekannte Sichtbarkeit.' using errcode = 'P0001';
  end if;
  if p_sichtbarkeit = 'technik' and not privat.technik_oder_leitung() then
    raise exception '„Nur Technik“ können nur Technik und Leitung wählen.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.personen p where p.id = leitung and p.entfernt_am is null) then
    raise exception 'Diese Person kann keine Leitung übernehmen.' using errcode = 'P0001';
  end if;
  if p_vorlage_id is not null and not exists (select 1 from public.vorlagen v where v.id = p_vorlage_id) then
    raise exception 'Diese Vorlage gibt es nicht mehr.' using errcode = 'P0001';
  end if;

  insert into public.veranstaltungen (titel, datum, art, vorlage_id, ort, sichtbarkeit, leitung_id, erstellt_von)
  values (btrim(p_titel), p_datum, 'juki', p_vorlage_id,
          coalesce(nullif(btrim(p_ort), ''), 'Pauluskirche'), p_sichtbarkeit, leitung, ich)
  returning id into neu;

  -- Aufgaben aus der Vorlage; Deadlines, die schon vorbei wären, landen auf heute
  insert into public.aufgaben (veranstaltung_id, titel, faellig_am)
  select neu, va.titel, greatest(p_datum + va.tage_relativ, current_date)
  from public.vorlage_aufgaben va
  where va.vorlage_id = p_vorlage_id
  order by va.reihenfolge;

  -- Standard-Zeitplan der Vorlage, z. B. 15:00 Aufbau · 16:00 Probe · 18:00 Beginn
  insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was)
  select neu, (z ->> 'zeit')::time, z ->> 'was'
  from public.vorlagen v, jsonb_array_elements(v.standard_zeitplan) z
  where v.id = p_vorlage_id and z ? 'zeit' and z ? 'was';

  -- „Nur Eingeladene“: ausgewählte Personen + Leitung + wer anlegt
  if p_sichtbarkeit = 'eingeladene' then
    insert into public.veranstaltung_eingeladene (veranstaltung_id, person_id)
    select distinct neu, p.id
    from public.personen p
    where p.entfernt_am is null
      and (p.id = any (coalesce(p_eingeladene, '{}')) or p.id in (ich, leitung));
  end if;

  return neu;
end $$;

comment on function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[]) is
  'Legt eine Veranstaltung an, mit Aufgaben und Zeitplan aus der Vorlage. Darf jedes Mitglied.';

revoke all on function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[]) from public, anon;
grant execute on function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[]) to authenticated;

-- Datum ändern und offene Deadlines um denselben Abstand mitverschieben (in einem Schritt).
-- Läuft mit den Rechten der aufrufenden Person (security invoker): Die normalen Regeln gelten,
-- nur Leitung und Veranstaltungsleitung kommen durch.
create function public.veranstaltung_verschieben(p_id uuid, p_datum date, p_deadlines_mit boolean default true)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  alt date;
begin
  select v.datum into alt from public.veranstaltungen v where v.id = p_id;
  if alt is null or not privat.darf_verwalten(p_id) then
    raise exception 'Das Datum ändert die Veranstaltungsleitung.' using errcode = '42501';
  end if;
  if p_datum is null then
    raise exception 'Bitte ein Datum eintragen.' using errcode = 'P0001';
  end if;
  update public.veranstaltungen set datum = p_datum where id = p_id;
  if p_deadlines_mit and p_datum <> alt then
    update public.aufgaben
       set faellig_am = greatest(faellig_am + (p_datum - alt), current_date)
     where veranstaltung_id = p_id and erledigt_am is null;
  end if;
end $$;

comment on function public.veranstaltung_verschieben(uuid, date, boolean) is
  'Neues Datum; offene Deadlines wandern mit. Nur Leitung und Veranstaltungsleitung.';

revoke all on function public.veranstaltung_verschieben(uuid, date, boolean) from public, anon;
grant execute on function public.veranstaltung_verschieben(uuid, date, boolean) to authenticated;
