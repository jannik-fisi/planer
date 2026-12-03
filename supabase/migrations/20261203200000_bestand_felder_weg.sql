-- Bestand abgespeckt (Owner, 03.12.2026): Lagerort, Case/Inhalt und Inventarnummern werden nicht genutzt.
-- Es bleiben Name, Kategorie, Anzahl, Notiz, Prüfdatum (Inventur) und Defekte.
-- Die Spalten-Rechte für die App verschwinden mit den Spalten.
alter table public.teile
  drop column lagerort,
  drop column ist_case,
  drop column inhalt,
  drop column inventarnummern;
