-- Gast-Zugang für Gemeinden: fester Zugangscode pro Gemeinde
--
-- Die Gemeinde meldet sich in der App mit ihrem Code an (Server-Funktion „gaeste“). Dahinter steht ein
-- eigenes Anmelde-Konto pro Gemeinde (gemeinden.auth_user_id, gibt es seit Etappe 2b). Was ein Gast sehen
-- und tun darf, regeln die vorhandenen Rechte-Regeln über privat.meine_gemeinde() (gesperrt = sieht nichts).
--
-- Die Codes liegen in einer eigenen Tabelle, an die nur der Server kommt. Die Leitung liest sie über
-- public.gemeinde_zugaenge(), damit sie den Code weitergeben kann.

create table public.gemeinde_codes (
  gemeinde_id uuid primary key references public.gemeinden (id) on delete cascade,
  code        text not null unique check (code ~ '^[A-Z2-9]{12}$'), -- ohne „JUKI-“ und Striche
  erstellt_am timestamptz not null default now()
);
alter table public.gemeinde_codes enable row level security;
revoke all on public.gemeinde_codes from anon, authenticated;
grant select, insert, update, delete on public.gemeinde_codes to service_role;

-- Codes für die Leitung, so wie man sie weitergibt: JUKI-XXXX-XXXX-XXXX
create function public.gemeinde_zugaenge()
returns table (gemeinde_id uuid, code text, erstellt_am timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.gemeinde_id,
         'JUKI-' || substr(c.code, 1, 4) || '-' || substr(c.code, 5, 4) || '-' || substr(c.code, 9, 4),
         c.erstellt_am
  from public.gemeinde_codes c
  where privat.ist_leitung()
$$;
revoke all on function public.gemeinde_zugaenge() from public, anon;
grant execute on function public.gemeinde_zugaenge() to authenticated, service_role;
