-- Einladungs-Mail an Gemeinden (Owner, 05.12.2026)
-- Kommt eine Gemeinde zu einer Veranstaltung dazu (egal ob über „+ Gast einladen“, „+ Anfrage“ oder
-- „Nochmal aufführen“), stößt die Datenbank die Funktion „erinnerungen“ an (wie bei Kommentaren).
-- Die Funktion schickt – wenn eine Mail-Adresse hinterlegt ist – eine kurze Einladung, oder die
-- Willkommens-Mail, falls die Gemeinde noch keine bekommen hat. Dazu eine Push-Nachricht an den Gast-Zugang.

alter table public.gemeinde_kontakte add column willkommen_am timestamptz;
comment on column public.gemeinde_kontakte.willkommen_am is 'Wann die Willkommens-Mail rausging (automatisch nur einmal; setzt nur der Server).';
-- Die App darf weiter nur die Adresse pflegen
revoke insert, update on public.gemeinde_kontakte from authenticated;
grant insert (gemeinde_id, email, geaendert_am), update (gemeinde_id, email, geaendert_am) on public.gemeinde_kontakte to authenticated;

create function privat.gemeinde_eingeladen_melden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ziel  text := (select wert from public.app_schluessel where name = 'funktion_url');
  token text := (select wert from public.app_schluessel where name = 'job_token');
begin
  begin
    if ziel is not null and token is not null then
      perform net.http_post(
        url := ziel,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-juki-job', token),
        body := jsonb_build_object('aktion', 'gemeinde_eingeladen', 'gemeinde', new.gemeinde_id, 'veranstaltung', new.veranstaltung_id),
        timeout_milliseconds := 30000
      );
    end if;
  exception when others then
    raise warning 'Einladungs-Mail nicht angestoßen (%).', sqlerrm;
  end;
  return null;
end $$;
revoke all on function privat.gemeinde_eingeladen_melden() from public, anon, authenticated;
create trigger gemeinde_eingeladen_melden
  after insert on public.veranstaltung_gemeinden
  for each row execute function privat.gemeinde_eingeladen_melden();

-- Für den Hinweis in der App („keine Mail-Adresse hinterlegt“): verrät nur ja/nein, nie die Adresse
create function public.gemeinde_hat_mail(p_gemeinde uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select privat.ist_person() and exists (select 1 from public.gemeinde_kontakte k where k.gemeinde_id = p_gemeinde)
$$;
revoke all on function public.gemeinde_hat_mail(uuid) from public, anon;
grant execute on function public.gemeinde_hat_mail(uuid) to authenticated;
