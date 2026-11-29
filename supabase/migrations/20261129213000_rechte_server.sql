-- Rechte für die Server-Seite (service_role) ausdrücklich vergeben
--
-- Server-Funktionen (z. B. „leute“) arbeiten mit dem geheimen Schlüssel = Rolle service_role.
-- Bisher hing deren Zugriff an der Projekt-Einstellung „Automatically expose new tables“.
-- Ist sie aus, darf die Server-Seite keine Tabelle lesen („permission denied“).
-- Darum hier ausdrücklich – egal, wie die Einstellung im Projekt steht.
-- (service_role umgeht die Rechte-Regeln/RLS; der Schlüssel liegt nur bei Supabase, nie in der App.)

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Auch für alle Tabellen, die künftige Etappen anlegen
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
