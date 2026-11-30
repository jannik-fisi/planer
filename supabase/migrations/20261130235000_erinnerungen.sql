-- Etappe 7a: Erinnerungen als Benachrichtigung aufs Handy (Web-Push, ohne Zusatz-App)
--
-- So funktioniert es:
--   • Wer in der App „Erinnerungen einschalten“ tippt, erlaubt Benachrichtigungen. Das Handy bekommt dabei
--     eine persönliche Zustell-Adresse (vom Hersteller: Google, Apple, Mozilla …). Die speichern wir hier.
--   • Die Server-Funktion „erinnerungen“ schickt darüber verschlüsselte Nachrichten. Der Schlüssel dafür
--     (VAPID) wird beim ersten Mal auf dem Server erzeugt und bleibt dort (Tabelle app_schluessel).
--   • Ein täglicher Ablauf (GitHub Actions) ruft die Funktion morgens auf: Erinnerung 3 Tage vorher und
--     am Fälligkeitstag, Hinweis an die Veranstaltungsleitung bei Überfälligkeit, Hinweis an die Technik,
--     wenn bald niemand vor Ort ist. Was schon verschickt wurde, steht in erinnerungen_gesendet.

-- Angemeldete Handys/Browser pro Person ---------------------------------------
create table public.push_abos (
  id             uuid primary key default gen_random_uuid(),
  person_id      uuid not null references public.personen (id) on delete cascade default privat.ich(),
  endpoint       text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh         text not null check (length(p256dh) between 20 and 200),
  auth           text not null check (length(auth) between 10 and 100),
  geraet         text check (length(geraet) <= 120),
  erstellt_am    timestamptz not null default now(),
  zuletzt_ok_am  timestamptz
);
create index on public.push_abos (person_id);
comment on table public.push_abos is 'Web-Push: Zustell-Adressen der Handys. Jede Person sieht nur die eigenen.';

alter table public.push_abos enable row level security;
grant select, delete on public.push_abos to authenticated;
create policy "Push: nur die eigenen Geräte sehen"
  on public.push_abos for select to authenticated using (person_id = (select privat.ich()));
create policy "Push: nur die eigenen Geräte abmelden"
  on public.push_abos for delete to authenticated using (person_id = (select privat.ich()));

-- Anmelden läuft über diese Funktion: Ein Handy gehört immer der Person, die zuletzt darauf
-- eingeschaltet hat (z. B. wenn ein Gerät weitergegeben wird).
create function public.push_abo_speichern(p_endpoint text, p_p256dh text, p_auth text, p_geraet text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare ich uuid := privat.ich();
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Erinnerungen einschalten.' using errcode = '42501';
  end if;
  delete from public.push_abos where endpoint = p_endpoint;
  insert into public.push_abos (person_id, endpoint, p256dh, auth, geraet)
  values (ich, p_endpoint, p_p256dh, p_auth, left(p_geraet, 120));
end $$;
revoke all on function public.push_abo_speichern(text, text, text, text) from public, anon;
grant execute on function public.push_abo_speichern(text, text, text, text) to authenticated;

-- Was wurde schon verschickt? (damit niemand dieselbe Erinnerung zweimal bekommt) ---------
create table public.erinnerungen_gesendet (
  art         text not null check (art in ('in3', 'heute', 'ueberfaellig', 'kein_techniker')),
  bezug       uuid not null, -- Aufgabe bzw. Veranstaltung
  person_id   uuid not null references public.personen (id) on delete cascade,
  gesendet_am timestamptz not null default now(),
  primary key (art, bezug, person_id)
);
comment on table public.erinnerungen_gesendet is 'Nur für die Server-Funktion „erinnerungen“ (keine Rechte für die App).';
alter table public.erinnerungen_gesendet enable row level security;

-- Schlüssel, die nur der Server kennt (z. B. VAPID für Web-Push) -------------------------
create table public.app_schluessel (
  name        text primary key,
  wert        text not null,
  erstellt_am timestamptz not null default now()
);
comment on table public.app_schluessel is 'Nur für Server-Funktionen. Keine Regeln = niemand aus der App kommt heran.';
alter table public.app_schluessel enable row level security;

-- Rechte für die Server-Seite ausdrücklich (unabhängig von den Projekt-Einstellungen)
grant select, insert, update, delete on public.push_abos, public.erinnerungen_gesendet, public.app_schluessel to service_role;
revoke all on public.erinnerungen_gesendet, public.app_schluessel from anon, authenticated;
revoke all on public.push_abos from anon;
