-- Paket 2: Inventur „Stimmt nicht“ (Owner, 03.12.2026)
-- Pro Teil „Passt“ oder „Stimmt nicht“ mit gefundener Anzahl und Grund. Beim Abschließen wird
-- gemerkt, wie viele Stücke fehlen (teile.fehlt). Fehlende Stücke zählen bei NEUEN Planungen
-- nicht als verfügbar; bestehende Planungen bleiben unverändert (die App zeigt eine Warnung).
-- Die Nachricht an die Technik schickt die Funktion „erinnerungen“ (Aktion „inventur“).

alter table public.inventur_pruefungen
  add column gefunden int check (gefunden >= 0),           -- leer = passt (alle da)
  add column grund    text check (length(grund) <= 500);

alter table public.teile
  add column fehlt int not null default 0 check (fehlt >= 0);
comment on column public.teile.fehlt is 'Bei der letzten Inventur nicht gefundene Stücke („Gefunden“ setzt auf 0).';
grant update (fehlt) on public.teile to authenticated;

-- Nie mehr fehlend als vorhanden (z. B. wenn die Anzahl später verkleinert wird)
create function privat.teil_fehlt_begrenzen() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.fehlt := least(new.fehlt, new.anzahl);
  return new;
end $$;
create trigger teil_fehlt_begrenzen
  before insert or update of anzahl, fehlt on public.teile
  for each row execute function privat.teil_fehlt_begrenzen();

-- Abschließen: Prüfdatum wie bisher + fehlende Stücke merken („Passt“ = nichts fehlt)
create or replace function privat.inventur_abgeschlossen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.teile t
     set geprueft_am = (p.geprueft_am at time zone 'Europe/Berlin')::date,
         fehlt = case when p.gefunden is null then 0 else greatest(t.anzahl - p.gefunden, 0) end
    from public.inventur_pruefungen p
   where p.inventur_id = new.id and p.teil_id = t.id;
  return null;
end $$;

-- Verfügbarkeit: fehlende Stücke abziehen (geprüft nur beim Anlegen/Erhöhen → Bestehendes bleibt)
create or replace function privat.reservierung_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  teil   public.teile;
  tag    date;
  defekt int;
  belegt int;
begin
  if tg_op = 'UPDATE' and new.anzahl <= old.anzahl then return new; end if;
  -- Teil sperren, damit zwei Techniker nicht gleichzeitig das letzte Stück verplanen
  select * into teil from public.teile where id = new.teil_id for update;
  select datum into tag from public.veranstaltungen where id = new.veranstaltung_id;
  select count(*) into defekt from public.defekte where teil_id = new.teil_id and repariert_am is null;
  select coalesce(sum(r.anzahl), 0) into belegt
    from public.reservierungen r
    join public.veranstaltungen e on e.id = r.veranstaltung_id
    left join public.technik_anfragen t on t.veranstaltung_id = e.id
    where r.teil_id = new.teil_id and e.datum = tag and r.veranstaltung_id <> new.veranstaltung_id
      and coalesce(t.status, '') <> 'abgelehnt';
  if new.anzahl > teil.anzahl - defekt - teil.fehlt - belegt then
    raise exception 'Nicht genug frei: % ist am % nur noch %× verfügbar.',
      teil.name, to_char(tag, 'DD.MM.YYYY'), greatest(teil.anzahl - defekt - teil.fehlt - belegt, 0) using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Nachricht „Inventur: Teile fehlen“ nur einmal je Inventur und Person
alter table public.erinnerungen_gesendet drop constraint erinnerungen_gesendet_art_check;
alter table public.erinnerungen_gesendet add constraint erinnerungen_gesendet_art_check
  check (art in ('in3', 'heute', 'ueberfaellig', 'kein_techniker', 'nm_heute', 'nm_morgen', 'termin_heute', 'termin_morgen', 'inventur'));

revoke execute on function privat.teil_fehlt_begrenzen() from public, anon, authenticated;
revoke execute on function privat.inventur_abgeschlossen(), privat.reservierung_pruefen() from public, anon, authenticated;
