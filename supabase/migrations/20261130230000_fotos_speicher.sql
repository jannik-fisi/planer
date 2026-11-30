-- Etappe 5b-1: Speicher für Fotos (Defekte; später Unterschriften der Leih-Protokolle)
--
-- Ein privater Speicherbereich („Bucket“) namens „fotos“ in Supabase. Privat heißt: Ohne Anmeldung und
-- ohne passende Rolle kommt niemand an die Bilder, auch nicht mit dem Dateinamen. Die App holt sich zum
-- Anzeigen einen kurzlebigen Link. Fotos werden in der App vorher auf ca. 300 KB verkleinert.
--
-- Ordner:  defekte/…  → sehen und hochladen: Technik und Leitung; löschen: Leitung
--
-- Der Speicher-Teil steht in einer Prüfung („gibt es den Speicher?“), damit die Änderung auch in
-- Probe-Datenbanken ohne Speicher-Dienst durchläuft.

do $speicher$
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    raise notice 'Kein Speicher-Dienst in dieser Datenbank – Fotos werden übersprungen.';
    return;
  end if;

  insert into storage.buckets (id, name, public) values ('fotos', 'fotos', false)
  on conflict (id) do nothing;

  -- Größe und Dateiart zusätzlich auf dem Server begrenzen (falls diese Einstellungen vorhanden sind)
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets
               set file_size_limit = 2 * 1024 * 1024,
                   allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
               where id = 'fotos'$q$;
  end if;

  execute $q$create policy "Fotos: Defekt-Fotos sehen Technik und Leitung"
    on storage.objects for select to authenticated
    using (bucket_id = 'fotos' and split_part(name, '/', 1) = 'defekte' and privat.technik_oder_leitung())$q$;

  execute $q$create policy "Fotos: Defekt-Fotos laden Technik und Leitung hoch"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'fotos' and split_part(name, '/', 1) = 'defekte'
                and lower(name) ~ '\.(jpe?g|png|webp)$' and privat.technik_oder_leitung())$q$;

  execute $q$create policy "Fotos: Defekt-Fotos löscht die Leitung"
    on storage.objects for delete to authenticated
    using (bucket_id = 'fotos' and split_part(name, '/', 1) = 'defekte' and privat.ist_leitung())$q$;
end
$speicher$;

-- Ein Defekt-Foto muss im Ordner „defekte/“ liegen (kein Verweis auf fremde Dateien)
alter table public.defekte
  add constraint defekte_foto_ordner check (foto_pfad is null or foto_pfad ~ '^defekte/[A-Za-z0-9._-]+$');
