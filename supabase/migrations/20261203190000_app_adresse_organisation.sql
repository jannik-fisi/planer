-- Umzug in die GitHub-Organisation juki-paulus (03.12.2026):
-- Die gespeicherte App-Adresse für Links in Mails („Das war ich nicht“) zeigte noch auf die alte Adresse.
-- Die Funktion „erinnerungen“ trägt sie zwar beim nächsten Aufruf aus der App neu ein,
-- aber so stimmt der Link sofort nach dem Einspielen.
update public.app_schluessel
   set wert = 'https://juki-paulus.github.io/planer/'
 where name = 'app_url'
   and wert like 'https://jannik-fisi.github.io/%';
