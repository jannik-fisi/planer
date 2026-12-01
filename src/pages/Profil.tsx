import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Kopf } from '../components/Layout'
import { ErinnerungenProfil } from '../components/Erinnerungen'
import { ausschalten } from '../lib/push'
import { mailSchicken } from '../lib/mails'
import { Avatar, useMeldung } from '../components/Bausteine'
import { rollenText, useAnmeldung } from '../lib/anmeldung'

export function Profil() {
  const { ich, abmelden } = useAnmeldung()
  const [laeuft, setLaeuft] = useState(false)
  const [meldung, zeigeMeldung] = useMeldung()
  if (!ich) return null

  return (
    <>
      <Kopf titel="Profil" sub={rollenText(ich)} zurueck="/" />
      <main className="main">
        <div className="card">
          <div className="row">
            <Avatar id={ich.id} name={ich.name} />
            <div className="grow">
              <span className="t">{ich.name}</span>
              <div className="meta">
                <span style={{ overflowWrap: 'anywhere' }}>{ich.email ?? 'keine E-Mail-Adresse eingetragen'}</span>
              </div>
            </div>
          </div>
        </div>
        <p className="meta" style={{ display: 'block', margin: '8px 4px' }}>
          Name oder Adresse falsch? Sag der Leitung Bescheid, sie kann beides unter „Mitglieder“ ändern.
        </p>

        <ErinnerungenProfil meldung={zeigeMeldung} />

        {ich.istLeitung && (
          <>
            <h3>Mailversand</h3>
            <div className="card note">
              <p style={{ margin: 0 }}>
                Ansprechpersonen von außen bekommen Mails aus dem JuKi-Postfach (Technik angenommen, geplant, abgelehnt,
                Rückfragen, Leih-Protokoll). Hier kannst du prüfen, ob der Versand klappt.
              </p>
              <button
                className="btn ghost wide"
                disabled={laeuft}
                onClick={async () => {
                  setLaeuft(true)
                  const m = await mailSchicken({ aktion: 'test' })
                  setLaeuft(false)
                  zeigeMeldung(m.ok ? m.meldung : m.fehler)
                }}
              >
                Probe-Mail an mich schicken
              </button>
            </div>
          </>
        )}

        <h3>Anmeldung</h3>
        <div className="card note">
          <p style={{ margin: 0 }}>
            Du bleibst auf diesem Gerät angemeldet. Auf einem anderen Handy angemeldet, das du nicht mehr nutzt (oder das
            weg ist)? Dann melde es hier ab.
          </p>
          <button
            className="btn ghost wide"
            disabled={laeuft}
            onClick={async () => {
              setLaeuft(true)
              await abmelden('others')
              setLaeuft(false)
              zeigeMeldung('Alle anderen Geräte sind abgemeldet. Hier bleibst du angemeldet.')
            }}
          >
            Auf allen anderen Geräten abmelden
          </button>
          <button
            className="btn no wide"
            disabled={laeuft}
            onClick={async () => {
              // Erinnerungen dieses Geräts gehören dann niemandem mehr (z. B. geliehenes Handy)
              setLaeuft(true)
              await ausschalten().catch(() => undefined)
              await abmelden('local')
            }}
          >
            Auf diesem Gerät abmelden
          </button>
        </div>
        <p className="meta" style={{ display: 'block', margin: '8px 4px' }}>
          Bald hier: „Meine Geräte“ mit einer Liste, wo du angemeldet bist.
        </p>

        <Link to="/status" className="btn ghost wide">
          Status und Version
        </Link>
      </main>
      {meldung}
    </>
  )
}
