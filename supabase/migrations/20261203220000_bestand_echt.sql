-- Echter Technik-Bestand der JuKi (Owner, 03.12.2026) – einmalig.
-- Die Testdaten-Datei (seed.sql) wird nach einer Änderung nicht erneut ausgeführt, darum hier als
-- Datenbank-Änderung. Inhalt ist nicht geheim (nur Name, Kategorie, Anzahl; Owner einverstanden).
--
-- 1. Die erfundenen Test-Teile (Funkmikros, Beamer …) entfernen. Ihre Vormerkungen, Defekte und
--    Inventur-Einträge verschwinden mit (on delete cascade). Echte Teile sind davon nicht betroffen:
--    die Kennungen stammen nur aus den Testdaten.
delete from public.teile
where id in (select md5('juki-test/teil/i' || n)::uuid from generate_series(1, 12) as n);

-- 2. Echten Bestand anlegen. Gibt es ein Teil mit gleichem Namen schon (z. B. per Import in der App),
--    wird es nicht doppelt angelegt.
insert into public.teile (name, kategorie, anzahl)
select t.name, 'Kabel', t.anzahl
from (values
  ('XLR 1m', 5), ('XLR 2,5m', 10), ('XLR 6m', 15), ('XLR 10m', 30), ('XLR 20m', 8),
  ('Y Kabel Miniklinke Stereo', 1), ('Klinke Mono', 2),
  ('DMX 2m', 30), ('DMX 5m', 19), ('DMX 10m', 13), ('DMX 20m', 3),
  ('Schuko 1,5mm 3m', 5), ('Schuko 1,5mm 10m', 5),
  ('Schuko 1,5mm 3er Verteiler', 5), ('Schuko 1,5mm 5er Verteiler', 1),
  ('Schuko 2,5mm 1m', 5), ('Schuko 2,5mm 5m', 10), ('Schuko 2,5mm 10m', 5),
  ('Schuko 2,5mm 5m 3er Verteiler', 5), ('Schuko 2,5mm 3er Verteiler', 4),
  ('Schuko 2,5mm 5er Verteiler', 2),
  ('Starkstrom verteiler', 1), ('S-Link Trommel', 1), ('S-Link Kabel', 1)
) as t (name, anzahl)
where not exists (select 1 from public.teile x where lower(x.name) = lower(t.name));
