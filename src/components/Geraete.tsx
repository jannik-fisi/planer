// Etappe 5b-2: Geräte für eine Veranstaltung planen, Packliste, Leihgaben (Raus / Zurück / Schaden)
// und Leih-Protokoll mit Unterschrift auf dem Handy
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Sheet } from './Bausteine'
import { Icon } from './Icon'
import { Foto } from './Bestand'
import { personName } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import { mailSchicken, mitMail } from '../lib/mails'
import {
  KATEGORIEN,
  datumKurz,
  fehlerText,
  freiAmTag,
  offeneDefekte,
  tageBis,
  useBestand,
  type Bestand,
  type Daten,
  type IchKurz,
  type Reservierung,
  type Teil,
  type Veranstaltung,
} from '../lib/daten'

type Protokoll = {
  id: string
  art: 'ausgabe' | 'rueckgabe'
  name: string
  unterschriftPfad: string
  teileText: string
  erstelltAm: string
  erstelltVon: string | null
}

type DbFehler = { code?: string; message?: string } | null

export function GeraeteTeil({
  v,
  d,
  ich,
  geaendert,
}: {
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  geaendert: (text: string) => Promise<void>
}) {
  const { bestand, laden } = useBestand(true)
  const [planen, setPlanen] = useState(false)
  const [protokolle, setProtokolle] = useState<Protokoll[]>([])
  const [unterschreiben, setUnterschreiben] = useState<'ausgabe' | 'rueckgabe' | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const t = d.technik.get(v.id)
  const vorbei = tageBis(v.datum) < 0
  const geplant = t?.status === 'geplant'
  const vorgemerkt = t?.status === 'angefragt'
  const leihgabe = v.art === 'anfrage' && geplant

  const ladeProtokolle = useCallback(async () => {
    const { data } = await supabase
      .from('leih_protokolle')
      .select('id, art, name, unterschrift_pfad, teile_text, erstellt_am, erstellt_von')
      .eq('veranstaltung_id', v.id)
      .order('erstellt_am')
    setProtokolle(
      (data ?? []).map((x) => ({
        id: x.id,
        art: x.art,
        name: x.name,
        unterschriftPfad: x.unterschrift_pfad,
        teileText: x.teile_text,
        erstelltAm: x.erstellt_am,
        erstelltVon: x.erstellt_von,
      })),
    )
  }, [v.id])
  useEffect(() => {
    if (v.art === 'anfrage') void ladeProtokolle()
  }, [ladeProtokolle, v.art])

  if (!bestand) return <div className="card empty">Geräte werden geladen …</div>

  const meine = bestand.reservierungen
    .filter((r) => r.veranstaltungId === v.id)
    .map((r) => ({ r, teil: bestand.teile.find((x) => x.id === r.teilId)! }))
    .filter((x) => x.teil)
    .sort((a, b) => KATEGORIEN.indexOf(a.teil.kategorie) - KATEGORIEN.indexOf(b.teil.kategorie) || a.teil.name.localeCompare(b.teil.name))
  const stueck = meine.reduce((n, x) => n + x.r.anzahl, 0)
  // Bei der Rückgabe steht dabei, was beschädigt zurückkam – das Protokoll ist der Nachweis für beide Seiten
  const teileText = meine
    .map((x) => `${x.r.anzahl}× ${x.teil.name}${unterschreiben === 'rueckgabe' && x.r.beschaedigt ? ' (1× beschädigt zurück)' : ''}`)
    .join(', ')
  const beschaedigt = meine.filter((x) => x.r.beschaedigt).length

  const nachher = async (error: DbFehler, ok: string) => {
    await laden()
    await geaendert(error ? fehlerText(error) : ok)
  }
  const reservierung = (teilId: string, werte: Partial<Record<'gepackt' | 'raus' | 'zurueck' | 'beschaedigt', boolean>>) =>
    supabase.from('reservierungen').update(werte).eq('veranstaltung_id', v.id).eq('teil_id', teilId)

  const umschalten = async (x: { r: Reservierung; teil: Teil }, was: 'gepackt' | 'raus' | 'zurueck' | 'beschaedigt') => {
    setLaeuft(true)
    const { r, teil } = x
    let error: DbFehler = null
    let ok = ''
    if (was === 'gepackt') ({ error } = await reservierung(teil.id, { gepackt: !r.gepackt }))
    if (was === 'raus')
      ({ error } = await reservierung(teil.id, r.raus ? { raus: false, zurueck: false, beschaedigt: false } : { raus: true }))
    if (was === 'zurueck') ({ error } = await reservierung(teil.id, r.zurueck ? { zurueck: false, beschaedigt: false } : { zurueck: true }))
    if (was === 'beschaedigt') {
      if (!r.beschaedigt) {
        // Schaden: 1 Stück im Bestand als defekt melden
        ;({ error } = await supabase
          .from('defekte')
          .insert({ teil_id: teil.id, veranstaltung_id: v.id, beschreibung: `Beschädigt zurück von „${v.titel}“.` }))
        if (!error) ({ error } = await reservierung(teil.id, { beschaedigt: true }))
        ok = `1× ${teil.name} ist im Bestand jetzt als defekt gemeldet.`
      } else {
        ;({ error } = await reservierung(teil.id, { beschaedigt: false }))
        if (!error)
          ({ error } = await supabase
            .from('defekte')
            .update({ repariert_am: new Date().toISOString(), repariert_von: ich.id })
            .eq('teil_id', teil.id)
            .eq('veranstaltung_id', v.id)
            .is('repariert_am', null))
        ok = `${teil.name} doch nicht beschädigt – wieder einsatzbereit.`
      }
    }
    // Schadens-Meldung beim Zurücknehmen von „Raus“/„Zurück“ ebenfalls aufheben
    if (!error && r.beschaedigt && (was === 'raus' || was === 'zurueck'))
      ({ error } = await supabase
        .from('defekte')
        .update({ repariert_am: new Date().toISOString(), repariert_von: ich.id })
        .eq('teil_id', teil.id)
        .eq('veranstaltung_id', v.id)
        .is('repariert_am', null))
    setLaeuft(false)
    await nachher(error, ok)
  }

  const zusammenfassung = leihgabe
    ? `Übergabe: ${meine.filter((x) => x.r.raus).length} von ${meine.length} raus · ${meine.filter((x) => x.r.zurueck).length} zurück`
    : geplant
      ? `${stueck} Teile · ${meine.filter((x) => x.r.gepackt).length} von ${meine.length} gepackt`
      : vorgemerkt
        ? `${stueck} Teile vorgemerkt`
        : `${stueck} Teile geplant`

  const hat = (art: Protokoll['art']) => protokolle.some((p) => p.art === art)
  const naechstes: Protokoll['art'] | null = !hat('ausgabe') ? 'ausgabe' : !hat('rueckgabe') ? 'rueckgabe' : null
  const bereit =
    naechstes === 'ausgabe' ? meine.length > 0 && meine.every((x) => x.r.raus) : meine.length > 0 && meine.every((x) => x.r.zurueck)

  return (
    <>
      <div className="tbar" style={{ margin: '14px 4px 8px' }}>
        <span>{meine.length ? zusammenfassung : vorgemerkt ? 'Noch keine Geräte vorgemerkt' : 'Noch keine Geräte geplant'}</span>
        {!vorbei && (
          <button className="btn sm" onClick={() => setPlanen(true)}>
            {vorgemerkt ? 'Geräte vormerken' : 'Technik planen'}
          </button>
        )}
      </div>
      {meine.length > 0 && (
        <div className="card">
          {meine.map((x) => {
            const name = (
              <div className="grow">
                <span className="t">
                  {x.r.anzahl}× {x.teil.name}
                </span>
                {(x.r.beschaedigt || x.teil.fehlt > 0) && (
                  <div className="meta">
                    {x.r.beschaedigt && <span className="chip red">beschädigt zurück</span>}
                    {x.teil.fehlt > 0 && (
                      <span className="chip org">
                        Inventur: {x.teil.fehlt} {x.teil.fehlt === 1 ? 'fehlt' : 'fehlen'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
            if (leihgabe)
              return (
                <div className="row wrap" key={x.teil.id}>
                  {name}
                  <div className="tog">
                    <button
                      className={x.r.raus ? 'on' : ''}
                      aria-pressed={x.r.raus}
                      disabled={laeuft}
                      onClick={() => void umschalten(x, 'raus')}
                    >
                      Raus
                    </button>
                    <button
                      className={x.r.zurueck ? 'on' : ''}
                      aria-pressed={x.r.zurueck}
                      disabled={laeuft || !x.r.raus}
                      onClick={() => void umschalten(x, 'zurueck')}
                    >
                      Zurück
                    </button>
                    {x.r.zurueck && (
                      <button
                        className={x.r.beschaedigt ? 'bad' : ''}
                        aria-pressed={x.r.beschaedigt}
                        disabled={laeuft}
                        onClick={() => void umschalten(x, 'beschaedigt')}
                      >
                        Schaden
                      </button>
                    )}
                  </div>
                </div>
              )
            if (geplant)
              return (
                <div className={`row${x.r.gepackt ? ' done' : ''}`} key={x.teil.id}>
                  <button
                    className={`chk${x.r.gepackt ? ' on' : ''}`}
                    aria-label={`${x.teil.name} ${x.r.gepackt ? 'nicht mehr gepackt' : 'gepackt'}`}
                    aria-pressed={x.r.gepackt}
                    disabled={laeuft}
                    onClick={() => void umschalten(x, 'gepackt')}
                  >
                    {x.r.gepackt && <Icon name="check" />}
                  </button>
                  {name}
                </div>
              )
            return (
              <div className="row" key={x.teil.id}>
                {name}
              </div>
            )
          })}
        </div>
      )}
      {vorgemerkt && (
        <p className="meta hinweis-text">
          Vorgemerkte Geräte sind für diesen Tag schon geblockt. Wird die Anfrage abgelehnt, sind sie wieder frei.
        </p>
      )}
      {!geplant && meine.length > 0 && (
        <p className="meta hinweis-text">
          Sobald die Anfrage „geplant“ ist, wird daraus eine Packliste{v.art === 'anfrage' ? ' bzw. die Übergabe der Leihgaben' : ''}.
        </p>
      )}

      {leihgabe && (
        <>
          <h3>Leih-Protokoll</h3>
          <div className="card">
            {protokolle.map((p) => (
              <div className="cm" key={p.id}>
                <div className="grow">
                  <b>{p.art === 'ausgabe' ? 'Ausgabe' : 'Rückgabe'}</b>{' '}
                  <span className="meta" style={{ display: 'inline' }}>
                    {datumKurz(p.erstelltAm)} · {p.name}
                    {p.erstelltVon ? ` · übergeben von ${p.erstelltVon === ich.id ? 'dir' : personName(d, p.erstelltVon)}` : ''}
                  </span>
                  <p className="meta" style={{ display: 'block' }}>
                    {p.teileText}
                  </p>
                  <Foto pfad={p.unterschriftPfad} alt={`Unterschrift von ${p.name}`} klasse="unterschrift" />
                </div>
              </div>
            ))}
            {!protokolle.length && <div className="empty">Noch nichts unterschrieben</div>}
          </div>
          {naechstes && (
            <>
              <button className="btn wide" disabled={!bereit} onClick={() => setUnterschreiben(naechstes)}>
                {naechstes === 'ausgabe' ? 'Ausgabe' : 'Rückgabe'} unterschreiben lassen
              </button>
              {!bereit && <p className="meta hinweis-text">Erst alle Teile auf „{naechstes === 'ausgabe' ? 'Raus' : 'Zurück'}“ setzen.</p>}
            </>
          )}
        </>
      )}

      <PlanenSheet
        offen={planen}
        v={v}
        d={d}
        b={bestand}
        schliessen={() => setPlanen(false)}
        geaendert={async (text) => {
          await laden()
          if (text) await geaendert(text)
        }}
      />
      <ProtokollSheet
        art={unterschreiben}
        v={v}
        d={d}
        teileText={teileText}
        beschaedigt={beschaedigt}
        schliessen={() => setUnterschreiben(null)}
        fertig={async (text) => {
          setUnterschreiben(null)
          await ladeProtokolle()
          await geaendert(text)
        }}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Technik planen: Anzahl pro Teil, mit Verfügbarkeit am Tag
// ---------------------------------------------------------------------------

function PlanenSheet({
  offen,
  v,
  d,
  b,
  schliessen,
  geaendert,
}: {
  offen: boolean
  v: Veranstaltung
  d: Daten
  b: Bestand
  schliessen: () => void
  geaendert: (text: string) => Promise<void>
}) {
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState<string | null>(null)
  const t = d.technik.get(v.id)
  useEffect(() => setFehler(''), [offen])

  const aendern = async (teil: Teil, neu: number, alt: number) => {
    setLaeuft(teil.id)
    setFehler('')
    const tabelle = supabase.from('reservierungen')
    const { error } =
      neu <= 0
        ? await tabelle.delete().eq('veranstaltung_id', v.id).eq('teil_id', teil.id)
        : alt === 0
          ? await tabelle.insert({ veranstaltung_id: v.id, teil_id: teil.id, anzahl: neu })
          : await tabelle.update({ anzahl: neu }).eq('veranstaltung_id', v.id).eq('teil_id', teil.id)
    setLaeuft(null)
    if (error) setFehler(fehlerText(error))
    await geaendert('')
  }

  return (
    <Sheet titel="Technik planen" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        {v.titel} · Verfügbarkeit am {datumKurz(v.datum)} · jede Änderung wird sofort gespeichert
      </p>
      {t && (
        <div className="card note">
          <b>Wunsch:</b> {t.beschreibung}
        </div>
      )}
      {fehler && (
        <p className="fehler" role="alert">
          {fehler}
        </p>
      )}
      {!b.teile.length && <div className="card empty">Noch keine Teile im Bestand. Leg sie unter Technik → Bestand an.</div>}
      {KATEGORIEN.filter((k) => b.teile.some((x) => x.kategorie === k)).map((k) => (
        <div key={k}>
          <h3>{k}</h3>
          <div className="card">
            {b.teile
              .filter((x) => x.kategorie === k)
              .map((teil) => {
                const r = b.reservierungen.find((x) => x.veranstaltungId === v.id && x.teilId === teil.id)
                const anzahl = r?.anzahl ?? 0
                const { frei, andere } = freiAmTag(b, d, teil, v.datum, v.id)
                const defekt = offeneDefekte(b, teil.id)
                const kaputt = defekt + teil.fehlt
                // Seit der Inventur fehlen Stücke, die hier schon verplant waren → Warnung, Planung bleibt
                const zuViel = Math.max(anzahl - frei, 0)
                return (
                  <div className="row" key={teil.id}>
                    <div className="grow">
                      <span className="t">{teil.name}</span>
                      <div className="meta">
                        {frei === 0 && anzahl === 0 && kaputt >= teil.anzahl ? (
                          <span className="chip red">{defekt >= teil.anzahl ? 'defekt' : 'nicht verfügbar'}</span>
                        ) : (
                          <span>
                            {Math.max(frei - anzahl, 0)} von {teil.anzahl} noch frei{defekt > 0 ? ` · ${defekt} defekt` : ''}
                            {teil.fehlt > 0 ? ` · ${teil.fehlt} ${teil.fehlt === 1 ? 'fehlt' : 'fehlen'}` : ''}
                          </span>
                        )}
                        {zuViel > 0 && <span className="chip red">{zuViel}× mehr verplant als da</span>}
                        {andere.length > 0 && (
                          <span className="chip org" style={{ whiteSpace: 'normal' }}>
                            {andere.reduce((n, x) => n + x.anzahl, 0)}× bei {andere.map((x) => x.titel).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="step">
                      <button
                        aria-label={`${teil.name} weniger`}
                        disabled={anzahl === 0 || laeuft === teil.id}
                        onClick={() => void aendern(teil, anzahl - 1, anzahl)}
                      >
                        −
                      </button>
                      <b aria-live="polite">{anzahl}</b>
                      <button
                        aria-label={`${teil.name} mehr`}
                        disabled={anzahl >= frei || laeuft === teil.id}
                        onClick={() => void aendern(teil, anzahl + 1, anzahl)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                )
              })}
          </div>
        </div>
      ))}
      <button className="btn wide" onClick={schliessen}>
        Fertig
      </button>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Leih-Protokoll: Name + Unterschrift mit dem Finger
// ---------------------------------------------------------------------------

function ProtokollSheet({
  art,
  v,
  d,
  teileText,
  beschaedigt,
  schliessen,
  fertig,
}: {
  art: 'ausgabe' | 'rueckgabe' | null
  v: Veranstaltung
  d: Daten
  teileText: string
  beschaedigt: number
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [kopie, setKopie] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [gezeichnet, setGezeichnet] = useState(false)
  const flaeche = useRef<HTMLCanvasElement>(null)
  const kontakt = d.ansprechpersonen.get(v.id)

  const leeren = () => {
    const c = flaeche.current
    if (!c) return
    const r = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(r.width * dpr)
    c.height = Math.round(r.height * dpr)
    const cx = c.getContext('2d')!
    cx.fillStyle = '#fff' // weißer Hintergrund, damit die Unterschrift auch im dunklen Modus lesbar ist
    cx.fillRect(0, 0, c.width, c.height)
    cx.scale(dpr, dpr)
    cx.lineWidth = 2.4
    cx.lineCap = 'round'
    cx.lineJoin = 'round'
    cx.strokeStyle = '#13202a'
    setGezeichnet(false)
  }

  useEffect(() => {
    if (!art) return
    setName(d.ansprechpersonen.get(v.id)?.name ?? '')
    setKopie('')
    setFehler('')
    // erst zeichnen, wenn das Fenster sichtbar ist und seine Größe hat
    requestAnimationFrame(() => requestAnimationFrame(leeren))
  }, [art]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = flaeche.current
    if (!c || !art) return
    let malt = false
    const punkt = (e: PointerEvent) => {
      const r = c.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top] as const
    }
    const runter = (e: PointerEvent) => {
      malt = true
      c.setPointerCapture(e.pointerId)
      const cx = c.getContext('2d')!
      const [x, y] = punkt(e)
      cx.beginPath()
      cx.moveTo(x, y)
    }
    const weiter = (e: PointerEvent) => {
      if (!malt) return
      const cx = c.getContext('2d')!
      const [x, y] = punkt(e)
      cx.lineTo(x, y)
      cx.stroke()
      setGezeichnet(true)
    }
    const hoch = () => {
      malt = false
    }
    c.addEventListener('pointerdown', runter)
    c.addEventListener('pointermove', weiter)
    c.addEventListener('pointerup', hoch)
    c.addEventListener('pointercancel', hoch)
    return () => {
      c.removeEventListener('pointerdown', runter)
      c.removeEventListener('pointermove', weiter)
      c.removeEventListener('pointerup', hoch)
      c.removeEventListener('pointercancel', hoch)
    }
  }, [art])

  const bestaetigen = async (e: FormEvent) => {
    e.preventDefault()
    if (!art) return
    if (!name.trim()) return setFehler('Bitte den Namen eintragen.')
    if (!gezeichnet) return setFehler('Bitte im Feld unterschreiben.')
    const kopieAn = kopie.trim().toLowerCase()
    if (kopieAn && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(kopieAn)) return setFehler('Die Mail-Adresse für die Kopie sieht nicht richtig aus.')
    setLaeuft(true)
    const blob = await new Promise<Blob | null>((ok) => flaeche.current!.toBlob(ok, 'image/png'))
    if (!blob) {
      setLaeuft(false)
      return setFehler('Die Unterschrift konnte nicht gespeichert werden.')
    }
    const pfad = `protokolle/${crypto.randomUUID()}.png`
    const hoch = await supabase.storage.from('fotos').upload(pfad, blob, { contentType: 'image/png' })
    if (hoch.error) {
      setLaeuft(false)
      return setFehler('Die Unterschrift konnte nicht hochgeladen werden. Bitte nochmal versuchen.')
    }
    const { data, error } = await supabase
      .from('leih_protokolle')
      .insert({ veranstaltung_id: v.id, art, name: name.trim(), unterschrift_pfad: pfad, teile_text: teileText, kopie_an: kopieAn || null })
      .select('id')
      .single()
    if (error || !data) {
      setLaeuft(false)
      return setFehler(fehlerText(error))
    }
    // Das Protokoll geht automatisch per Mail an die Ansprechperson und ggf. als Kopie an die unterschreibende Person
    const m = d.ansprechpersonen.get(v.id)?.email || kopieAn ? await mailSchicken({ aktion: 'protokoll', protokoll_id: data.id }) : null
    setLaeuft(false)
    await fertig(mitMail(`${art === 'ausgabe' ? 'Ausgabe' : 'Rückgabe'} unterschrieben und gespeichert.`, m))
  }

  const titel = art === 'rueckgabe' ? 'Rückgabe unterschreiben' : 'Ausgabe unterschreiben'
  return (
    <Sheet titel={titel} offen={!!art} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        {teileText}
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={bestaetigen} noValidate>
        <label>
          Name der {art === 'rueckgabe' ? 'zurückgebenden' : 'abholenden'} Person
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="off" />
        </label>
        <div className="sigbox">
          <canvas ref={flaeche} aria-label="Unterschriftenfeld" />
          {!gezeichnet && <span>Hier mit dem Finger unterschreiben</span>}
        </div>
        <p className="meta" style={{ margin: 0 }}>
          {art === 'rueckgabe'
            ? beschaedigt
              ? `Mit der Unterschrift wird bestätigt, dass alle Teile zurückgegeben wurden – ${beschaedigt === 1 ? 'eines davon' : `${beschaedigt} davon`} beschädigt (siehe oben).`
              : 'Mit der Unterschrift wird bestätigt, dass alle Teile vollständig und unbeschädigt zurückgegeben wurden.'
            : 'Mit der Unterschrift wird bestätigt, dass die Teile vollständig übernommen wurden.'}
        </p>
        <p className="meta" style={{ margin: 0 }}>
          {kontakt?.email
            ? `Als Nachweis geht das Protokoll danach per Mail an ${kontakt.name || kontakt.email} (${kontakt.email}).`
            : 'Bei der Ansprechperson ist keine E-Mail eingetragen. Wer einen Nachweis per Mail möchte, trägt unten eine Adresse ein.'}
        </p>
        <label>
          Kopie per Mail an (freiwillig)
          <input
            type="email"
            inputMode="email"
            autoComplete="off"
            value={kopie}
            onChange={(e) => setKopie(e.target.value)}
            placeholder={`z. B. die Adresse von ${name.trim() || 'der unterschreibenden Person'}`}
            maxLength={200}
          />
        </label>
        <p className="meta" style={{ margin: 0 }}>
          Für die unterschreibende Person, wenn sie nicht die Ansprechperson ist. Die Adresse und das Protokoll werden 1 Jahr nach
          der Veranstaltung automatisch gelöscht.
        </p>
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <div className="act2" style={{ marginBottom: 0 }}>
          <button type="button" className="btn ghost" onClick={leeren}>
            Neu
          </button>
          <button className="btn" disabled={laeuft}>
            {laeuft ? 'Wird gespeichert …' : 'Bestätigen'}
          </button>
        </div>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
