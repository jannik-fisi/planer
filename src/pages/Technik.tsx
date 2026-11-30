import { useState } from 'react'
import { Kopf, KommtNoch } from '../components/Layout'
import { VeranstaltungKarte } from '../components/Veranstaltung'
import { AnfrageSheet } from '../components/Technik'
import { useAnmeldung } from '../lib/anmeldung'
import { heute, useDaten, type Veranstaltung } from '../lib/daten'

// Technik-Bereich: in Etappe 5a die Anfragen nach Stand, Kalender und Bestand folgen in 5b
export function Technik() {
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const [anfrage, setAnfrage] = useState(false)
  if (!ich) return null

  if (!ich.istTechnik && !ich.istLeitung) {
    return (
      <>
        <Kopf titel="Technik" />
        <main className="main">
          <div className="card empty">Diese Seite ist für die Technik und die Leitung.</div>
        </main>
      </>
    )
  }

  const h = heute()
  const mit = (status: string[]) =>
    (daten?.veranstaltungen ?? []).filter((v) => v.datum >= h && status.includes(daten!.technik.get(v.id)?.status ?? ''))
  const neu = mit(['angefragt'])
  const inArbeit = mit(['angenommen'])
  const geplant = mit(['geplant'])
  const abgelehnt = mit(['abgelehnt'])
  const ohneVorOrt = [...inArbeit, ...geplant].filter((v) => !daten!.vorOrt.some((o) => o.veranstaltungId === v.id)).length

  const abschnitt = (titel: string, liste: Veranstaltung[], leer: string) => (
    <>
      <h3>
        {titel} · {liste.length}
      </h3>
      {liste.map((v) => (
        <VeranstaltungKarte key={v.id} v={v} d={daten!} reiter="technik" />
      ))}
      {!liste.length && <div className="card empty">{leer}</div>}
    </>
  )

  return (
    <>
      <Kopf
        titel="Technik"
        sub={daten ? `${neu.length} neu · ${inArbeit.length} in Arbeit · ${geplant.length} geplant${ohneVorOrt ? ` · ${ohneVorOrt} ohne Techniker` : ''}` : 'Anfragen, Kalender und Bestand'}
      />
      <main className="main">
        <button className="btn wide" style={{ marginTop: 0 }} onClick={() => setAnfrage(true)}>
          + Anfrage von außen eintragen
        </button>
        {fehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b>
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}
        {!daten && !fehler && <div className="card empty">Wird geladen …</div>}
        {daten && (
          <>
            {abschnitt('Neu angefragt', neu, 'Keine neuen Anfragen.')}
            {abschnitt('Angenommen, in Arbeit', inArbeit, 'Gerade nichts in Arbeit.')}
            {abschnitt('Geplant', geplant, 'Noch nichts geplant.')}
            {abgelehnt.length > 0 && abschnitt('Abgelehnt', abgelehnt, '')}
          </>
        )}
        <h3>Bald hier</h3>
        <KommtNoch etappe={5} was="Im nächsten Schritt (5b): Kalender mit Bedarfsprüfung, Bestand mit Cases, Defekte, Inventur, Packliste und Leih-Protokoll." />
      </main>
      <AnfrageSheet offen={anfrage} schliessen={() => setAnfrage(false)} />
    </>
  )
}
