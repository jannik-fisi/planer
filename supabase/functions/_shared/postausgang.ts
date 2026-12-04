// Mailversand für die Server-Funktionen („mails“ und „erinnerungen“) – ein gemeinsamer Baustein.
// Standard ist web.de (Port 465). Host/Port/Verschlüsselung nur für den Test-Postfach-Lauf änderbar.
// Zugangsdaten nur als Supabase-Secrets: SMTP_USER, SMTP_PASS (nie im Code).
import nodemailer from 'npm:nodemailer@6.9.16'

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

/** Fehler beim Versand mit einer Meldung, die man der Person zeigen kann */
export class MailFehler extends Error {
  constructor(public status: number, meldung: string) {
    super(meldung)
  }
}

/** Zeilenumbrüche und Steuerzeichen aus Betreffzeilen und Namen entfernen */
export const einzeilig = (s: string) => s.replace(/[\r\n\t\u0000-\u001f]+/g, ' ').trim()

/** Ist der Mailversand eingerichtet (Secrets eingetragen)? */
export const mailEingerichtet = () => !!SMTP.absender && !(SMTP.sicher && !SMTP.pass)

/** Adresse des Mailservers selbst nachschlagen: Die eingebaute Namensauflösung von nodemailer klappt in
 *  Supabase-Funktionen nicht zuverlässig. Die Verschlüsselung prüft trotzdem den echten Namen (servername). */
async function serverAdresse(host: string): Promise<string> {
  if (/^[\d.]+$/.test(host) || host.includes(':')) return host
  try {
    const ip = (await Deno.resolveDns(host, 'A'))[0]
    if (ip) return ip
  } catch (e) {
    console.warn('postausgang: Namensauflösung fehlgeschlagen, versuche es mit dem Namen', (e as Error).message)
  }
  return host
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null
async function postausgang() {
  if (!mailEingerichtet()) {
    throw new MailFehler(503, 'Der Mailversand ist noch nicht eingerichtet. Die Leitung muss die Zugangsdaten bei Supabase eintragen.')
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

export type Mail = {
  an: string
  betreff: string
  text: string
  antwortAn?: { name: string; email: string } | null
  anhang?: { name: string; inhalt: Uint8Array; typ: string } | null
}

export async function mailSenden(m: Mail) {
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
    if (e instanceof MailFehler) throw e
    const info = e as { code?: string; responseCode?: number; message?: string }
    console.error('postausgang: Versand fehlgeschlagen', info.code, info.responseCode, info.message)
    if (info.code === 'EAUTH' || info.responseCode === 535) {
      throw new MailFehler(502, 'Die Mail wurde nicht verschickt: web.de hat die Anmeldung abgelehnt. Bitte die Zugangsdaten bei Supabase prüfen.')
    }
    throw new MailFehler(502, 'Die Mail konnte gerade nicht verschickt werden. Bitte später nochmal versuchen.')
  }
}
