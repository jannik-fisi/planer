-- Löschfrist und Protokoll-Kopie (Owner, 03.12.)
--
-- 1. Löschfrist: Ein Jahr nach der Veranstaltung werden automatisch gelöscht
--      • Kontaktdaten der externen Ansprechperson (Name, Handy, E-Mail)
--      • der Mailverlauf mit ihr („Mails an …“)
--      • Leih-Protokolle mit Unterschrift (das Bild räumt danach der Morgen-Lauf der Erinnerungen weg,
--        weil keine Zeile mehr darauf zeigt)
--    Die Veranstaltung selbst bleibt (Archiv, Konzepte, Nachbesprechung). Läuft jede Nacht.
-- 2. Protokoll-Kopie: Beim Unterschreiben kann zusätzlich die Mail-Adresse der unterschreibenden Person
--    eingetragen werden. Sie bekommt das Protokoll dann auch (eigene Mail, die Adressen sehen sich nicht).

alter table public.leih_protokolle
  add column kopie_an text check (length(kopie_an) <= 200 and kopie_an ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
comment on column public.leih_protokolle.kopie_an is
  'Optional: Mail-Adresse der unterschreibenden Person für eine Kopie des Protokolls (wird mit der Löschfrist gelöscht)';

create function privat.loeschfristen_anwenden()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  grenze      date := (now() at time zone 'Europe/Berlin')::date - interval '1 year';
  kontakte    int;
  mails       int;
  protokolle  int;
begin
  delete from public.ansprechpersonen a using public.veranstaltungen v
   where v.id = a.veranstaltung_id and v.datum < grenze;
  get diagnostics kontakte = row_count;
  delete from public.anfrage_mails m using public.veranstaltungen v
   where v.id = m.veranstaltung_id and v.datum < grenze;
  get diagnostics mails = row_count;
  delete from public.leih_protokolle p using public.veranstaltungen v
   where v.id = p.veranstaltung_id and v.datum < grenze;
  get diagnostics protokolle = row_count;
  if kontakte + mails + protokolle > 0 then
    raise log 'Löschfrist: % Ansprechpersonen, % Mails, % Leih-Protokolle gelöscht', kontakte, mails, protokolle;
  end if;
  return jsonb_build_object('ansprechpersonen', kontakte, 'mails', mails, 'protokolle', protokolle);
end $$;
comment on function privat.loeschfristen_anwenden() is
  'Löscht Kontaktdaten, Mailverlauf und Leih-Protokolle 1 Jahr nach der Veranstaltung. Jede Nacht per pg_cron.';
revoke all on function privat.loeschfristen_anwenden() from public, anon, authenticated;
grant execute on function privat.loeschfristen_anwenden() to service_role;

do $plan$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron nicht verfügbar – Löschfrist-Zeitplan übersprungen.';
    return;
  end if;
  create extension if not exists pg_cron with schema pg_catalog;
  -- 3:15 Uhr UTC (4:15 bzw. 5:15 Uhr in Deutschland)
  perform cron.schedule('loeschfristen', '15 3 * * *', $job$select privat.loeschfristen_anwenden()$job$);
end
$plan$;
