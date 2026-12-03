-- Anfrage von außen: Gemeinde aus der Liste wählbar (Owner, 03.12.2026)
-- Ist eine Gemeinde gewählt, steht sie als „angefragt von“ an der Technik-Anfrage und wird zur
-- Veranstaltung eingeladen. So sieht sie im Gast-Zugang den Stand ihrer Anfrage.
-- Der freie Text „Von wem?“ bleibt (z. B. „Gemeinde Ost, per WhatsApp an Lena“).

drop function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text);

create function public.anfrage_eintragen(
  p_titel         text,
  p_von           text,
  p_datum         date,
  p_ort           text,
  p_was           text,
  p_technik       boolean,
  p_helfende      int,
  p_kontakt_name  text default null,
  p_kontakt_handy text default null,
  p_kontakt_email text default null,
  p_gemeinde      uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ich uuid := privat.ich();
  neu uuid;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Anfragen eintragen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_von, ''))) = 0 or p_datum is null or length(btrim(coalesce(p_was, ''))) = 0 then
    raise exception 'Bitte ausfüllen: von wem, wann und was gebraucht wird.' using errcode = 'P0001';
  end if;
  if not coalesce(p_technik, false) and p_helfende is null then
    raise exception 'Wähle Technik, Helfende oder beides.' using errcode = 'P0001';
  end if;
  if p_helfende is not null and (p_helfende < 1 or p_helfende > 100) then
    raise exception 'Bitte zwischen 1 und 100 Helfende angeben.' using errcode = 'P0001';
  end if;
  if nullif(btrim(p_kontakt_email), '') is not null and btrim(p_kontakt_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Die E-Mail-Adresse der Ansprechperson sieht nicht richtig aus.' using errcode = 'P0001';
  end if;
  if p_gemeinde is not null and not exists (select 1 from public.gemeinden g where g.id = p_gemeinde and not g.gesperrt) then
    raise exception 'Diese Gemeinde gibt es nicht (mehr) oder sie ist gesperrt.' using errcode = 'P0001';
  end if;

  insert into public.veranstaltungen
    (titel, datum, art, ort, sichtbarkeit, leitung_id, erstellt_von, anfrage_von, anfrage_notiz, helfende_gesucht)
  values (
    coalesce(nullif(btrim(p_titel), ''), 'Anfrage: ' || left(btrim(p_von), 100)),
    p_datum, 'anfrage',
    coalesce(nullif(btrim(p_ort), ''), 'Ort noch offen'),
    case when p_helfende is not null then 'alle' else 'technik' end,
    ich, ich, btrim(p_von), btrim(p_was), p_helfende)
  returning id into neu;

  if coalesce(p_technik, false) then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person, angefragt_von_gemeinde)
    values (neu, btrim(p_was), 'angefragt', case when p_gemeinde is null then ich end, p_gemeinde);
  end if;

  if p_gemeinde is not null then
    insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values (neu, p_gemeinde);
  end if;

  if coalesce(nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), ''), nullif(btrim(p_kontakt_email), '')) is not null then
    insert into public.ansprechpersonen (veranstaltung_id, name, handy, email)
    values (neu, nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), ''), nullif(btrim(p_kontakt_email), ''));
  end if;

  return neu;
end $$;

comment on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid) is
  'Anfrage von außen eintragen: Veranstaltung + Technik-Anfrage und/oder Helfende + Ansprechperson in einem Schritt; optional Gemeinde (wird eingeladen).';

revoke all on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid) from public, anon;
grant execute on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid) to authenticated;
