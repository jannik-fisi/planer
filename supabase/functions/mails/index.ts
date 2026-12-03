// Server-Funktion „mails“ (Etappe 7b): Mails an die Ansprechperson einer Anfrage von außen.
//
//   status      automatische Mail, wenn die Technik eine Anfrage annimmt, plant oder ablehnt
//   rueckfrage  Rückfrage aus der App; Antworten gehen direkt ins Postfach des Technikers (Antwort-an)
//   protokoll   Leih-Protokoll (Ausgabe/Rückgabe) mit der Unterschrift als Bild
//   test        Probe-Mail an die eigene Adresse (nur Leitung), um den Mailversand zu prüfen
//
// Verschickt wird über das Postfach der JuKi bei web.de (Port 465, verschlüsselt). Die Zugangsdaten
// trägt der Owner selbst bei Supabase ein (Edge Functions → Secrets): SMTP_USER und SMTP_PASS.
// Sie stehen nie im Code. Jede verschickte Mail landet im Mailverlauf der Anfrage (anfrage_mails).
//
// Aufruf aus der App: supabase.functions.invoke('mails', { body: { aktion: 'status', veranstaltung_id } })

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

const URL = Deno.env.get('SUPABASE_URL')!

function schluessel(neu: string, alt: string): string {
  try {
    const alle = JSON.parse(Deno.env.get(neu) ?? '{}') as Record<string, string>
    const name = alle.default ? 'default' : Object.keys(alle)[0]
    if (name && alle[name]) return alle[name]
  } catch { /* kein gültiges JSON → alter Schlüssel */ }
  return Deno.env.get(alt) ?? ''
}
const GEHEIM = schluessel('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
const OEFFENTLICH = schluessel('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')

// Neue Schlüssel (sb_secret_…) dürfen nur im Header „apikey“ stehen
const nurApikey: typeof fetch = (eingabe, init = {}) => {
  const kopf = new Headers(init.headers)
  if (kopf.get('Authorization') === `Bearer ${GEHEIM}`) kopf.delete('Authorization')
  return fetch(eingabe, { ...init, headers: kopf })
}

// Mailversand: Standard ist web.de. Host/Port/Verschlüsselung nur für den Test-Postfach-Lauf änderbar.
const SMTP = {
  host: Deno.env.get('SMTP_HOST') || 'smtp.web.de',
  port: Number(Deno.env.get('SMTP_PORT') || 465),
  sicher: (Deno.env.get('SMTP_SICHER') || 'ja') !== 'nein',
  user: Deno.env.get('SMTP_USER') ?? '',
  pass: Deno.env.get('SMTP_PASS') ?? '',
  absender: Deno.env.get('SMTP_ABSENDER') || Deno.env.get('SMTP_USER') || '',
}
const ABSENDER_NAME = 'JuKi Planer'
const FUSS = '\n\n--\nDiese Mail kommt aus dem JuKi Planer der Jugendkirche JuKi Paulus.'

const ERLAUBT = [
  'https://juki-paulus.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

class Hinweis extends Error {
  constructor(public status: number, message: string) { super(message) }
}

function corsKopf(req: Request): Record<string, string> {
  const herkunft = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ERLAUBT.includes(herkunft) ? herkunft : ERLAUBT[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

const datumLang = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const uhrzeit = (iso: string) =>
  new Date(iso).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })

/** Namen aufzählen: „A“, „A und B“, „A, B und C“ */
const aufzaehlen = (namen: string[]) => (namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`)

/** Zeilenumbrüche und Steuerzeichen aus Betreffzeilen und Namen entfernen */
const einzeilig = (s: string) => s.replace(/[\r\n\t\u0000-\u001f]+/g, ' ').trim()

/** Adresse des Mailservers selbst nachschlagen: Die eingebaute Namensauflösung von nodemailer klappt in
 *  Supabase-Funktionen nicht zuverlässig. Die Verschlüsselung prüft trotzdem den echten Namen (servername). */
async function serverAdresse(host: string): Promise<string> {
  if (/^[\d.]+$/.test(host) || host.includes(':')) return host
  try {
    const ip = (await Deno.resolveDns(host, 'A'))[0]
    if (ip) return ip
  } catch (e) {
    console.warn('mails: Namensauflösung fehlgeschlagen, versuche es mit dem Namen', (e as Error).message)
  }
  return host
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null
async function postausgang() {
  if (!SMTP.absender || (SMTP.sicher && !SMTP.pass)) {
    throw new Hinweis(503, 'Der Mailversand ist noch nicht eingerichtet. Die Leitung muss die Zugangsdaten bei Supabase eintragen.')
  }
  transport ??= nodemailer.createTransport({
    host: await serverAdresse(SMTP.host),
    port: SMTP.port,
    secure: SMTP.sicher,
    tls: { servername: SMTP.host },
    auth: SMTP.user ? { user: SMTP.user, pass: SMTP.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  })
  return transport
}

type Mail = {
  an: string
  betreff: string
  text: string
  antwortAn?: { name: string; email: string } | null
  anhang?: { name: string; inhalt: Uint8Array; typ: string } | null
}

async function senden(m: Mail) {
  try {
    await (await postausgang()).sendMail({
      from: { name: ABSENDER_NAME, address: SMTP.absender },
      to: m.an,
      replyTo: m.antwortAn ? { name: einzeilig(m.antwortAn.name), address: m.antwortAn.email } : undefined,
      subject: einzeilig(m.betreff),
      text: m.text + FUSS,
      attachments: m.anhang ? [{ filename: m.anhang.name, content: m.anhang.inhalt, contentType: m.anhang.typ }] : undefined,
    })
  } catch (e) {
    if (e instanceof Hinweis) throw e
    const info = e as { code?: string; responseCode?: number; message?: string }
    console.error('mails: Versand fehlgeschlagen', info.code, info.responseCode, info.message)
    if (info.code === 'EAUTH' || info.responseCode === 535) {
      throw new Hinweis(502, 'Die Mail wurde nicht verschickt: web.de hat die Anmeldung abgelehnt. Bitte die Zugangsdaten bei Supabase prüfen.')
    }
    throw new Hinweis(502, 'Die Mail konnte gerade nicht verschickt werden. Bitte später nochmal versuchen.')
  }
}

type Kontext = {
  admin: SupabaseClient
  ich: { id: string; name: string; ist_leitung: boolean; ist_technik: boolean }
}

/** Alles, was für eine Mail zur Anfrage gebraucht wird. Prüft, dass es eine Ansprechperson mit Mail gibt. */
async function ladeAnfrage(admin: SupabaseClient, id: unknown) {
  if (typeof id !== 'string') throw new Hinweis(400, 'Veranstaltung fehlt.')
  const [v, k, t] = await Promise.all([
    admin.from('veranstaltungen').select('id, titel, datum').eq('id', id).maybeSingle(),
    admin.from('ansprechpersonen').select('name, email').eq('veranstaltung_id', id).maybeSingle(),
    admin.from('technik_anfragen').select('status, zustaendig_id, ablehnungsgrund').eq('veranstaltung_id', id).maybeSingle(),
  ])
  if (v.error || k.error || t.error) {
    console.error('mails: Anfrage nicht lesbar', v.error ?? k.error ?? t.error)
    throw new Hinweis(500, 'Die Anfrage konnte nicht geladen werden.')
  }
  if (!v.data) throw new Hinweis(404, 'Diese Veranstaltung gibt es nicht (mehr).')
  return { v: v.data as { id: string; titel: string; datum: string }, kontakt: k.data as { name: string | null; email: string | null } | null, technik: t.data }
}

const anrede = (name: string | null | undefined) => `Hallo${name ? ` ${einzeilig(name)}` : ''},\n\n`

async function vermerken(admin: SupabaseClient, veranstaltungId: string, art: string, text: string, personId: string) {
  const { error } = await admin.from('anfrage_mails').insert({ veranstaltung_id: veranstaltungId, art, text: text.slice(0, 5000), person_id: personId })
  if (error) console.error('mails: Mailverlauf nicht gespeichert', error)
}

async function personMitMail(admin: SupabaseClient, id: string) {
  const { data } = await admin.from('personen').select('name, personen_emails(email)').eq('id', id).maybeSingle()
  if (!data) return null
  const m = data.personen_emails as { email: string } | { email: string }[] | null
  const email = Array.isArray(m) ? m[0]?.email : m?.email
  return { name: data.name as string, email: email ?? null }
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

const STATUS_MAIL = { angenommen: 'annahme', geplant: 'zusage', abgelehnt: 'absage' } as const

async function status({ admin, ich }: Kontext, b: Record<string, unknown>) {
  const { v, kontakt, technik } = await ladeAnfrage(admin, b.veranstaltung_id)
  if (!technik) throw new Hinweis(404, 'Zu dieser Veranstaltung gibt es keine Technik-Anfrage.')
  const art = STATUS_MAIL[technik.status as keyof typeof STATUS_MAIL]
  if (!art) return { gesendet: false, meldung: '' }
  if (!kontakt?.email) return { gesendet: false, meldung: '' }

  const wann = `„${v.titel}“ am ${datumLang(v.datum)}`
  let betreff = ''
  let kurz = ''
  if (art === 'annahme') {
    const wer = technik.zustaendig_id ? (await personMitMail(admin, technik.zustaendig_id))?.name : null
    betreff = `Technik-Anfrage angenommen: ${v.titel}`
    kurz = `wir haben eure Technik-Anfrage für ${wann} angenommen. ${wer ? `${wer} von der JuKi-Technik kümmert sich darum` : 'Die JuKi-Technik kümmert sich darum'} und meldet sich, falls noch etwas zu klären ist.`
  } else if (art === 'zusage') {
    const { data: vorOrt } = await admin.from('technik_vor_ort').select('personen(name)').eq('veranstaltung_id', v.id)
    const namen = (vorOrt ?? []).map((x) => (x.personen as unknown as { name: string } | null)?.name).filter((n): n is string => !!n)
    betreff = `Technik geplant: ${v.titel}`
    kurz = `die Technik für ${wann} ist geplant.${namen.length ? ` Vor Ort von der JuKi: ${aufzaehlen(namen)}.` : ''}`
  } else {
    betreff = `Technik-Anfrage: leider abgesagt – ${v.titel}`
    kurz = `leider können wir eure Technik-Anfrage für ${wann} nicht übernehmen.${technik.ablehnungsgrund ? `\n\nBegründung: ${technik.ablehnungsgrund}` : ''}`
  }

  // Nicht doppelt: Ist die letzte automatische Mail genau diese, wird sie nicht nochmal verschickt
  // (z. B. „geplant“ → „doch noch nicht“ → „geplant“ ohne Änderung)
  const { data: letzte } = await admin
    .from('anfrage_mails')
    .select('art, text')
    .eq('veranstaltung_id', v.id)
    .in('art', ['annahme', 'zusage', 'absage'])
    .order('erstellt_am', { ascending: false })
    .limit(1)
  if (letzte?.[0]?.art === art && letzte[0].text === kurz) return { gesendet: false, meldung: '' }

  await senden({ an: kontakt.email, betreff, text: `${anrede(kontakt.name)}${kurz}\n\nViele Grüße\nJuKi-Technik` })
  await vermerken(admin, v.id, art, kurz, ich.id)
  return { gesendet: true, meldung: `${kontakt.name ?? kontakt.email} bekommt eine Mail.` }
}

async function rueckfrage({ admin, ich }: Kontext, b: Record<string, unknown>) {
  const frage = typeof b.text === 'string' ? b.text.trim() : ''
  if (!frage) throw new Hinweis(400, 'Schreib zuerst deine Frage.')
  if (frage.length > 3000) throw new Hinweis(400, 'Die Frage ist zu lang (höchstens 3000 Zeichen).')
  const { v, kontakt } = await ladeAnfrage(admin, b.veranstaltung_id)
  if (!kontakt?.email) throw new Hinweis(409, 'Für die Ansprechperson ist keine E-Mail-Adresse eingetragen.')
  const ichMail = await personMitMail(admin, ich.id)
  if (!ichMail?.email) throw new Hinweis(409, 'Für dich ist keine E-Mail-Adresse eingetragen, an die Antworten gehen könnten.')

  await senden({
    an: kontakt.email,
    betreff: `Rückfrage zu eurer Technik-Anfrage: ${v.titel} (${datumLang(v.datum)})`,
    text: `${anrede(kontakt.name)}${frage}\n\nAntwortet einfach auf diese Mail, die Antwort geht direkt an mich.\n\nViele Grüße\n${ichMail.name}, JuKi-Technik`,
    antwortAn: { name: ichMail.name, email: ichMail.email },
  })
  await vermerken(admin, v.id, 'rueckfrage', frage, ich.id)
  return { gesendet: true, meldung: 'Rückfrage verschickt. Die Antwort kommt in dein Postfach.' }
}

async function protokoll({ admin, ich }: Kontext, b: Record<string, unknown>) {
  if (typeof b.protokoll_id !== 'string') throw new Hinweis(400, 'Protokoll fehlt.')
  const { data: p, error } = await admin
    .from('leih_protokolle')
    .select('id, veranstaltung_id, art, name, unterschrift_pfad, teile_text, erstellt_am, kopie_an')
    .eq('id', b.protokoll_id)
    .maybeSingle()
  if (error) throw new Hinweis(500, 'Das Protokoll konnte nicht geladen werden.')
  if (!p) throw new Hinweis(404, 'Dieses Protokoll gibt es nicht (mehr).')
  const { v, kontakt } = await ladeAnfrage(admin, p.veranstaltung_id)
  // Empfänger: Ansprechperson und (falls eingetragen) die unterschreibende Person – jede bekommt eine eigene Mail
  const empfaenger: { email: string; name: string | null }[] = []
  if (kontakt?.email) empfaenger.push({ email: kontakt.email, name: kontakt.name })
  if (p.kopie_an && p.kopie_an.toLowerCase() !== kontakt?.email?.toLowerCase()) empfaenger.push({ email: p.kopie_an, name: p.name })
  if (!empfaenger.length) return { gesendet: false, meldung: '' }

  const { count } = await admin
    .from('anfrage_mails')
    .select('id', { count: 'exact', head: true })
    .eq('veranstaltung_id', v.id)
    .eq('art', 'protokoll')
    .like('text', `${p.art === 'ausgabe' ? 'Ausgabe' : 'Rückgabe'}:%`)
  if (count) return { gesendet: false, meldung: '' }

  const bild = await admin.storage.from('fotos').download(p.unterschrift_pfad)
  const anhang = bild.data ? { name: 'unterschrift.png', inhalt: new Uint8Array(await bild.data.arrayBuffer()), typ: 'image/png' } : null
  if (!anhang) console.error('mails: Unterschrift nicht gefunden', bild.error)

  const was = p.art === 'ausgabe' ? 'Ausgabe' : 'Rückgabe'
  const kurz = `${was}: ${p.teile_text}`

  // Liste der Teile mit Zustand – damit die Ansprechperson einen Nachweis hat, was zurückgegeben wurde
  const { data: res, error: resFehler } = await admin
    .from('reservierungen')
    .select('anzahl, raus, zurueck, beschaedigt, teile(name)')
    .eq('veranstaltung_id', v.id)
  if (resFehler) console.error('mails: Teile-Liste nicht lesbar', resFehler.message)
  const posten = (res ?? []).map((r) => {
    const t = (Array.isArray(r.teile) ? r.teile[0] : r.teile) as { name: string } | null
    return { anzahl: r.anzahl as number, name: t?.name ?? 'Teil', zurueck: !!r.zurueck, beschaedigt: !!r.beschaedigt }
  }).sort((a, b) => a.name.localeCompare(b.name, 'de'))
  // Ohne Liste (z. B. Planung inzwischen geändert) zählt, was beim Unterschreiben im Protokoll stand
  const beschaedigt = posten.length ? posten.filter((x) => x.beschaedigt) : p.teile_text.match(/beschädigt/g) ?? []
  const liste = posten.length
    ? posten
        .map((x) =>
          `• ${x.anzahl}× ${einzeilig(x.name)}` +
          (p.art === 'rueckgabe' ? (x.beschaedigt ? ' – zurück, 1× beschädigt' : ' – vollständig zurück') : ''),
        )
        .join('\n')
    : `Teile: ${p.teile_text}`
  const ergebnis =
    p.art === 'ausgabe'
      ? 'hat unterschrieben, dass die Teile vollständig übernommen wurden.'
      : beschaedigt.length
        ? `hat unterschrieben, dass alle Teile zurückgegeben wurden. ${beschaedigt.length === 1 ? 'Ein Teil kam' : `${beschaedigt.length} Teile kamen`} beschädigt zurück (siehe Liste). Die JuKi-Technik meldet sich dazu bei euch.`
        : 'hat unterschrieben, dass alle Teile vollständig und unbeschädigt zurückgegeben wurden. Damit ist die Leihe abgeschlossen. Danke!'
  for (const e of empfaenger) {
    await senden({
      an: e.email,
      betreff: p.art === 'ausgabe' ? `Leih-Protokoll (Ausgabe): ${v.titel}` : `Rückgabe bestätigt: ${v.titel}`,
      text:
        `${anrede(e.name)}hier das Leih-Protokoll zur ${was} der Technik für „${v.titel}“ am ${datumLang(v.datum)}.\n\n` +
        `${liste}\n\n` +
        `${einzeilig(p.name)} ${ergebnis} Unterschrieben am ${uhrzeit(p.erstellt_am)} Uhr.` +
        `${anhang ? ' Die Unterschrift hängt als Bild an.' : ''}\n\nBitte diese Mail als Nachweis aufbewahren.\n\nViele Grüße\nJuKi-Technik`,
      anhang,
    })
  }
  const an = empfaenger.map((e) => e.name ?? e.email)
  await vermerken(admin, v.id, 'protokoll', `${kurz}${empfaenger.length > 1 || !kontakt?.email ? ` (an ${an.join(' und ')})` : ''}`, ich.id)
  return { gesendet: true, meldung: `Das Protokoll geht per Mail an ${an.join(' und ')}.` }
}

async function test({ admin, ich }: Kontext) {
  if (!ich.ist_leitung) throw new Hinweis(403, 'Das darf nur die Leitung.')
  const p = await personMitMail(admin, ich.id)
  if (!p?.email) throw new Hinweis(409, 'Für dich ist keine E-Mail-Adresse eingetragen.')
  await senden({
    an: p.email,
    betreff: 'Probe-Mail aus dem JuKi Planer',
    text: `${anrede(p.name)}der Mailversand funktioniert. So sehen Mails an Ansprechpersonen von außen aus.\n\nViele Grüße\nJuKi Planer`,
  })
  return { gesendet: true, meldung: `Probe-Mail an ${p.email} ist raus. Schau auch im Spam-Ordner nach.` }
}

const aktionen: Record<string, (k: Kontext, b: Record<string, unknown>) => Promise<Record<string, unknown>>> = {
  status,
  rueckfrage,
  protokoll,
  test,
}

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  const cors = corsKopf(req)
  const antwort = (code: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status: code, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return antwort(405, { fehler: 'Nur POST.' })

  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt) throw new Hinweis(401, 'Bitte melde dich an.')

    const admin = createClient(URL, GEHEIM, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: nurApikey },
    })
    const { data: wer, error: werFehler } = await admin.auth.getUser(jwt)
    if (werFehler || !wer.user) throw new Hinweis(401, 'Bitte melde dich neu an.')

    // Rolle über die eigene Anmeldung lesen (Rechte-Regeln greifen)
    const nutzer = createClient(URL, OEFFENTLICH, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: ich, error: ichFehler } = await nutzer
      .from('personen')
      .select('id, name, ist_leitung, ist_technik, entfernt_am')
      .eq('auth_user_id', wer.user.id)
      .maybeSingle()
    if (ichFehler) {
      console.error('mails: eigene Person nicht lesbar', ichFehler)
      throw new Hinweis(500, 'Deine Rolle konnte nicht geprüft werden. Bitte später nochmal versuchen.')
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const aktion = aktionen[String(body.aktion)]
    if (!aktion) throw new Hinweis(400, 'Unbekannte Aktion.')
    // Mails an Ansprechpersonen: nur Technik (seit 04.12.2026). Probe-Mail: Leitung (prüft „test“ selbst).
    const darf = body.aktion === 'test' ? ich?.ist_leitung : ich?.ist_technik
    if (!ich || ich.entfernt_am || !darf) throw new Hinweis(403, body.aktion === 'test' ? 'Das darf nur die Leitung.' : 'Das darf nur die Technik.')

    return antwort(200, { ok: true, ...(await aktion({ admin, ich }, body)) })
  } catch (e) {
    if (e instanceof Hinweis) return antwort(e.status, { fehler: e.message })
    console.error(e)
    return antwort(500, { fehler: 'Da ist etwas schiefgelaufen. Bitte später nochmal versuchen.' })
  }
})
