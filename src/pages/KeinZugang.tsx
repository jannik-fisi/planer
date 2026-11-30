import { useAnmeldung } from '../lib/anmeldung'
import { LogoMarke } from '../components/Bausteine'

/** Angemeldet, aber zu keiner (aktiven) Person gehörig, z. B. entfernt oder Gast-Zugang vor Etappe 3b */
export function KeinZugang() {
  const { abmelden, sitzung } = useAnmeldung()
  return (
    <>
      <header className="top">
        <div className="hrow">
          <span className="appn">
            <LogoMarke />
            JuKi Planer
          </span>
        </div>
        <h1>Kein Zugang</h1>
        <div className="sub">{sitzung?.user.email}</div>
      </header>
      <main className="main">
        <div className="card note">
          <b>Für diese Adresse gibt es (noch) keinen Zugang.</b>
          <p className="meta" style={{ display: 'block' }}>
            Wenn du zur JuKi gehörst, sag der Leitung Bescheid. Sie lädt dich ein, danach kannst du dich hier anmelden.
          </p>
          <button className="btn ghost wide" onClick={() => void abmelden('local')}>
            Abmelden
          </button>
        </div>
      </main>
    </>
  )
}
