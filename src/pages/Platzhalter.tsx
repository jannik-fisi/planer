import { Link } from 'react-router-dom'
import { Kopf } from '../components/Layout'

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
