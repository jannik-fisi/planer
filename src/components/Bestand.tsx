// Etappe 5b-1: Technik-Bestand – Teile, Defekte mit Foto, Inventur
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Sheet } from './Bausteine'
import { ImportSheet } from './BestandImport'
import { personName } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import {
  KATEGORIEN,
  datumKurz,
  datumMitJahr,
  fehlerText,
  fotoVerkleinern,
  heute,
  offeneDefekte,
  type Bestand,
  type Daten,
  type Defekt,
  type IchKurz,
  type Kategorie,
  type Teil,
} from '../lib/daten'

const FILTER = ['Alle', ...KATEGORIEN, 'Defekt'] as const
type Filter = (typeof FILTER)[number]

export function BestandAnsicht({
  b,
  d,
  ich,
  geaendert,
}: {
  b: Bestand
  d: Daten
  ich: IchKurz
  geaendert: (text: string) => Promise<void>
}) {
  const [suche, setSuche] = useState('')
  const [filter, setFilter] = useState<Filter>('Alle')
  const [teilId, setTeilId] = useState<string | null>(null) // 'neu' = neues Teil
  const [defektFuer, setDefektFuer] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [abbrechen, setAbbrechen] = useState(false)
  const [importieren, setImportieren] = useState(false)
  const [abweichungFuer, setAbweichungFuer] = useState<string | null>(null)
  const inv = b.inventur
  const h = heute()

  const liste = useMemo(() => {
    const q = suche.trim().toLowerCase()
    return b.teile.filter(
      (t) =>
        (filter === 'Alle' || (filter === 'Defekt' ? offeneDefekte(b, t.id) > 0 || t.fehlt > 0 : t.kategorie === filter)) &&
        (!q || `${t.name} ${t.notiz ?? ''}`.toLowerCase().includes(q)),
    )
  }, [b, suche, filter])

  const ausfuehren = async (aktion: () => PromiseLike<{ error: { code?: string; message?: string } | null }>, ok: string) => {
    setLaeuft(true)
    const { error } = await aktion()
    setLaeuft(false)
    await geaendert(error ? fehlerText(error) : ok)
  }

  // Abschließen: fehlende Stücke merkt sich die Datenbank; danach bekommt die Technik Bescheid
  const abschliessen = async () => {
    if (!inv) return
    setLaeuft(true)
    const { error } = await supabase.from('inventuren').update({ abgeschlossen_am: new Date().toISOString(), abgeschlossen_von: ich.id }).eq('id', inv.id)
    if (error) {
      setLaeuft(false)
      return geaendert(fehlerText(error))
    }
    let text = `Inventur abgeschlossen: ${inv.geprueft.size} von ${b.teile.length} geprüft.${inv.geprueft.size < b.teile.length ? ' Die übrigen behalten ihr altes Prüfdatum.' : ''}`
    if (inv.abweichung.size) {
      const r = await supabase.functions.invoke('erinnerungen', { body: { aktion: 'inventur', inventur: inv.id } })
      text += ` ${inv.abweichung.size} ${inv.abweichung.size === 1 ? 'Teil stimmt' : 'Teile stimmen'} nicht – fehlende Stücke sind für neue Planungen gesperrt.`
      text += r.error ? ' Die Nachricht an die Technik konnte nicht verschickt werden.' : ' Die betroffene Technik hat eine Nachricht bekommen.'
    }
    setLaeuft(false)
    await geaendert(text)
  }

  const naechste = (t: Teil) =>
    b.reservierungen.filter((r) => r.teilId === t.id && r.datum >= h).sort((x, y) => (x.datum < y.datum ? -1 : 1))[0]

  return (
    <>
      {inv ? (
        <div className="card note">
          <div className="tbar">
            <b>Inventur läuft</b>
            <span>
              {inv.geprueft.size} von {b.teile.length} geprüft
            </span>
          </div>
          <span className="bar">
            <i style={{ width: `${b.teile.length ? Math.round((inv.geprueft.size / b.teile.length) * 100) : 0}%` }} />
          </span>
          <p className="meta" style={{ display: 'block' }}>
            Gestartet {datumKurz(inv.gestartetAm)} · Bei jedem Teil „Passt“ oder „Stimmt nicht“ antippen. Alle aus der Technik können mithelfen.
          </p>
          {abbrechen ? (
            <div className="bestaetigen">
              Inventur abbrechen? Die Haken gehen verloren, die Prüfdaten bleiben wie vorher.
              <div className="act2" style={{ marginTop: 8, marginBottom: 0 }}>
                <button className="btn no sm" disabled={laeuft} onClick={() => void ausfuehren(() => supabase.from('inventuren').delete().eq('id', inv.id), 'Inventur abgebrochen.').then(() => setAbbrechen(false))}>
                  Ja, abbrechen
                </button>
                <button className="btn ghost sm" onClick={() => setAbbrechen(false)}>
                  Weiter prüfen
                </button>
              </div>
            </div>
          ) : (
            <div className="act2" style={{ marginBottom: 0 }}>
              <button
                className="btn"
                disabled={laeuft}
                onClick={() => void abschliessen()}
              >
                Abschließen
              </button>
              <button className="btn ghost" onClick={() => setAbbrechen(true)}>
                Abbrechen
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="act2">
          <button className="btn" onClick={() => setTeilId('neu')}>
            + Neues Teil
          </button>
          <button className="btn ghost" disabled={laeuft} onClick={() => void ausfuehren(() => supabase.from('inventuren').insert({}), 'Inventur gestartet. Jetzt die Teile abhaken.')}>
            Inventur starten
          </button>
          {ich.istTechnik && (
            <button className="btn ghost" style={{ gridColumn: '1 / -1' }} onClick={() => setImportieren(true)}>
              Aus Tabelle importieren (CSV)
            </button>
          )}
        </div>
      )}

      <input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen, z. B. Mikro, XLR oder Stativ" aria-label="Technik suchen" style={{ marginBottom: 10 }} />
      <div className="chips" role="toolbar" aria-label="Kategorie">
        {FILTER.map((f) => (
          <button key={f} className={filter === f ? 'on' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </div>

      <div className="card">
        {liste.map((t) => {
          const kaputt = offeneDefekte(b, t.id)
          const n = naechste(t)
          const geprueft = inv?.geprueft.has(t.id)
          const abw = inv?.abweichung.get(t.id)
          return (
            <div className="row" key={t.id}>
              <button className="tbtn" onClick={() => setTeilId(t.id)}>
                <span className="t">{t.name}</span>
                <span className="meta">
                  <span>{t.anzahl} Stück</span>
                  {t.notiz && <span>{t.notiz.length > 40 ? `${t.notiz.slice(0, 40)} …` : t.notiz}</span>}
                  {kaputt > 0 && <span className="chip red">{kaputt >= t.anzahl ? 'defekt' : `${kaputt} defekt`}</span>}
                  {t.fehlt > 0 && <span className="chip org">{t.fehlt} {t.fehlt === 1 ? 'fehlt' : 'fehlen'}</span>}
                  {n && (
                    <span className="chip">
                      {datumKurz(n.datum)}: {n.anzahl}× verplant
                    </span>
                  )}
                  {t.geprueftAm && <span>geprüft {datumMitJahr(t.geprueftAm)}</span>}
                </span>
              </button>
              {inv ? (
                <div className="tog" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  {geprueft ? (
                    // Antippen nimmt die Prüfung zurück
                    <button
                      className={abw ? 'warn' : 'on'}
                      aria-pressed
                      disabled={laeuft}
                      title={abw?.grund ?? undefined}
                      onClick={() => void ausfuehren(() => supabase.from('inventur_pruefungen').delete().eq('inventur_id', inv.id).eq('teil_id', t.id), '')}
                    >
                      {abw ? `${abw.gefunden} von ${t.anzahl}` : 'Passt'}
                    </button>
                  ) : (
                    <>
                      <button disabled={laeuft} onClick={() => void ausfuehren(() => supabase.from('inventur_pruefungen').insert({ inventur_id: inv.id, teil_id: t.id }), '')}>
                        Passt
                      </button>
                      <button disabled={laeuft} onClick={() => setAbweichungFuer(t.id)}>
                        Stimmt nicht
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="tog" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  {kaputt < t.anzahl && <button onClick={() => setDefektFuer(t.id)}>Defekt melden</button>}
                  {t.fehlt > 0 && (
                    <button
                      disabled={laeuft}
                      onClick={() =>
                        void ausfuehren(() => supabase.from('teile').update({ fehlt: 0 }).eq('id', t.id), `${t.name}: alles wieder da und einsatzbereit.`)
                      }
                    >
                      Gefunden
                    </button>
                  )}
                  {kaputt > 0 && (
                    <button
                      disabled={laeuft}
                      onClick={() => {
                        // der älteste offene Defekt gilt als repariert
                        const x = b.defekte.filter((y) => y.teilId === t.id && !y.repariertAm).sort((p, q) => (p.gemeldetAm < q.gemeldetAm ? -1 : 1))[0]
                        void ausfuehren(
                          () => supabase.from('defekte').update({ repariert_am: new Date().toISOString(), repariert_von: ich.id }).eq('id', x.id),
                          `1× ${t.name} ist wieder einsatzbereit.`,
                        )
                      }}
                    >
                      Repariert
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {!liste.length && <div className="empty">{b.teile.length ? 'Nichts gefunden.' : 'Noch keine Teile. Leg das erste mit „+ Neues Teil“ an.'}</div>}
      </div>

      <TeilSheet
        teil={teilId === 'neu' ? null : (b.teile.find((t) => t.id === teilId) ?? null)}
        offen={teilId !== null}
        b={b}
        d={d}
        ich={ich}
        schliessen={() => setTeilId(null)}
        defektMelden={(id) => {
          setTeilId(null)
          setDefektFuer(id)
        }}
        fertig={async (text, schliessen = true) => {
          if (schliessen) setTeilId(null)
          await geaendert(text)
        }}
      />
      {ich.istTechnik && (
        <ImportSheet
          offen={importieren}
          b={b}
          schliessen={() => setImportieren(false)}
          fertig={async (text) => {
            setImportieren(false)
            await geaendert(text)
          }}
        />
      )}
      {inv && (
        <AbweichungSheet
          teil={b.teile.find((t) => t.id === abweichungFuer) ?? null}
          inventurId={inv.id}
          schliessen={() => setAbweichungFuer(null)}
          fertig={async (text) => {
            setAbweichungFuer(null)
            await geaendert(text)
          }}
        />
      )}
      <DefektSheet
        teil={b.teile.find((t) => t.id === defektFuer) ?? null}
        b={b}
        schliessen={() => setDefektFuer(null)}
        fertig={async (text) => {
          setDefektFuer(null)
          await geaendert(text)
        }}
      />
    </>
  )
}

/** Bild aus dem privaten Speicher (Defekt-Foto, Unterschrift): kurzlebiger Link, nur für die Technik */
export function Foto({ pfad, alt = 'Foto vom Defekt', klasse = 'foto' }: { pfad: string; alt?: string; klasse?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let aktiv = true
    void supabase.storage
      .from('fotos')
      .createSignedUrl(pfad, 600)
      .then(({ data }) => aktiv && setUrl(data?.signedUrl ?? null))
    return () => {
      aktiv = false
    }
  }, [pfad])
  if (!url) return <div className={`${klasse} foto-laedt`}>Wird geladen …</div>
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img className={klasse} src={url} alt={alt} />
    </a>
  )
}

function TeilSheet({
  teil,
  offen,
  b,
  d,
  ich,
  schliessen,
  defektMelden,
  fertig,
}: {
  teil: Teil | null
  offen: boolean
  b: Bestand
  d: Daten
  ich: IchKurz
  schliessen: () => void
  defektMelden: (teilId: string) => void
  fertig: (text: string, schliessen?: boolean) => Promise<void>
}) {
  const [f, setF] = useState({ name: '', kategorie: 'Ton' as Kategorie, anzahl: '1', notiz: '' })
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [loeschen, setLoeschen] = useState(false)

  useEffect(() => {
    if (!offen) return
    setF(
      teil
        ? { name: teil.name, kategorie: teil.kategorie, anzahl: String(teil.anzahl), notiz: teil.notiz ?? '' }
        : { name: '', kategorie: 'Ton', anzahl: '1', notiz: '' },
    )
    setFehler('')
    setLoeschen(false)
  }, [offen, teil?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const defekte = teil ? b.defekte.filter((x) => x.teilId === teil.id) : []
  const offeneD = defekte.filter((x) => !x.repariertAm)
  const verplant = teil ? b.reservierungen.filter((r) => r.teilId === teil.id && r.datum >= heute()).sort((x, y) => (x.datum < y.datum ? -1 : 1)) : []

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    const anzahl = parseInt(f.anzahl)
    if (!f.name.trim()) return setFehler('Bitte einen Namen eintragen.')
    if (!(anzahl >= 1 && anzahl <= 9999)) return setFehler('Bitte eine Anzahl zwischen 1 und 9999 eintragen.')
    const werte = {
      name: f.name.trim(),
      kategorie: f.kategorie,
      anzahl,
      notiz: f.notiz.trim() || null,
    }
    setLaeuft(true)
    const { error } = teil ? await supabase.from('teile').update(werte).eq('id', teil.id) : await supabase.from('teile').insert(werte)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(teil ? 'Gespeichert.' : `${werte.name} ist jetzt im Bestand.`)
  }

  const repariert = async (x: Defekt) => {
    const { error } = await supabase.from('defekte').update({ repariert_am: new Date().toISOString(), repariert_von: ich.id }).eq('id', x.id)
    if (error) return setFehler(fehlerText(error))
    await fertig(`1× ${teil?.name} ist wieder einsatzbereit.`, false)
  }

  const weg = async () => {
    if (!teil) return
    setLaeuft(true)
    const { error } = await supabase.from('teile').delete().eq('id', teil.id)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(`${teil.name} gelöscht.`)
  }

  return (
    <Sheet titel={teil ? teil.name : 'Neues Teil'} offen={offen} schliessen={schliessen}>
      {teil && (
        <p className="meta" style={{ display: 'block' }}>
          {teil.anzahl - offeneD.length} von {teil.anzahl} einsatzbereit
          {teil.geprueftAm ? ` · bei der Inventur geprüft am ${datumMitJahr(teil.geprueftAm)}` : ' · noch nie bei einer Inventur geprüft'}
        </p>
      )}
      {teil && verplant.length > 0 && (
        <p className="meta" style={{ display: 'block' }}>
          Verplant: {verplant.map((r) => `${datumKurz(r.datum)} ${r.anzahl}× (${r.titel})`).join(' · ')}
        </p>
      )}
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
        <label>
          Name
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="z. B. Funkmikrofon (Hand)" maxLength={120} />
        </label>
        <div className="two">
          <label>
            Kategorie
            <select value={f.kategorie} onChange={(e) => setF({ ...f, kategorie: e.target.value as Kategorie })}>
              {KATEGORIEN.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Anzahl
            <input type="number" inputMode="numeric" min={1} max={9999} value={f.anzahl} onChange={(e) => setF({ ...f, anzahl: e.target.value })} />
          </label>
        </div>
        <label>
          Notiz
          <textarea rows={2} value={f.notiz} onChange={(e) => setF({ ...f, notiz: e.target.value })} placeholder="z. B. Akku hält nur 2 Stunden" maxLength={1000} />
        </label>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : 'Speichern'}
        </button>
        {teil && offeneD.length < teil.anzahl && (
          <button type="button" className="btn no" onClick={() => defektMelden(teil.id)}>
            1× als defekt melden
          </button>
        )}
      </form>

      {defekte.length > 0 && (
        <>
          <h3>Defekt-Meldungen</h3>
          <div className="card">
            {defekte.map((x) => (
              <div className="cm" key={x.id}>
                <div className="grow">
                  <b>{x.gemeldetVon ? (x.gemeldetVon === ich.id ? 'Du' : personName(d, x.gemeldetVon)) : 'Unbekannt'}</b>{' '}
                  <span className="meta" style={{ display: 'inline' }}>
                    {datumKurz(x.gemeldetAm)}
                  </span>
                  {x.repariertAm && <span className="chip grn" style={{ marginLeft: 6 }}>repariert {datumKurz(x.repariertAm)}</span>}
                  {x.beschreibung && <p>{x.beschreibung}</p>}
                  {x.fotoPfad && <Foto pfad={x.fotoPfad} />}
                </div>
                {!x.repariertAm && (
                  <button className="btn sm ghost" onClick={() => void repariert(x)}>
                    Repariert
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="form" style={{ padding: '12px 0 0' }}>
        {teil &&
          (ich.istTechnik ? (
            loeschen ? (
              <div className="bestaetigen">
                {teil.name} wirklich löschen? Auch Defekt-Meldungen und Verplanungen dieses Teils sind dann weg.
                <div className="act2" style={{ marginTop: 8, marginBottom: 0 }}>
                  <button className="btn no sm" disabled={laeuft} onClick={() => void weg()}>
                    Ja, löschen
                  </button>
                  <button className="btn ghost sm" onClick={() => setLoeschen(false)}>
                    Abbrechen
                  </button>
                </div>
              </div>
            ) : (
              <button className="btn no" onClick={() => setLoeschen(true)}>
                Teil löschen
              </button>
            )
          ) : (
            <p className="meta" style={{ margin: 0 }}>
              Löschen kann nur die Technik.
            </p>
          ))}
        <button className="btn ghost" onClick={schliessen}>
          Schließen
        </button>
      </div>
    </Sheet>
  )
}

function DefektSheet({ teil, b, schliessen, fertig }: { teil: Teil | null; b: Bestand; schliessen: () => void; fertig: (text: string) => Promise<void> }) {
  const [foto, setFoto] = useState<Blob | null>(null)
  const [vorschau, setVorschau] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    setFoto(null)
    setVorschau(null)
    setText('')
    setFehler('')
  }, [teil?.id])
  useEffect(() => () => void (vorschau && URL.revokeObjectURL(vorschau)), [vorschau])

  const fotoGewaehlt = async (datei: File | undefined) => {
    if (!datei) return
    setFehler('')
    try {
      const klein = await fotoVerkleinern(datei)
      setFoto(klein)
      setVorschau(URL.createObjectURL(klein))
    } catch {
      setFehler('Das Foto ließ sich nicht öffnen. Bitte ein anderes probieren.')
    }
  }

  const melden = async (e: FormEvent) => {
    e.preventDefault()
    if (!teil) return
    if (!text.trim() && !foto) return setFehler('Bitte kurz beschreiben oder ein Foto machen.')
    setLaeuft(true)
    let pfad: string | null = null
    if (foto) {
      pfad = `defekte/${crypto.randomUUID()}.jpg`
      const { error } = await supabase.storage.from('fotos').upload(pfad, foto, { contentType: 'image/jpeg' })
      if (error) {
        setLaeuft(false)
        return setFehler('Das Foto konnte nicht hochgeladen werden. Bitte nochmal versuchen.')
      }
    }
    const { error } = await supabase.from('defekte').insert({ teil_id: teil.id, beschreibung: text.trim() || null, foto_pfad: pfad })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(`1× ${teil.name} als defekt gemeldet. Die Technik sieht Foto und Beschreibung.`)
  }

  const bereit = teil ? teil.anzahl - offeneDefekte(b, teil.id) : 0
  return (
    <Sheet titel="Defekt melden" offen={!!teil} schliessen={schliessen}>
      {teil && (
        <p className="meta" style={{ display: 'block' }}>
          {teil.name} · {bereit} von {teil.anzahl} einsatzbereit
        </p>
      )}
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={melden} noValidate>
        <label className="btn ghost" style={{ display: 'flex', fontWeight: 700 }}>
          {foto ? 'Anderes Foto wählen' : 'Foto aufnehmen oder auswählen'}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => void fotoGewaehlt(e.target.files?.[0])} />
        </label>
        {vorschau && <img className="foto" src={vorschau} alt="Vorschau vom Foto" />}
        {foto && (
          <p className="meta" style={{ margin: 0 }}>
            Verkleinert auf {Math.round(foto.size / 1000)} KB
          </p>
        )}
        <label>
          Was ist kaputt?
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="z. B. Kabel am Stecker abgeknickt, Wackelkontakt" />
        </label>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn no" disabled={laeuft}>
          {laeuft ? 'Wird gemeldet …' : '1× als defekt melden'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

/** Inventur: „Stimmt nicht“ – wie viele wurden gefunden, und warum fehlt etwas? */
function AbweichungSheet({
  teil,
  inventurId,
  schliessen,
  fertig,
}: {
  teil: Teil | null
  inventurId: string
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [gefunden, setGefunden] = useState('')
  const [grund, setGrund] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    setGefunden(teil ? String(Math.max(teil.anzahl - 1, 0)) : '')
    setGrund('')
    setFehler('')
  }, [teil?.id, teil?.anzahl])

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!teil) return
    const n = Number(gefunden)
    if (!/^\d+$/.test(gefunden.trim()) || n >= teil.anzahl) return setFehler(`Bitte eine Zahl von 0 bis ${teil.anzahl - 1} eingeben. Sind alle da, nimm „Passt“.`)
    setLaeuft(true)
    const { error } = await supabase
      .from('inventur_pruefungen')
      .insert({ inventur_id: inventurId, teil_id: teil.id, gefunden: n, grund: grund.trim() || null })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(`${teil.name}: ${n} von ${teil.anzahl} gefunden. Zählt erst beim Abschließen der Inventur.`)
  }

  return (
    <Sheet titel="Stimmt nicht" offen={!!teil} schliessen={schliessen}>
      {teil && (
        <p className="meta" style={{ display: 'block' }}>
          {teil.name} · laut Bestand {teil.anzahl} Stück
        </p>
      )}
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
        <label>
          Wie viele hast du gefunden?
          <input inputMode="numeric" value={gefunden} onChange={(e) => setGefunden(e.target.value)} />
        </label>
        <label>
          Grund (freiwillig)
          <textarea rows={2} value={grund} onChange={(e) => setGrund(e.target.value)} maxLength={500} placeholder="z. B. seit dem Gemeindefest verliehen, nicht auffindbar" />
        </label>
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          Fehlende Stücke bleiben in bestehenden Planungen drin, sind für neue aber nicht mehr frei. Wer eine kommende Veranstaltung
          mit diesem Teil betreut, bekommt nach dem Abschließen eine Nachricht. Taucht etwas wieder auf: „Gefunden“ antippen.
        </p>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : 'Speichern'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
