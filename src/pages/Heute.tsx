import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Kopf, KommtNoch } from '../components/Layout'
import { Icon } from '../components/Icon'
import { supabase } from '../lib/supabase'
import { useAnmeldung } from '../lib/anmeldung'

export function Heute() {
  const { ich } = useAnmeldung()
  const [offeneEinladungen, setOffeneEinladungen] = useState(0)

  useEffect(() => {
    if (!ich?.istLeitung) return
    void supabase.rpc('einladungsstatus').then(({ data }) => {
      setOffeneEinladungen(((data ?? []) as { zuletzt_angemeldet_am: string | null }[]).filter((x) => !x.zuletzt_angemeldet_am).length)
    })
  }, [ich?.istLeitung])

  const hinweise = []
  if (ich?.istLeitung && offeneEinladungen > 0) {
    hinweise.push(
      <Link className="row hint" to="/leute" key="einladungen">
        <span className="dot acc" />
        <div className="grow">
          <span className="t">
            {offeneEinladungen} {offeneEinladungen === 1 ? 'Einladung ist' : 'Einladungen sind'} noch offen
          </span>
          <div className="meta">Noch nie angemeldet · unter Leute erneut senden</div>
        </div>
        <Icon name="chev" />
      </Link>,
    )
  }

  return (
    <>
      <Kopf titel={`Hallo ${ich?.name ?? ''}!`} sub="Schön, dass du da bist" />
      <main className="main">
        {hinweise.length > 0 && (
          <>
            <h3>Hinweise · {hinweise.length}</h3>
            <div className="card">{hinweise}</div>
          </>
        )}
        <h3>Was hier bald steht</h3>
        <KommtNoch etappe={4} was="Hinweise (unbesetzte Aufgaben, neue Anfragen, gesuchte Helfende) und deine eigenen Aufgaben, gegliedert nach Veranstaltung." />
        <KommtNoch etappe={7} was="„Erinnerung testen“ mit lautem Alarm aufs Handy." />
      </main>
    </>
  )
}
