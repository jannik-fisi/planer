// Startet den täglichen Lauf der Server-Funktion „erinnerungen“ (Ablauf .github/workflows/erinnerungen.yml).
//
// Den geheimen Schlüssel des Projekts holt sich das Skript selbst über die Supabase-Verwaltung
// (mit SUPABASE_ACCESS_TOKEN, der schon als GitHub-Secret eingetragen ist). Er wird sofort im Protokoll
// unkenntlich gemacht und nirgends gespeichert.
//
// Nötig: SUPABASE_ACCESS_TOKEN, PROJEKT (Projekt-Kennung); optional DURCHGANG (morgens | nachmittags)

const { SUPABASE_ACCESS_TOKEN: token, PROJEKT: projekt } = process.env
const durchgang = process.env.DURCHGANG === 'nachmittags' ? 'nachmittags' : 'morgens'
if (!token || !projekt) {
  console.error('::error::SUPABASE_ACCESS_TOKEN oder PROJEKT fehlt.')
  process.exit(1)
}

const r = await fetch(`https://api.supabase.com/v1/projects/${projekt}/api-keys?reveal=true`, {
  headers: { Authorization: `Bearer ${token}` },
})
if (!r.ok) {
  console.error(`::error::Schlüssel konnten nicht gelesen werden (${r.status}). Hat der Zugangsschlüssel das Recht „API Key Secrets Read“?`)
  process.exit(1)
}
const alle = await r.json()
const geheim =
  alle.find((k) => k.type === 'secret' && k.name === 'default') ??
  alle.find((k) => k.type === 'secret') ??
  alle.find((k) => k.name === 'service_role')
if (!geheim?.api_key) {
  console.error('::error::Kein geheimer Schlüssel im Projekt gefunden.')
  process.exit(1)
}
console.log(`::add-mask::${geheim.api_key}`)

const antwort = await fetch(`https://${projekt}.supabase.co/functions/v1/erinnerungen`, {
  method: 'POST',
  headers: { apikey: geheim.api_key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ aktion: 'taeglich', durchgang }),
})
const ergebnis = await antwort.json().catch(() => ({}))
if (!antwort.ok) {
  console.error(`::error::Täglicher Lauf fehlgeschlagen (${antwort.status}): ${ergebnis.fehler ?? 'keine Antwort'}`)
  process.exit(1)
}
const z = ergebnis
console.log(`Erinnerungen am ${z.datum} (${z.durchgang}):`)
if (z.durchgang === 'nachmittags') console.log(`  nochmal heute fällig: ${z.nm_heute} · nochmal morgen fällig: ${z.nm_morgen}`)
else console.log(`  bald fällig: ${z.in3} · heute fällig: ${z.heute} · überfällig (an Leitung): ${z.ueberfaellig} · kein Techniker: ${z.kein_techniker}`)
console.log(`  zugestellt: ${z.gesendet} · nicht zustellbar: ${z.fehlgeschlagen} · Personen ohne eingeschaltetes Gerät: ${z.ohneGeraet}`)
if (z.durchgang !== 'nachmittags') console.log(`  aufgeräumte Fotos/Unterschriften: ${z.aufgeraeumt}`)
