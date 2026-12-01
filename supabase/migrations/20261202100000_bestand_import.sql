-- Bestand-Import (Wunsch des Owners aus dem Test, 01.12.)
--
-- Der echte Technik-Bestand kommt aus einer Tabelle mit einer Inventarnummer pro Stück. In der App wird pro
-- Position geplant (z. B. „XLR 10m“, 30 Stück). Damit die Nummern nicht verloren gehen, bekommt jedes Teil
-- ein Feld für seine Inventarnummern (z. B. „63001–63030“) – durchsuchbar und änderbar.
-- Das Importieren selbst passiert in der App (nur Leitung, mit Vorschau); die Datei landet nirgends.

alter table public.teile
  add column inventarnummern text check (length(inventarnummern) <= 1000);
comment on column public.teile.inventarnummern is 'Inventarnummern der Stücke, z. B. „60001–60005“ (frei, nur zum Wiederfinden)';

-- Spaltenrechte ausdrücklich: Technik und Leitung dürfen das Feld wie die anderen Felder ändern
grant update (inventarnummern) on public.teile to authenticated;
grant select, insert, update, delete on public.teile to service_role;
