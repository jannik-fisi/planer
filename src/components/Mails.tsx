// Etappe 7b: Mailverlauf an einer Anfrage, Rückfrage per Mail und Antwort übernehmen
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { personName } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import { datumKurz, fehlerText, type Daten, type IchKurz, type Veranstaltung } from '../lib/daten'
import { MAIL_ART, mailSchicken, type AnfrageMail } from '../lib/mails'

export function MailVerlauf({ v, d, ich, meldung }: { v: Veranstaltung; d: Daten; ich: IchKurz; meldung: (text: string) => Promise<void> }) {
  const kontakt = d.ansprechpersonen.get(v.id)
  const [mails, setMails] = useState<AnfrageMail[] | null>(null)
  const [frage, setFrage] = useState('')
  const [antwort, setAntwort] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  const laden = useCallback(async () => {
    const { data } = await supabase
      .from('anfrage_mails')
      .select('id, art, text, person_id, erstellt_am')
      .eq('veranstaltung_id', v.id)
      .order('erstellt_am')
    setMails((data ?? []).map((m) => ({ id: m.id, art: m.art, text: m.text, personId: m.person_id, erstelltAm: m.erstellt_am })))
  }, [v.id])
  useEffect(() => {
    void laden()
  }, [laden, d])

  if (!kontakt) return null
  if (!kontakt.email)
    return (
      <p className="meta hinweis-text">
        Für die Ansprechperson ist keine E-Mail-Adresse eingetragen. Es gehen keine automatischen Mails raus, Rückfragen bitte per
        Telefon.
      </p>
    )

  const rueckfrage = async (e: FormEvent) => {
    e.preventDefault()
    if (!frage.trim()) return setFehler('Schreib zuerst deine Frage.')
    setLaeuft(true)
    setFehler('')
    const m = await mailSchicken({ aktion: 'rueckfrage', veranstaltung_id: v.id, text: frage.trim() })
    setLaeuft(false)
    if (!m.ok) return setFehler(m.fehler)
    setFrage('')
    await laden()
    await meldung(m.meldung)
  }
  const uebernehmen = async () => {
    if (!antwort.trim()) return setFehler('Füg zuerst die Antwort ein.')
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.from('anfrage_mails').insert({ veranstaltung_id: v.id, art: 'antwort', text: antwort.trim() })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    setAntwort('')
    await laden()
    await meldung('Antwort übernommen. Alle aus der Technik sehen sie jetzt hier.')
  }
  const loeschen = async (id: string) => {
    setLaeuft(true)
    const { error } = await supabase.from('anfrage_mails').delete().eq('id', id)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await laden()
  }

  return (
    <>
      <h3>Mails an {kontakt.name ?? kontakt.email}</h3>
      <div className="card">
        {(mails ?? []).map((m) => (
          <div className="cm" key={m.id}>
            <span className="ext" style={{ width: 38, height: 38 }} aria-hidden="true">
              {m.art === 'antwort' ? 'VON' : 'AN'}
            </span>
            <div className="grow">
              <b>{MAIL_ART[m.art]}</b>{' '}
              <span className="meta" style={{ display: 'inline' }}>
                {datumKurz(m.erstelltAm)}
                {m.personId ? ` · ${m.personId === ich.id ? 'du' : personName(d, m.personId)}` : ''}
              </span>
              <p>{m.text}</p>
              {m.art === 'antwort' && (m.personId === ich.id || ich.istTechnik) && (
                <button className="btn sm ghost" disabled={laeuft} onClick={() => void loeschen(m.id)}>
                  Entfernen
                </button>
              )}
            </div>
          </div>
        ))}
        {mails && !mails.length && <div className="empty">Noch keine Mails</div>}
        {!mails && <div className="empty">Wird geladen …</div>}
      </div>
      <p className="meta hinweis-text">
        Bei Angenommen, Geplant und Abgelehnt geht automatisch eine Mail an die Ansprechperson, ebenso das Leih-Protokoll.
      </p>
      {ich.istTechnik && (
        <form className="card form" style={{ marginTop: 10 }} onSubmit={rueckfrage}>
          <label>
            Rückfrage per Mail
            <textarea rows={3} value={frage} maxLength={3000} onChange={(e) => setFrage(e.target.value)} placeholder="z. B. Meint ihr mit Ton Mikros oder nur Boxen?" />
          </label>
          <button className="btn" disabled={laeuft}>
            {laeuft ? 'Wird verschickt …' : 'Rückfrage senden'}
          </button>
          <p className="meta" style={{ display: 'block', margin: '4px 0 0' }}>
            Antworten kommen in dein eigenes Postfach. Wichtiges kannst du hier festhalten:
          </p>
          <textarea rows={3} value={antwort} maxLength={5000} onChange={(e) => setAntwort(e.target.value)} placeholder="Antwort hier einfügen" aria-label="Antwort der Ansprechperson" />
          <button type="button" className="btn ghost" disabled={laeuft} onClick={() => void uebernehmen()}>
            Antwort übernehmen
          </button>
          {fehler && (
            <p className="fehler" role="alert">
              {fehler}
            </p>
          )}
        </form>
      )}
      {!ich.istTechnik && fehler && (
        <p className="fehler" role="alert">
          {fehler}
        </p>
      )}
    </>
  )
}
