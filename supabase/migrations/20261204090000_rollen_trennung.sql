-- Paket 2: klare Trennung Mitglieder / Technik (Owner, 03.12.2026)
--
--                                              Mitglied  Technik  Leitung  Leitung+Technik
--   Technik-Stand + wer vor Ort sehen             ✓        ✓        ✓          ✓
--   Technik anfragen / Anfrage von außen          ✓        ✓        ✓          ✓
--   Annehmen, ablehnen, Geräte planen, Packliste,
--   Leihgabe, Protokoll, Mails an Ansprechperson  –        ✓        –          ✓
--   Bestand, Defekte, Inventur, Import            –        ✓        –          ✓
--   Veranstaltungen, Aufgaben, Gemeinden,
--   Mitglieder verwalten (auch Techniker entfernen) –      –        ✓          ✓
--   Leitung-Rolle vergeben                        –        –        ✓          ✓
--   Technik-Rolle vergeben/wegnehmen              –        –        –          ✓
--
-- Umsetzung: Die Prüf-Funktion privat.technik_oder_leitung() steckt in rund 30 Regeln (Bestand,
-- Reservierungen, Defekte, Inventur, Leih-Protokolle, Mails, Technik-Anfragen, Foto-Speicher).
-- Statt jede Regel neu zu schreiben, bedeutet sie ab jetzt „nur Technik“. Der Name bleibt, weil
-- die Regeln sie fest eingebunden haben. Ansprechpersonen sieht die Leitung weiterhin (sie trägt
-- Anfragen von außen ein) – dafür wird darf_kontakt_sehen ausdrücklich angepasst.

create or replace function privat.technik_oder_leitung() returns boolean
language sql stable security definer set search_path = '' as $$
  -- Seit Paket 2 (04.12.2026): nur noch Technik. Name aus historischen Gründen.
  select privat.ist_technik()
$$;
comment on function privat.technik_oder_leitung() is
  'Seit 04.12.2026 gleichbedeutend mit privat.ist_technik() (Leitung ohne Technik-Rolle disponiert keine Technik).';

create or replace function privat.darf_kontakt_sehen(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select privat.ist_technik() or privat.ist_leitung()
      or exists (select 1 from public.veranstaltungen e where e.id = v
                 and privat.ich() in (e.erstellt_von, e.leitung_id))
$$;

-- Leitung + Technik in einer Person (bisher nur der Owner)
create function privat.ist_leitung_und_technik() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.personen p
                 where p.auth_user_id = auth.uid() and p.entfernt_am is null and p.ist_leitung and p.ist_technik)
$$;
revoke all on function privat.ist_leitung_und_technik() from public, anon;
grant execute on function privat.ist_leitung_und_technik() to authenticated, service_role;

-- Was bisher „nur Leitung“ war, macht jetzt die Technik -------------------------------
drop policy "Bestand: nur Leitung löscht" on public.teile;
create policy "Bestand: Technik löscht" on public.teile for delete to authenticated
  using ((select privat.ist_technik()));

drop policy "Defekte: nur Leitung löscht" on public.defekte;
create policy "Defekte: Technik löscht" on public.defekte for delete to authenticated
  using ((select privat.ist_technik()));

drop policy "Leih-Protokolle: nur Leitung löscht" on public.leih_protokolle;
create policy "Leih-Protokolle: Technik löscht" on public.leih_protokolle for delete to authenticated
  using ((select privat.ist_technik()));

drop policy "Inventur: laufende abbrechen (Technik), abgeschlossene löschen (nur Leitung)" on public.inventuren;
create policy "Inventur: Technik löscht oder bricht ab" on public.inventuren for delete to authenticated
  using ((select privat.ist_technik()));

-- Techniker vor Ort: Technik trägt sich selbst ein; andere eintragen/austragen nur Leitung+Technik
drop policy "Vor Ort: Technik trägt sich selbst ein, Leitung trägt Technik ein" on public.technik_vor_ort;
create policy "Vor Ort: Technik trägt sich selbst ein, Leitung+Technik auch andere" on public.technik_vor_ort
  for insert to authenticated
  with check ((select privat.ist_technik())
              and (person_id = (select privat.ich()) or (select privat.ist_leitung_und_technik())));
drop policy "Vor Ort: selbst austragen oder Leitung" on public.technik_vor_ort;
create policy "Vor Ort: selbst austragen oder Leitung+Technik" on public.technik_vor_ort
  for delete to authenticated
  using (person_id = (select privat.ich()) or (select privat.ist_leitung_und_technik()));

-- Antworten im Mailverlauf entfernen: wer sie eingetragen hat oder Technik
drop policy "Anfrage-Mails: eigene Antwort oder Leitung löscht" on public.anfrage_mails;
create policy "Anfrage-Mails: eigene Antwort entfernen (oder Technik)" on public.anfrage_mails
  for delete to authenticated
  using (art = 'antwort' and (person_id = (select privat.ich()) or (select privat.ist_technik())));

-- Foto-Speicher: Defekt-Fotos und Unterschriften löscht die Technik
do $do$
begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
             and policyname = 'Fotos: Defekt-Fotos löscht die Leitung') then
    execute 'drop policy "Fotos: Defekt-Fotos löscht die Leitung" on storage.objects';
    execute $q$create policy "Fotos: Technik löscht Defekt-Fotos" on storage.objects for delete to authenticated
      using (bucket_id = 'fotos' and split_part(name, '/', 1) = 'defekte' and privat.ist_technik())$q$;
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
             and policyname = 'Fotos: Unterschriften löscht die Leitung') then
    execute 'drop policy "Fotos: Unterschriften löscht die Leitung" on storage.objects';
    execute $q$create policy "Fotos: Technik löscht Unterschriften" on storage.objects for delete to authenticated
      using (bucket_id = 'fotos' and split_part(name, '/', 1) = 'protokolle' and privat.ist_technik())$q$;
  end if;
end $do$;

-- Technik-Rolle: vergeben oder wegnehmen nur, wer selbst Leitung + Technik ist ----------
-- (Server-Funktionen mit geheimem Schlüssel haben keine Anmeldung; sie prüfen selbst, z. B. „leute“.)
create function privat.technik_rolle_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and (tg_op = 'INSERT' and new.ist_technik or tg_op = 'UPDATE' and new.ist_technik is distinct from old.ist_technik)
     and not privat.ist_leitung_und_technik() then
    raise exception 'Die Technik-Rolle vergibt nur, wer Leitung und Technik ist.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger technik_rolle_pruefen
  before insert or update of ist_technik on public.personen
  for each row execute function privat.technik_rolle_pruefen();

-- Immer mindestens eine Person mit Leitung + Technik (sonst könnte niemand mehr Techniker ernennen).
-- Geprüft, wenn eine solche Person ihre Rolle verliert oder entfernt wird. Änderungen ohne Anmeldung
-- (Dashboard, Server, Testdaten) sind ausgenommen – damit lässt sich im Notfall alles reparieren.
create function privat.leitung_technik_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and old.ist_leitung and old.ist_technik and old.entfernt_am is null
     and not exists (select 1 from public.personen where ist_leitung and ist_technik and entfernt_am is null) then
    raise exception 'Es muss immer mindestens eine Person geben, die Leitung und Technik ist.' using errcode = 'P0001';
  end if;
  return null;
end $$;
create constraint trigger mindestens_eine_leitung_technik
  after update or delete on public.personen
  deferrable initially deferred
  for each row execute function privat.leitung_technik_pruefen();

-- Trigger-Funktionen sind keine Schnittstelle
revoke execute on function privat.technik_rolle_pruefen(), privat.leitung_technik_pruefen() from public, anon, authenticated;
