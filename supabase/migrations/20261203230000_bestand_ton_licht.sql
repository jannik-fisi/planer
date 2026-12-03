-- Echter Technik-Bestand der JuKi, Teil 2: Ton und Licht (Owner, 03.12.2026) – einmalig.
-- Wie bei den Kabeln (…_bestand_echt.sql): nur Name, Kategorie, Anzahl; in der Notiz steht die Art
-- des Geräts aus der Tabelle des Owners (damit die Suche „Mikro“ auch „Shure SM58“ findet).
-- Gibt es ein Teil mit gleichem Namen schon, wird es nicht doppelt angelegt.
insert into public.teile (name, kategorie, anzahl, notiz)
select t.name, t.kategorie, t.anzahl, t.notiz
from (values
  -- Ton
  ('Shure SM58', 'Ton', 4, 'Kabelmikrofon'),
  ('Shure SM57', 'Ton', 1, 'Kabelmikrofon'),
  ('Shure Beta 52A', 'Ton', 1, 'Kabelmikrofon'),
  ('Sennheiser e906', 'Ton', 2, 'Kabelmikrofon'),
  ('Rode NT5', 'Ton', 10, 'Kabelmikrofon'),
  ('Sennheiser XSW 1-825 Dual', 'Ton', 2, 'Funkmikrofon'),
  ('Sennheiser ew100 G4', 'Ton', 2, 'Funkmikrofon'),
  ('LD Systems Stringer 10A G3', 'Ton', 4, 'Lautsprecher'),
  ('Harmonic Design PL 16', 'Ton', 2, 'Lautsprecher'),
  ('Harmonic Design Sub 15', 'Ton', 2, 'Lautsprecher'),
  ('Powersoft Amp', 'Ton', 1, 'Lautsprecher'),
  ('Alto Live 16/04', 'Ton', 1, 'Mischpult'),
  ('Allen & Heath SQ6', 'Ton', 1, 'Mischpult'),
  ('Allen & Heath AR2412', 'Ton', 1, 'Stagebox/Multicore'),
  ('Allen & Heath AB16/08', 'Ton', 1, 'Stagebox/Multicore'),
  ('peo snake MTS 8/4 S', 'Ton', 1, 'Stagebox/Multicore'),
  ('Milenium MS 2014', 'Ton', 4, 'Stativ'),
  ('Milenium MS 2003', 'Ton', 11, 'Stativ'),
  ('Milenium BD 100', 'Ton', 1, 'Stativ'),
  ('K&M 210/9', 'Ton', 2, 'Stativ'),
  ('K&M 26085', 'Ton', 2, 'Stativ'),
  ('K&M 25960', 'Ton', 2, 'Stativ'),
  ('Palmer Pan 02 (Aktiv)', 'Ton', 3, 'DI-Box'),
  ('Milenium Pocket Di2', 'Ton', 2, 'DI-Box'),
  -- Licht
  ('Stairville DMX Master 3fx', 'Licht', 1, 'Lichtpult'),
  ('Millenium LST-310', 'Licht', 2, 'Stativ'),
  ('Dreibeinstative', 'Licht', 2, 'Stativ'),
  ('Showtec Followspot LED 120W', 'Licht', 1, 'Verfolger'),
  ('Stairville LED Bar 240/8 RGB DMX 30', 'Licht', 4, 'LED Bar/Par'),
  ('Outdoor Stage Par 12*4W Quad', 'Licht', 8, 'LED Bar/Par'),
  ('Eurolite LED-4C12', 'Licht', 8, 'LED Bar/Par'),
  ('2m Traverse', 'Licht', 3, 'Traverse'),
  ('Stairville AF-180 LED Fogger', 'Licht', 1, 'Nebelmaschine'),
  ('Stairville Hz-200', 'Licht', 1, 'Nebelmaschine'),
  ('Eurolite QuickDMX Wireless transmitter', 'Licht', 1, 'DMX-Technik'),
  ('Eurolite QuickDMX Wireless receiver', 'Licht', 5, 'DMX-Technik'),
  ('ADJ D--6 Branch', 'Licht', 1, 'DMX-Technik'),
  ('Briteq BT-Theater Spot 100EC MK2', 'Licht', 4, 'Stufenlinse')
) as t (name, kategorie, anzahl, notiz)
where not exists (select 1 from public.teile x where lower(x.name) = lower(t.name));
