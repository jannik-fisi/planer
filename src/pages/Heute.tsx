import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Kopf, KommtNoch } from '../components/Layout'
import { Icon, type IconName } from '../components/Icon'
import { useMeldung } from '../components/Bausteine'
import { AufgabeSheet, AufgabeZeile, personName, type Ergebnis } from '../components/Veranstaltung'
import { technikHinweise } from '../components/Technik'
import { supabase } from '../lib/supabase'
import { useAnmeldung } from '../lib/anmeldung'
import { datumKurz, heute, tageBis, useDaten, type Daten, type IchKurz } from '../lib/daten'

type Hinweis = { key: string; farbe: string; titel: string; text: string; ziel: string; reiter?: string }

/** Hinweise wie im Prototyp: was gerade Aufmerksamkeit braucht */
function hinweiseFuer(d: Daten, ich: IchKurz): Hinweis[] {
  const h = heute()
  const raus: Hinweis[] = []
  for (const v of d.veranstaltungen.filter((x) => x.datum >= h)) {
    const offen = d.aufgaben.filter((a) => a.veranstaltungId === v.id && !a.erledigtAm)
    const ziel = `/veranstaltungen/${v.id}`
    if (v.leitungId === ich.id) {
      const frei = offen.filter((a) => !a.personId && !a.gemeindeId).length
      if (frei)
        raus.push({ key: `frei-${v.id}`, farbe: 'org', titel: `${frei} ${frei === 1 ? 'Aufgabe' : 'Aufgaben'} noch ohne Zuständige`, text: `${v.titel} · du leitest`, ziel })
      for (const a of offen.filter((x) => (x.personId || x.gemeindeId) && x.personId !== ich.id && tageBis(x.faelligAm) < 0)) {
        const wer = a.personId ? personName(d, a.personId) : (d.gemeinden.get(a.gemeindeId ?? '') ?? 'Gast')
        raus.push({ key: `ueber-${a.id}`, farbe: 'red', titel: `${wer}: „${a.titel}“ ist überfällig`, text: `${v.titel} · du leitest`, ziel })
      }
    }
    if (v.helfendeGesucht) {
      const dabei = d.helfende.filter((x) => x.veranstaltungId === v.id)
      const fehlen = v.helfendeGesucht - dabei.length
      if (fehlen > 0 && !dabei.some((x) => x.personId === ich.id))
        raus.push({ key: `helf-${v.id}`, farbe: 'acc', titel: `${fehlen} ${fehlen === 1 ? 'Person' : 'Personen'} gesucht`, text: `${v.titel} · ${datumKurz(v.datum)}`, ziel })
    }
  }
  return raus
}

export function Heute() {
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const [offeneEinladungen, setOffeneEinladungen] = useState(0)
  const [aufgabeId, setAufgabeId] = useState<string | null>(null)
  const [meldung, zeigeMeldung] = useMeldung()

  useEffect(() => {
    if (!ich?.istLeitung) return
    void supabase.rpc('einladungsstatus').then(({ data }) => {
      setOffeneEinladungen(((data ?? []) as { zuletzt_angemeldet_am: string | null }[]).filter((x) => !x.zuletzt_angemeldet_am).length)
    })
  }, [ich?.istLeitung])

  if (!ich) return null

  const hinweise = daten
    ? [
        ...technikHinweise(daten, ich).map((t) => ({ ...t, ziel: `/veranstaltungen/${t.veranstaltungId}`, reiter: 'technik' })),
        ...hinweiseFuer(daten, ich),
      ]
    : []
  if (ich.istLeitung && offeneEinladungen > 0) {
    hinweise.unshift({
      key: 'einladungen',
      farbe: 'acc',
      titel: `${offeneEinladungen} ${offeneEinladungen === 1 ? 'Einladung ist' : 'Einladungen sind'} noch offen`,
      text: 'Noch nie angemeldet · unter Mitglieder erneut senden',
      ziel: '/mitglieder',
    })
  }

  // Eigene Aufgaben, Technik-Einsätze und Helfer-Einsätze, gegliedert nach Veranstaltung
  const h = heute()
  const gruppen = (daten?.veranstaltungen ?? [])
    .map((v) => ({
      v,
      aufgaben: daten!.aufgaben.filter((a) => a.veranstaltungId === v.id && a.personId === ich.id && !a.erledigtAm),
      vorOrt: v.datum >= h && daten!.vorOrt.some((o) => o.veranstaltungId === v.id && o.personId === ich.id),
      hilft: v.datum >= h && daten!.helfende.some((x) => x.veranstaltungId === v.id && x.personId === ich.id),
    }))
    .filter((g) => g.aufgaben.length || g.vorOrt || g.hilft)
  const anzahl = gruppen.reduce((n, g) => n + g.aufgaben.length, 0)

  const ausfuehren = (p: Promise<Ergebnis>) =>
    void p.then(async (r) => {
      zeigeMeldung(r.text)
      await laden()
    })

  const einsatz = (icon: IconName, text: string, datum: string): ReactNode => (
    <div className="row">
      <span className="ext">
        <Icon name={icon} />
      </span>
      <div className="grow">
        <span className="t">{text}</span>
        <div className="meta">
          <span className={`chip ${tageBis(datum) <= 3 ? 'org' : ''}`}>{datumKurz(datum)}</span>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <Kopf
        titel={`Hallo ${ich.name}!`}
        sub={daten ? (anzahl ? `${anzahl} offene ${anzahl === 1 ? 'Aufgabe' : 'Aufgaben'} für dich` : 'Gerade nichts offen für dich') : 'Schön, dass du da bist'}
      />
      <main className="main">
        {fehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b>
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}

        {hinweise.length > 0 && (
          <>
            <h3 style={{ marginTop: 4 }}>Hinweise · {hinweise.length}</h3>
            <div className="card">
              {hinweise.map((x) => (
                <Link className="row hint" to={x.ziel} state={x.reiter ? { reiter: x.reiter } : undefined} key={x.key}>
                  <span className={`dot ${x.farbe}`} />
                  <div className="grow">
                    <span className="t">{x.titel}</span>
                    <div className="meta">{x.text}</div>
                  </div>
                  <Icon name="chev" />
                </Link>
              ))}
            </div>
          </>
        )}

        {!daten && !fehler && <div className="card empty">Wird geladen …</div>}
        {daten && !gruppen.length && (
          <>
            <h3>Meine Aufgaben</h3>
            <div className="card empty">
              Du hast gerade nichts übernommen. Unter <Link to="/veranstaltungen">Veranstaltungen</Link> suchen Aufgaben noch jemanden.
            </div>
          </>
        )}
        {daten &&
          gruppen.map((g) => (
            <div key={g.v.id}>
              <Link className="ehead" to={`/veranstaltungen/${g.v.id}`}>
                <span className="t">{g.v.titel}</span>
                <span className="meta">{datumKurz(g.v.datum)}</span>
              </Link>
              <div className="card">
                {g.vorOrt && einsatz('box', 'Technik-Einsatz vor Ort', g.v.datum)}
                {g.hilft && einsatz('hand', 'Du hilfst mit', g.v.datum)}
                {g.aufgaben.map((a) => (
                  <AufgabeZeile key={a.id} a={a} d={daten} ich={ich} oeffnen={(x) => setAufgabeId(x.id)} ausfuehren={ausfuehren} />
                ))}
              </div>
            </div>
          ))}

        <h3>Bald hier</h3>
        <KommtNoch etappe={7} was="„Erinnerung testen“ und laute Erinnerungen aufs Handy, 3 Tage vor der Deadline und am Fälligkeitstag." />
      </main>
      {daten && (
        <AufgabeSheet
          aufgabe={daten.aufgaben.find((a) => a.id === aufgabeId) ?? null}
          d={daten}
          ich={ich}
          schliessen={() => setAufgabeId(null)}
          fertig={async (text) => {
            if (text) {
              setAufgabeId(null)
              zeigeMeldung(text)
            }
            await laden()
          }}
        />
      )}
      {meldung}
    </>
  )
}
