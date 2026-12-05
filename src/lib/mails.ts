// Etappe 7b: Mails an Ansprechpersonen von außen (verschickt die Server-Funktion „mails“)
import { supabase } from './supabase'
import { funktionsFehler } from './anmeldung'

export type MailErgebnis = { ok: true; gesendet: boolean; meldung: string } | { ok: false; fehler: string }

export async function mailSchicken(body: Record<string, unknown>): Promise<MailErgebnis> {
  const { data, error } = await supabase.functions.invoke('mails', { body })
  if (error) return { ok: false, fehler: await funktionsFehler(error) }
  const d = (data ?? {}) as { gesendet?: boolean; meldung?: string }
  return { ok: true, gesendet: d.gesendet === true, meldung: d.meldung ?? '' }
}

/** Hängt das Ergebnis einer automatischen Mail an eine Erfolgsmeldung an */
export const mitMail = (text: string, m: MailErgebnis | null) =>
  !m ? text : m.ok ? `${text}${m.meldung ? ` ${m.meldung}` : ''}` : `${text} Achtung: Die Mail an die Ansprechperson ging nicht raus. ${m.fehler}`

export type AnfrageMail = {
  id: string
  art: 'annahme' | 'zusage' | 'absage' | 'rueckfrage' | 'antwort' | 'protokoll'
  text: string
  personId: string | null
  gemeindeId: string | null
  erstelltAm: string
}

export const MAIL_ART: Record<AnfrageMail['art'], string> = {
  annahme: 'Annahme',
  zusage: 'Zusage',
  absage: 'Absage',
  rueckfrage: 'Rückfrage',
  antwort: 'Antwort',
  protokoll: 'Leih-Protokoll',
}
