-- Paket 3a: „Ich helfe mit“ bei Aufgaben (Owner, 03.12.2026)
-- Eine Aufgabe hat weiterhin genau eine verantwortliche Person (aufgaben.person_id) – nur sie bekommt
-- Erinnerungen. Zusätzlich können sich Mitglieder als Helfende eintragen; sie sehen die Aufgabe dann
-- unter „Meine Aufgaben“.

create table public.aufgabe_helfende (
  aufgabe_id     uuid not null references public.aufgaben (id) on delete cascade,
  person_id      uuid not null references public.personen (id) on delete cascade,
  eingetragen_am timestamptz not null default now(),
  primary key (aufgabe_id, person_id)
);
comment on table public.aufgabe_helfende is 'Wer bei einer Aufgabe mithilft (zusätzlich zur verantwortlichen Person).';
create index aufgabe_helfende_person on public.aufgabe_helfende (person_id);

alter table public.aufgabe_helfende enable row level security;
revoke all on public.aufgabe_helfende from anon, authenticated;
grant select, insert, delete on public.aufgabe_helfende to authenticated;
grant all on public.aufgabe_helfende to service_role;

-- Sehen: wer die Veranstaltung der Aufgabe sieht
create policy "Aufgabe-Helfende: sehen, wer die Veranstaltung sieht" on public.aufgabe_helfende
  for select to authenticated
  using (exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.darf_sehen(a.veranstaltung_id)));

-- Eintragen: nur sich selbst, bei offenen Aufgaben, die man sieht, und nicht als verantwortliche Person
create policy "Aufgabe-Helfende: sich selbst eintragen" on public.aufgabe_helfende
  for insert to authenticated
  with check (
    person_id = (select privat.ich())
    and exists (select 1 from public.aufgaben a
                where a.id = aufgabe_id and a.erledigt_am is null
                  and a.person_id is distinct from (select privat.ich())
                  and privat.darf_sehen(a.veranstaltung_id)));

-- Austragen: sich selbst, oder wer die Veranstaltung verwaltet
create policy "Aufgabe-Helfende: selbst austragen oder Verwaltende" on public.aufgabe_helfende
  for delete to authenticated
  using (person_id = (select privat.ich())
         or exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.darf_verwalten(a.veranstaltung_id)));

-- Wer vom Helfen zur verantwortlichen Person wird, steht nicht mehr doppelt drin
create function privat.aufgabe_helfende_aufraeumen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.aufgabe_helfende where aufgabe_id = new.id and person_id = new.person_id;
  return null;
end $$;
revoke execute on function privat.aufgabe_helfende_aufraeumen() from public, anon, authenticated;
create trigger aufgabe_helfende_aufraeumen
  after update of person_id on public.aufgaben
  for each row when (new.person_id is not null and new.person_id is distinct from old.person_id)
  execute function privat.aufgabe_helfende_aufraeumen();
