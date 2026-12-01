// Etappe 5b-1: Technik-Bestand – Teile und Cases, Defekte mit Foto, Inventur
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

const FILTER = ['Alle', 'Cases', ...KATEGORIEN, 'Defekt'] as const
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
  const inv = b.inventur
  const h = heute()

  const liste = useMemo(() => {
    const q = suche.trim().toLowerCase()
    return b.teile.filter(
      (t) =>
        (filter === 'Alle' || (filter === 'Cases' ? t.istCase : filter === 'Defekt' ? offeneDefekte(b, t.id) > 0 : t.kategorie === filter)) &&
        (!q || `${t.name} ${t.inhalt ?? ''} ${t.lagerort ?? ''} ${t.inventarnummern ?? ''}`.toLowerCase().includes(q) || inventarTreffer(t.inventarnummern, q)),
    )
  }, [b, suche, filter])

  const ausfuehren = async (aktion: () => PromiseLike<{ error: { code?: string; message?: string } | null }>, ok: string) => {
    setLaeuft(true)
    const { error } = await aktion()
    setLaeuft(false)
    await geaendert(error ? fehlerText(error) : ok)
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
            Gestartet {datumKurz(inv.gestartetAm)} · Teile abhaken, wenn sie da und in Ordnung sind. Alle aus der Technik können mithelfen.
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
                onClick={() =>
                  void ausfuehren(
                    () => supabase.from('inventuren').update({ abgeschlossen_am: new Date().toISOString(), abgeschlossen_von: ich.id }).eq('id', inv.id),
                    `Inventur abgeschlossen: ${inv.geprueft.size} von ${b.teile.length} geprüft.${inv.geprueft.size < b.teile.length ? ' Die übrigen behalten ihr altes Prüfdatum.' : ''}`,
                  )
                }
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
          {ich.istLeitung && (
            <button className="btn ghost" style={{ gridColumn: '1 / -1' }} onClick={() => setImportieren(true)}>
              Aus Tabelle importieren (CSV)
            </button>
          )}
        </div>
      )}

      <input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen, z. B. Mikro, XLR oder Inventarnummer" aria-label="Technik suchen" style={{ marginBottom: 10 }} />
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
          return (
            <div className="row" key={t.id}>
              <button className="tbtn" onClick={() => setTeilId(t.id)}>
                <span className="t">{t.name}</span>
                {t.inhalt && <span className="meta">Inhalt: {t.inhalt}</span>}
                {t.inventarnummern && <span className="meta">Inv.-Nr. {t.inventarnummern}</span>}
                <span className="meta">
                  <span>
                    {t.anzahl} Stück{t.lagerort ? ` · ${t.lagerort}` : ''}
                  </span>
                  {t.istCase && <span className="chip">Case</span>}
                  {kaputt > 0 && <span className="chip red">{kaputt >= t.anzahl ? 'defekt' : `${kaputt} defekt`}</span>}
                  {n && (
                    <span className="chip">
                      {datumKurz(n.datum)}: {n.anzahl}× verplant
                    </span>
                  )}
                  {t.geprueftAm && <span>geprüft {datumMitJahr(t.geprueftAm)}</span>}
                </span>
              </button>
              {inv ? (
                <div className="tog">
                  <button
                    className={geprueft ? 'on' : ''}
                    aria-pressed={!!geprueft}
                    disabled={laeuft}
                    onClick={() =>
                      void ausfuehren(
                        () =>
                          geprueft
                            ? supabase.from('inventur_pruefungen').delete().eq('inventur_id', inv.id).eq('teil_id', t.id)
                            : supabase.from('inventur_pruefungen').insert({ inventur_id: inv.id, teil_id: t.id }),
                        '',
                      )
                    }
                  >
                    {geprueft ? 'Geprüft' : 'Prüfen'}
                  </button>
                </div>
              ) : (
                <div className="tog" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  {kaputt < t.anzahl && <button onClick={() => setDefektFuer(t.id)}>Defekt melden</button>}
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
      {ich.istLeitung && (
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

/** Steckt eine gesuchte Nummer in einem Bereich wie „64002–64030“? */
function inventarTreffer(nummern: string | null, q: string) {
  if (!nummern || !/^\d+$/.test(q)) return false
  const n = Number(q)
  return [...nummern.matchAll(/(\d+)\s*[–-]\s*(\d+)/g)].some((m) => Number(m[1]) <= n && n <= Number(m[2]))
}

/** Bild aus dem privaten Speicher (Defekt-Foto, Unterschrift): kurzlebiger Link, nur für Technik und Leitung */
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
  const [f, setF] = useState({ name: '', kategorie: 'Ton' as Kategorie, anzahl: '1', lagerort: '', istCase: false, inhalt: '', notiz: '', inventarnummern: '' })
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [loeschen, setLoeschen] = useState(false)

  useEffect(() => {
    if (!offen) return
    setF(
      teil
        ? { name: teil.name, kategorie: teil.kategorie, anzahl: String(teil.anzahl), lagerort: teil.lagerort ?? '', istCase: teil.istCase, inhalt: teil.inhalt ?? '', notiz: teil.notiz ?? '', inventarnummern: teil.inventarnummern ?? '' }
        : { name: '', kategorie: 'Ton', anzahl: '1', lagerort: '', istCase: false, inhalt: '', notiz: '', inventarnummern: '' },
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
      lagerort: f.lagerort.trim() || null,
      ist_case: f.istCase,
      inhalt: f.inhalt.trim() || null,
      notiz: f.notiz.trim() || null,
      inventarnummern: f.inventarnummern.trim() || null,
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
          Lagerort
          <input value={f.lagerort} onChange={(e) => setF({ ...f, lagerort: e.target.value })} placeholder="z. B. Technikraum, Regal A" maxLength={120} />
        </label>
        <label className="cb">
          <input type="checkbox" checked={f.istCase} onChange={(e) => setF({ ...f, istCase: e.target.checked })} /> Ist ein vorgepacktes Case
        </label>
        {f.istCase && (
          <label>
            Inhalt des Case
            <input value={f.inhalt} onChange={(e) => setF({ ...f, inhalt: e.target.value })} placeholder="z. B. XLR 10 m ×10, Strom ×6" maxLength={1000} />
          </label>
        )}
        <label>
          Inventarnummern
          <input value={f.inventarnummern} onChange={(e) => setF({ ...f, inventarnummern: e.target.value })} placeholder="z. B. 60001–60005" maxLength={1000} />
        </label>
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
          (ich.istLeitung ? (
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
              Löschen kann nur die Leitung.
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
