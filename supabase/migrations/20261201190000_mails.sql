-- Etappe 7b: Mails an Ansprechpersonen von außen
--
-- Verschickt werden die Mails von der Server-Funktion „mails“ (über web.de, Port 465). Sie trägt jede
-- verschickte Mail in den Mailverlauf (anfrage_mails) ein. Aus der App selbst darf nur noch eine
-- „Antwort“ eingetragen werden (Antwort der Ansprechperson übernehmen) – Einträge wie „Zusage“ oder
-- „Rückfrage“ kommen nur vom Server, damit der Verlauf zeigt, was wirklich verschickt wurde.

drop policy "Anfrage-Mails: Technik und Leitung tragen ein" on public.anfrage_mails;
create policy "Anfrage-Mails: Technik und Leitung übernehmen Antworten"
  on public.anfrage_mails for insert to authenticated
  with check ((select privat.technik_oder_leitung()) and person_id = (select privat.ich()) and art = 'antwort');

-- Falsch übernommene Antworten wieder entfernen: wer sie eingetragen hat oder Leitung
create policy "Anfrage-Mails: eigene Antwort oder Leitung löscht"
  on public.anfrage_mails for delete to authenticated
  using (art = 'antwort' and (person_id = (select privat.ich()) or (select privat.ist_leitung())));
grant delete on public.anfrage_mails to authenticated;
