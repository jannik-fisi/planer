-- Etappe 4b: „Nochmal aufführen“
--
-- Aus einer (meist vergangenen) Veranstaltung wird eine neue Aufführung desselben Konzepts:
--   • Gibt es noch kein Konzept, wird eins mit dem Namen der Veranstaltung angelegt und die alte
--     Veranstaltung damit verknüpft. So hängen alle Aufführungen mit ihren Nachbesprechungen zusammen.
--   • Kopiert werden: Zeitplan, Aufgaben (ohne Personen, Deadlines um denselben Abstand verschoben,
--     nie vor heute), Dateien (Links), Sichtbarkeit, Vorlage und bei „Nur Eingeladene“ die Eingeladenen.
--   • Die Technik-Liste kommt mit Etappe 5 dazu (als neue Anfrage an die Technik).
--
-- Alles in einem Schritt auf dem Server: Wer nochmal aufführt, muss die alte Veranstaltung nur sehen
-- dürfen, nicht verwalten (z. B. ein Mitglied, das den Star-Wars-GoDi von Emma wiederholen will).

create function public.veranstaltung_nochmal(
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

  return neu;
end $$;

-- Schutz-Regel „veranstaltung_pruefen“ (aus Etappe 2b) erweitert: Beim „Nochmal aufführen“ darf genau
-- die Verknüpfung mit dem neuen Konzept gesetzt werden. Über die App-Schnittstelle lässt sich die
-- Einstellung nicht setzen, nur diese Funktion tut es.
create or replace function privat.veranstaltung_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('juki.konzept_verknuepfen', true) = 'ja'
     and (to_jsonb(new) - 'konzept_id') = (to_jsonb(old) - 'konzept_id') and old.konzept_id is null then
    return new;
  end if;
  if auth.uid() is not null and not privat.darf_verwalten(old.id)
     and (to_jsonb(new) - 'ort') is distinct from (to_jsonb(old) - 'ort') then
    raise exception 'Du darfst bei dieser Veranstaltung nur Ort und Zeitplan ändern.' using errcode = '42501';
  end if;
  return new;
end $$;

comment on function public.veranstaltung_nochmal(uuid, text, date, text, uuid) is
  'Neue Aufführung desselben Konzepts: Zeitplan, Aufgaben (ohne Personen, verschoben) und Dateien werden kopiert.';

revoke all on function public.veranstaltung_nochmal(uuid, text, date, text, uuid) from public, anon;
grant execute on function public.veranstaltung_nochmal(uuid, text, date, text, uuid) to authenticated;
