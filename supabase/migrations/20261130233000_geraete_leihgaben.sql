-- Etappe 5b-2: Geräte planen, Leihgaben, Leih-Protokoll mit Unterschrift, Technik beim „Nochmal aufführen“
--
-- Geräte verplanen, Packliste und Raus/Zurück/Schaden gab es in der Datenbank schon seit Etappe 2b
-- (Tabelle reservierungen, Schutz-Regel gegen Überbuchung). Neu hier:
--   1. Unterschriften der Leih-Protokolle im Foto-Speicher, Ordner „protokolle/“ (nur Technik und Leitung)
--   2. „Nochmal aufführen“ fragt die Technik vom letzten Mal automatisch neu an

-- 1. Unterschriften -----------------------------------------------------------
do $speicher$
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    raise notice 'Kein Speicher-Dienst in dieser Datenbank – Unterschriften werden übersprungen.';
    return;
  end if;

  execute $q$create policy "Fotos: Unterschriften sehen Technik und Leitung"
    on storage.objects for select to authenticated
    using (bucket_id = 'fotos' and split_part(name, '/', 1) = 'protokolle' and privat.technik_oder_leitung())$q$;

  execute $q$create policy "Fotos: Unterschriften speichern Technik und Leitung"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'fotos' and split_part(name, '/', 1) = 'protokolle'
                and lower(name) ~ '\.png$' and privat.technik_oder_leitung())$q$;

  execute $q$create policy "Fotos: Unterschriften löscht die Leitung"
    on storage.objects for delete to authenticated
    using (bucket_id = 'fotos' and split_part(name, '/', 1) = 'protokolle' and privat.ist_leitung())$q$;
end
$speicher$;

-- Ein Leih-Protokoll muss auf eine Unterschrift im Ordner „protokolle/“ zeigen
alter table public.leih_protokolle
  add constraint leih_protokolle_unterschrift_ordner check (unterschrift_pfad ~ '^protokolle/[A-Za-z0-9._-]+$');

-- 2. „Nochmal aufführen“ mit Technik-Anfrage ----------------------------------
-- (gleiche Funktion wie in …_nochmal_auffuehren.sql, ergänzt um den Technik-Teil am Ende)
create or replace function public.veranstaltung_nochmal(
  p_quelle     uuid,
  p_titel      text,
  p_datum      date,
  p_ort        text,
  p_leitung_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ich     uuid := privat.ich();
  leitung uuid := coalesce(p_leitung_id, privat.ich());
  alt     public.veranstaltungen;
  konzept uuid;
  neu     uuid;
  abstand int;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Veranstaltungen anlegen.' using errcode = '42501';
  end if;
  select * into alt from public.veranstaltungen where id = p_quelle;
  if not found or not privat.darf_sehen(p_quelle) then
    raise exception 'Diese Veranstaltung gibt es nicht (mehr).' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_titel, ''))) = 0 or p_datum is null then
    raise exception 'Bitte Name und Datum eintragen.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.personen p where p.id = leitung and p.entfernt_am is null) then
    raise exception 'Diese Person kann keine Leitung übernehmen.' using errcode = 'P0001';
  end if;

  -- Konzept finden oder anlegen
  konzept := alt.konzept_id;
  if konzept is null then
    insert into public.konzepte (name, erstellt_von) values (alt.titel, ich) returning id into konzept;
    -- Die alte Veranstaltung darf hier verknüpft werden, auch wenn man sie nicht verwaltet
    -- (nur für diesen einen Schritt, siehe Schutz-Regel unten)
    perform set_config('juki.konzept_verknuepfen', 'ja', true);
    update public.veranstaltungen set konzept_id = konzept where id = alt.id;
    perform set_config('juki.konzept_verknuepfen', '', true);
  end if;

  abstand := p_datum - alt.datum;

  insert into public.veranstaltungen (titel, datum, art, vorlage_id, ort, sichtbarkeit, leitung_id, erstellt_von, konzept_id)
  values (btrim(p_titel), p_datum, 'juki', alt.vorlage_id,
          coalesce(nullif(btrim(p_ort), ''), alt.ort),
          -- „Nur Technik“ darf nur Technik/Leitung wählen; sonst wird es „Alle in der JuKi“
          case when alt.sichtbarkeit = 'technik' and not privat.technik_oder_leitung() then 'alle' else alt.sichtbarkeit end,
          leitung, ich, konzept)
  returning id into neu;

  insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was)
  select neu, z.uhrzeit, z.was from public.zeitplan_punkte z where z.veranstaltung_id = alt.id;

  insert into public.aufgaben (veranstaltung_id, titel, beschreibung, faellig_am)
  select neu, a.titel, a.beschreibung, greatest(a.faellig_am + abstand, current_date)
  from public.aufgaben a where a.veranstaltung_id = alt.id
  order by a.faellig_am;

  insert into public.dateien (veranstaltung_id, titel, link, person_id)
  select neu, d.titel, d.link, ich
  from public.dateien d where d.veranstaltung_id = alt.id and d.link is not null;

  if alt.sichtbarkeit = 'eingeladene' then
    insert into public.veranstaltung_eingeladene (veranstaltung_id, person_id)
    select distinct neu, p.id
    from public.personen p
    where p.entfernt_am is null
      and (p.id in (ich, leitung)
           or p.id in (select e.person_id from public.veranstaltung_eingeladene e where e.veranstaltung_id = alt.id));
  end if;

  -- Technik: Was beim letzten Mal geplant war, geht als neue Anfrage an die Technik (Geräte werden nicht
  -- automatisch reserviert – ob sie am neuen Tag frei sind, prüft die Technik beim Planen)
  if exists (select 1 from public.reservierungen r where r.veranstaltung_id = alt.id) then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person)
    select neu,
           left('Technik wie bei der Aufführung am ' || to_char(alt.datum, 'DD.MM.YYYY') || ': '
                || string_agg(r.anzahl || '× ' || t.name, ', ' order by t.kategorie, t.name) || '.', 2000),
           'angefragt', ich
    from public.reservierungen r join public.teile t on t.id = r.teil_id
    where r.veranstaltung_id = alt.id;
  elsif exists (select 1 from public.technik_anfragen t where t.veranstaltung_id = alt.id and t.status <> 'abgelehnt') then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person)
    select neu, left('Technik wie bei der Aufführung am ' || to_char(alt.datum, 'DD.MM.YYYY') || ': ' || t.beschreibung, 2000),
           'angefragt', ich
    from public.technik_anfragen t where t.veranstaltung_id = alt.id;
  end if;

  return neu;
end $$;

