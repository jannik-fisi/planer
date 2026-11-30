// Etappe 5b-2: Technik-Kalender – wo ist Technik verplant, und passt ein neuer Termin?
// „Bedarf eingeben“ (z. B. 3 Funkmikros + 1 Techniker) färbt jeden Tag: grün = alles frei,
// orange = Geräte frei, aber zu wenige Techniker, rot = Geräte reichen nicht.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Sheet } from './Bausteine'
import { Icon } from './Icon'
import { personName } from './Veranstaltung'
import { AnfrageSheet } from './Technik'
import { KATEGORIEN, TECHNIK_STATUS, datumLang, freiAmTag, heute, isoVon, type Bestand, type Daten } from '../lib/daten'

type Bedarf = { teile: Record<string, number>; techniker: number }

export function TechnikKalender({ d, b }: { d: Daten; b: Bestand }) {
  const [monat, setMonat] = useState(() => heute().slice(0, 7))
  const [tag, setTag] = useState<string | null>(null)
  const [bedarf, setBedarf] = useState<Bedarf | null>(null)
  const [bedarfOffen, setBedarfOffen] = useState(false)
  const [anfrage, setAnfrage] = useState(false)
  const h = heute()

  const techniker = useMemo(() => [...d.personen.values()].filter((p) => p.istTechnik && !p.entfernt), [d])

  /** Alles zu einem Tag: Veranstaltungen mit Technik, belegte Techniker, Prüfung des Bedarfs */
  const pruefen = (datum: string) => {
    const evs = d.veranstaltungen.filter(
      (v) =>
        v.datum === datum &&
        ((d.technik.has(v.id) && d.technik.get(v.id)!.status !== 'abgelehnt') || b.reservierungen.some((r) => r.veranstaltungId === v.id)),
    )
    const belegt = new Set(d.vorOrt.filter((o) => evs.some((v) => v.id === o.veranstaltungId)).map((o) => o.personId))
    const freieTechniker = techniker.filter((p) => !belegt.has(p.id))
    const teile = Object.entries(bedarf?.teile ?? {})
      .filter(([, n]) => n > 0)
      .map(([id, n]) => {
        const teil = b.teile.find((x) => x.id === id)!
        const { frei } = freiAmTag(b, d, teil, datum)
        return { teil, n, frei, ok: frei >= n }
      })
    const okTeile = teile.every((x) => x.ok)
    const okTechniker = freieTechniker.length >= (bedarf?.techniker ?? 0)
    return { evs, freieTechniker, teile, okTeile, okTechniker, klasse: !okTeile ? 'bad' : !okTechniker ? 'warn' : 'ok' }
  }

  const [j, m] = monat.split('-').map(Number)
  const erster = new Date(j, m - 1, 1, 12)
  const start = new Date(erster)
  start.setDate(1 - ((erster.getDay() + 6) % 7))
  const letzter = new Date(j, m, 0, 12)
  const ende = new Date(letzter)
  ende.setDate(letzter.getDate() + (6 - ((letzter.getDay() + 6) % 7)))
  const tage: string[] = []
  for (const x = new Date(start); x <= ende; x.setDate(x.getDate() + 1)) tage.push(isoVon(x))
  const blaettern = (n: number) => setMonat(isoVon(new Date(j, m - 1 + n, 1, 12)).slice(0, 7))

  const bedarfText = bedarf
    ? [
        ...Object.entries(bedarf.teile)
          .filter(([, n]) => n > 0)
          .map(([id, n]) => `${n}× ${b.teile.find((x) => x.id === id)?.name}`),
        `${bedarf.techniker} ${bedarf.techniker === 1 ? 'Techniker' : 'Techniker'}`,
      ].join(', ')
    : ''
  const t = tag ? pruefen(tag) : null

  return (
    <>
      <div className="card note">
        <div className="tbar">
          <b>Passt ein Termin?</b>
          {bedarf && (
            <button className="btn sm ghost" onClick={() => setBedarf(null)}>
              Zurücksetzen
            </button>
          )}
        </div>
        <p className="meta" style={{ display: 'block' }}>
          {bedarf ? `Geprüft wird: ${bedarfText}` : 'Gib ein, was gebraucht wird. Der Kalender färbt dann jeden Tag ein.'}
        </p>
        <button className="btn wide" style={{ marginTop: 8 }} onClick={() => setBedarfOffen(true)}>
          {bedarf ? 'Bedarf ändern' : 'Bedarf eingeben'}
        </button>
      </div>

      <div className="mnav">
        <button onClick={() => blaettern(-1)} aria-label="Vorheriger Monat">
          ‹
        </button>
        <b>{erster.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</b>
        <button onClick={() => blaettern(1)} aria-label="Nächster Monat">
          ›
        </button>
      </div>
      <div className="kal">
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => (
          <span className="wd" key={w}>
            {w}
          </span>
        ))}
        {tage.map((x) => {
          const p = pruefen(x)
          const kl = [x.slice(0, 7) !== monat && 'adj', x === h && 'heute', x === tag && 'sel', bedarf && p.klasse]
            .filter(Boolean)
            .join(' ')
          const ampel = bedarf ? { ok: ', alles frei', warn: ', Techniker knapp', bad: ', Technik reicht nicht' }[p.klasse] : ''
          return (
            <button
              key={x}
              className={kl}
              aria-pressed={x === tag}
              aria-label={`${datumLang(x)}${p.evs.length ? `, ${p.evs.length} mit Technik` : ''}${ampel}`}
              onClick={() => setTag(x === tag ? null : x)}
            >
              {Number(x.slice(8))}
              <span className="dots">
                {p.evs.slice(0, 3).map((v) => (
                  <i key={v.id} className={d.technik.get(v.id)?.status === 'angefragt' ? 'o' : ''} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <div className="legende">
        {bedarf ? (
          <>
            <span style={{ ['--c' as string]: 'var(--grn)' }}>alles frei</span>
            <span style={{ ['--c' as string]: 'var(--org)' }}>Geräte frei, Techniker knapp</span>
            <span style={{ ['--c' as string]: 'var(--red)' }}>Geräte reichen nicht</span>
          </>
        ) : (
          <>
            <span style={{ ['--c' as string]: 'var(--acc)' }}>Technik verplant</span>
            <span style={{ ['--c' as string]: 'var(--org)' }}>Anfrage noch offen</span>
          </>
        )}
      </div>

      {tag && t && (
        <>
          <h3>{datumLang(tag)}</h3>
          {bedarf && (
            <div className="card" style={{ marginBottom: 10 }}>
              {t.teile.map((x) => (
                <div className="row" key={x.teil.id}>
                  <span className={`dot ${x.ok ? 'grn' : 'red'}`} />
                  <div className="grow">
                    <span className="t">
                      {x.n}× {x.teil.name}
                    </span>
                    <div className="meta">{x.frei} frei</div>
                  </div>
                </div>
              ))}
              <div className="row">
                <span className={`dot ${t.okTechniker ? 'grn' : 'org'}`} />
                <div className="grow">
                  <span className="t">{bedarf.techniker} Techniker</span>
                  <div className="meta">
                    {t.freieTechniker.length ? `Noch frei: ${t.freieTechniker.map((p) => p.name).join(', ')}` : 'Alle schon im Einsatz'}
                  </div>
                </div>
              </div>
            </div>
          )}
          {t.evs.length ? (
            <div className="card">
              {t.evs.map((v) => {
                const st = d.technik.get(v.id)
                const geraete = b.reservierungen
                  .filter((r) => r.veranstaltungId === v.id)
                  .map((r) => `${r.anzahl}× ${b.teile.find((x) => x.id === r.teilId)?.name ?? '?'}`)
                const vorOrt = d.vorOrt.filter((o) => o.veranstaltungId === v.id).map((o) => personName(d, o.personId))
                const plan = d.zeitplan.filter((z) => z.veranstaltungId === v.id)
                return (
                  <Link className="row hint" to={`/veranstaltungen/${v.id}`} state={{ reiter: 'technik' }} key={v.id}>
                    <div className="grow">
                      <span className="t">{v.titel}</span>
                      <div className="meta">
                        {st && <span className={`chip ${TECHNIK_STATUS[st.status][0]}`}>{TECHNIK_STATUS[st.status][1]}</span>}
                        <span>{geraete.join(', ') || 'noch keine Geräte'}</span>
                        <span>Vor Ort: {vorOrt.join(', ') || 'niemand'}</span>
                        {plan.length > 0 && <span>{plan.map((z) => `${z.uhrzeit} ${z.was}`).join(' · ')}</span>}
                      </div>
                    </div>
                    <Icon name="chev" />
                  </Link>
                )
              })}
            </div>
          ) : (
            <div className="card empty">An dem Tag ist keine Technik verplant.</div>
          )}
          {!bedarf && (
            <p className="meta hinweis-text">Frei an dem Tag: {t.freieTechniker.map((p) => p.name).join(', ') || 'keine Techniker'}</p>
          )}
          {tag >= h && (
            <button className="btn wide" onClick={() => setAnfrage(true)}>
              Anfrage für diesen Tag eintragen
            </button>
          )}
        </>
      )}

      <BedarfSheet
        offen={bedarfOffen}
        b={b}
        technikerAnzahl={techniker.length}
        bedarf={bedarf}
        schliessen={() => setBedarfOffen(false)}
        fertig={(x) => {
          setBedarf(x)
          setBedarfOffen(false)
        }}
      />
      <AnfrageSheet offen={anfrage} vorschlagDatum={tag} schliessen={() => setAnfrage(false)} />
    </>
  )
}

function BedarfSheet({
  offen,
  b,
  technikerAnzahl,
  bedarf,
  schliessen,
  fertig,
}: {
  offen: boolean
  b: Bestand
  technikerAnzahl: number
  bedarf: Bedarf | null
  schliessen: () => void
  fertig: (b: Bedarf) => void
}) {
  const [entwurf, setEntwurf] = useState<Bedarf>({ teile: {}, techniker: 1 })
  const [geoeffnet, setGeoeffnet] = useState(false)
  if (offen && !geoeffnet) {
    setGeoeffnet(true)
    setEntwurf(bedarf ?? { teile: {}, techniker: 1 })
  }
  if (!offen && geoeffnet) setGeoeffnet(false)

  const stepper = (name: string, unter: string, wert: number, max: number, setzen: (n: number) => void) => (
    <div className="row" key={name}>
      <div className="grow">
        <span className="t">{name}</span>
        <div className="meta">{unter}</div>
      </div>
      <div className="step">
        <button aria-label={`${name} weniger`} disabled={wert <= 0} onClick={() => setzen(wert - 1)}>
          −
        </button>
        <b>{wert}</b>
        <button aria-label={`${name} mehr`} disabled={wert >= max} onClick={() => setzen(wert + 1)}>
          +
        </button>
      </div>
    </div>
  )

  return (
    <Sheet titel="Was wird gebraucht?" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Danach siehst du im Kalender für jeden Tag, ob es klappt.
      </p>
      {KATEGORIEN.filter((k) => b.teile.some((x) => x.kategorie === k)).map((k) => (
        <div key={k}>
          <h3>{k}</h3>
          <div className="card">
            {b.teile
              .filter((x) => x.kategorie === k)
              .map((teil) =>
                stepper(teil.name, `${teil.anzahl} im Bestand`, entwurf.teile[teil.id] ?? 0, teil.anzahl, (n) =>
                  setEntwurf({ ...entwurf, teile: { ...entwurf.teile, [teil.id]: n } }),
                ),
              )}
          </div>
        </div>
      ))}
      <h3>Personen</h3>
      <div className="card">
        {stepper('Techniker vor Ort', `${technikerAnzahl} in der Technik`, entwurf.techniker, technikerAnzahl, (n) =>
          setEntwurf({ ...entwurf, techniker: n }),
        )}
      </div>
      <button className="btn wide" onClick={() => fertig(entwurf)}>
        Im Kalender prüfen
      </button>
      <button className="btn ghost wide" onClick={schliessen}>
        Abbrechen
      </button>
    </Sheet>
  )
}
