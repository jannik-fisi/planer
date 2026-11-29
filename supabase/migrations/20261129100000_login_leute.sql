-- Etappe 3a: Login & Leute
--
-- Eingeladen wird über die Server-Funktion „leute“ (supabase/functions/leute). Sie legt das
-- Anmelde-Konto sofort mit an, deshalb hat jede eingeladene Person ein Konto.
-- „Einladung offen“ heißt jetzt: Die Person hat sich noch nie angemeldet.

-- Hat sich diese Person schon einmal angemeldet?
create function privat.nie_angemeldet(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.personen pe
    join auth.users u on u.id = pe.auth_user_id
    where pe.id = p and u.last_sign_in_at is not null)
$$;
revoke all on function privat.nie_angemeldet(uuid) from public;
grant execute on function privat.nie_angemeldet(uuid) to authenticated;

-- Löschen (= Einladung zurückziehen) nur, solange sich die Person nie angemeldet hat.
-- Wer schon dabei war, wird „entfernt“ (Name bleibt an alten Kommentaren erhalten).
drop policy "Personen: nur offene Einladungen können zurückgezogen werden" on public.personen;
create policy "Personen: nur offene Einladungen können zurückgezogen werden"
  on public.personen for delete to authenticated
  using ((select privat.ist_leitung()) and privat.nie_angemeldet(id));

-- Für die Leute-Seite: Wann hat sich wer zum ersten/letzten Mal angemeldet?
-- Nur die Leitung bekommt Zeilen, alle anderen eine leere Liste.
create function public.einladungsstatus()
returns table (person_id uuid, zuletzt_angemeldet_am timestamptz)
language sql stable security definer set search_path = '' as $$
  select pe.id, u.last_sign_in_at
  from public.personen pe
  left join auth.users u on u.id = pe.auth_user_id
  where privat.ist_leitung() and pe.entfernt_am is null
$$;
comment on function public.einladungsstatus() is
  'Leute-Seite: leer = Einladung offen (noch nie angemeldet). Nur für die Leitung.';
revoke all on function public.einladungsstatus() from public, anon;
grant execute on function public.einladungsstatus() to authenticated;

-- Server-Funktionen (Rolle service_role) legen auch Einträge an. Dabei laufen die automatischen
-- Werte wie „erstellt_von = privat.ich()“ – die brauchen Zugriff auf die Prüf-Funktionen.
-- (Ohne Anmeldung liefern sie einfach „leer“.)
grant usage on schema privat to service_role;
grant execute on all functions in schema privat to service_role;
