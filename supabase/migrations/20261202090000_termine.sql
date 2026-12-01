-- Termine vor der Veranstaltung (Wunsch des Owners aus dem Test, 01.12.)
--
-- Der Zeitplan gilt nur für den Tag selbst (15:00 Aufbau · 18:00 Beginn). Proben, Planungstreffen usw.
-- finden aber an anderen Tagen statt. Dafür gibt es jetzt „Termine“ an einer Veranstaltung:
--   • Datum, Uhrzeit (optional), Ort (optional), Notiz
--   • Leute tragen sich ein („Ich bin dabei“), Gäste für ihre Gemeinde („Wir sind dabei“)
--   • Wer eingetragen ist, bekommt eine Erinnerung am Nachmittag davor und am Morgen des Termins
--   • „Nochmal aufführen“ übernimmt die Termine mit gleichem Abstand, „Datum ändern“ verschiebt sie mit
--
-- Rechte wie beim Zeitplan: sehen, wer die Veranstaltung sieht; anlegen/ändern/löschen die Leitung,
-- die Veranstaltungsleitung und (bei Technik-Anfragen) die Technik.

create table public.termine (
  id               uuid primary key default gen_random_uuid(),
  veranstaltung_id uuid not null references public.veranstaltungen (id) on delete cascade,
  titel            text not null check (length(btrim(titel)) between 1 and 80),
  datum            date not null,
  uhrzeit          time,
  ort              text check (length(ort) <= 120),
  notiz            text check (length(notiz) <= 1000),
  erstellt_von     uuid references public.personen (id) on delete set null default privat.ich(),
  erstellt_am      timestamptz not null default now()
);
create index on public.termine (veranstaltung_id);
create index on public.termine (datum);
comment on table public.termine is 'Termine vor (oder nach) einer Veranstaltung: Proben, Planungstreffen …';

-- Wer ist dabei? Eine Person ODER eine Gast-Gemeinde pro Zeile
create table public.termin_teilnahmen (
  id             uuid primary key default gen_random_uuid(),
  termin_id      uuid not null references public.termine (id) on delete cascade,
  person_id      uuid references public.personen (id) on delete cascade default privat.ich(),
  gemeinde_id    uuid references public.gemeinden (id) on delete cascade default privat.meine_gemeinde(),
  eingetragen_am timestamptz not null default now(),
  check (num_nonnulls(person_id, gemeinde_id) = 1)
);
create unique index termin_teilnahmen_person on public.termin_teilnahmen (termin_id, person_id) where person_id is not null;
create unique index termin_teilnahmen_gemeinde on public.termin_teilnahmen (termin_id, gemeinde_id) where gemeinde_id is not null;
create index on public.termin_teilnahmen (person_id);

alter table public.termine enable row level security;
alter table public.termin_teilnahmen enable row level security;

-- Rechte ausdrücklich vergeben (nie auf automatische Freigaben verlassen)
revoke all on public.termine, public.termin_teilnahmen from anon, authenticated;
grant select, insert, delete on public.termine, public.termin_teilnahmen to authenticated;
grant update (titel, datum, uhrzeit, ort, notiz) on public.termine to authenticated;
grant select, insert, update, delete on public.termine, public.termin_teilnahmen to service_role;

-- Termine ----------------------------------------------------------------------
create policy "Termine: sieht, wer die Veranstaltung sieht"
  on public.termine for select to authenticated using (privat.darf_sehen(veranstaltung_id));
create policy "Termine: Verwaltende und Technik legen an"
  on public.termine for insert to authenticated with check (privat.darf_zeitplan(veranstaltung_id));
create policy "Termine: Verwaltende und Technik ändern"
  on public.termine for update to authenticated
  using (privat.darf_zeitplan(veranstaltung_id)) with check (privat.darf_zeitplan(veranstaltung_id));
create policy "Termine: Verwaltende und Technik löschen"
  on public.termine for delete to authenticated using (privat.darf_zeitplan(veranstaltung_id));

-- Ein Termin bleibt bei seiner Veranstaltung
create function privat.termin_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.veranstaltung_id is distinct from old.veranstaltung_id then
    raise exception 'Ein Termin kann nicht zu einer anderen Veranstaltung wandern.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger termin_pruefen
  before update on public.termine
  for each row execute function privat.termin_pruefen();

-- Teilnahmen -------------------------------------------------------------------
create policy "Termin-Teilnahmen: sieht, wer die Veranstaltung sieht"
  on public.termin_teilnahmen for select to authenticated
  using (exists (select 1 from public.termine t where t.id = termin_id and privat.darf_sehen(t.veranstaltung_id)));
create policy "Termin-Teilnahmen: sich selbst (oder die eigene Gemeinde) eintragen"
  on public.termin_teilnahmen for insert to authenticated
  with check (((person_id = (select privat.ich()) and gemeinde_id is null)
                or (gemeinde_id = (select privat.meine_gemeinde()) and person_id is null))
              and exists (select 1 from public.termine t where t.id = termin_id and privat.darf_sehen(t.veranstaltung_id)));
create policy "Termin-Teilnahmen: selbst austragen, Verwaltende können austragen"
  on public.termin_teilnahmen for delete to authenticated
  using (person_id = (select privat.ich()) or gemeinde_id = (select privat.meine_gemeinde())
         or exists (select 1 from public.termine t where t.id = termin_id and privat.darf_zeitplan(t.veranstaltung_id)));

-- Gäste sehen auch die Namen der Leute, die bei Terminen ihrer Veranstaltungen dabei sind
create or replace function privat.gast_sieht_person(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with meine as (
    select vg.veranstaltung_id as v from public.veranstaltung_gemeinden vg
    where vg.gemeinde_id = privat.meine_gemeinde()
  )
  select exists (select 1 from public.veranstaltungen e join meine on meine.v = e.id where e.leitung_id = p)
      or exists (select 1 from public.aufgaben a join meine on meine.v = a.veranstaltung_id where a.person_id = p)
      or exists (select 1 from public.kommentare k join public.aufgaben a on a.id = k.aufgabe_id
                 join meine on meine.v = a.veranstaltung_id where k.person_id = p)
      or exists (select 1 from public.technik_anfragen t join meine on meine.v = t.veranstaltung_id
                 where t.zustaendig_id = p)
      or exists (select 1 from public.technik_vor_ort t join meine on meine.v = t.veranstaltung_id
                 where t.person_id = p)
      or exists (select 1 from public.termin_teilnahmen tt join public.termine t on t.id = tt.termin_id
                 join meine on meine.v = t.veranstaltung_id where tt.person_id = p)
$$;

-- „Datum ändern“: kommende Termine wandern zusammen mit den offenen Deadlines mit ----------------
create or replace function public.veranstaltung_verschieben(p_id uuid, p_datum date, p_deadlines_mit boolean default true)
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
    update public.termine
       set datum = greatest(datum + (p_datum - alt), current_date)
     where veranstaltung_id = p_id and datum >= current_date;
  end if;
end $$;
comment on function public.veranstaltung_verschieben(uuid, date, boolean) is
  'Neues Datum; offene Deadlines und kommende Termine wandern mit. Nur Leitung und Veranstaltungsleitung.';

-- „Nochmal aufführen“ übernimmt die Termine mit gleichem Abstand --------------------------------
-- (gleiche Funktion wie in …_geraete_leihgaben.sql, ergänzt um die Termine)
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

  -- Termine (Proben, Planungstreffen) mit gleichem Abstand zur Veranstaltung, ohne Teilnehmende
  insert into public.termine (veranstaltung_id, titel, datum, uhrzeit, ort, notiz, erstellt_von)
  select neu, t.titel, greatest(t.datum + abstand, current_date), t.uhrzeit, t.ort, t.notiz, ich
  from public.termine t where t.veranstaltung_id = alt.id
  order by t.datum, t.uhrzeit;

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

-- Erinnerungen für Eingetragene: nachmittags am Vortag („termin_morgen“), morgens am Tag („termin_heute“)
alter table public.erinnerungen_gesendet drop constraint erinnerungen_gesendet_art_check;
alter table public.erinnerungen_gesendet add constraint erinnerungen_gesendet_art_check
  check (art in ('in3', 'heute', 'ueberfaellig', 'kein_techniker', 'nm_heute', 'nm_morgen', 'termin_heute', 'termin_morgen'));
