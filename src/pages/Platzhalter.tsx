import { Link } from 'react-router-dom'
import { Kopf, KommtNoch } from '../components/Layout'

export function Technik() {
  return (
    <>
      <Kopf titel="Technik" sub="Kalender und Bestand" />
      <main className="main">
        <KommtNoch etappe={5} was="Anfragen (Angefragt → Angenommen → Geplant), Kalender mit Bedarfsprüfung, Bestand mit Cases, Defekte, Inventur, Packliste und Leih-Protokoll mit Unterschrift." />
      </main>
    </>
  )
}

export function NichtGefunden() {
  return (
    <>
      <Kopf titel="Nicht gefunden" zurueck="/" />
      <main className="main">
        <div className="card empty">
          Diese Seite gibt es nicht.{' '}
          <Link to="/">Zur Startseite</Link>
        </div>
      </main>
    </>
  )
}
