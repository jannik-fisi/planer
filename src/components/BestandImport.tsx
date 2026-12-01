// Bestand aus einer Tabelle (CSV) übernehmen – nur Leitung, mit Vorschau.
// Die Datei wird nur im Browser gelesen; gespeichert werden nur die Positionen, die man anhakt.
import { useEffect, useState } from 'react'
import { Sheet } from './Bausteine'
import { supabase } from '../lib/supabase'
import { bestandAusCsv, textAusBytes, type ImportErgebnis, type ImportPosition } from '../lib/bestandImport'
import { KATEGORIEN, fehlerText, type Bestand, type Kategorie } from '../lib/daten'

type Zeile = ImportPosition & { an: boolean; gibtEs: boolean }

export function ImportSheet({
  offen,
  b,
  schliessen,
  fertig,
}: {
  offen: boolean
  b: Bestand
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [datei, setDatei] = useState('')
  const [ergebnis, setErgebnis] = useState<ImportErgebnis | null>(null)
  const [zeilen, setZeilen] = useState<Zeile[]>([])
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setDatei('')
    setErgebnis(null)
    setZeilen([])
    setFehler('')
  }, [offen])

  const lesen = async (f: File | undefined) => {
    if (!f) return
    setFehler('')
    if (f.size > 2_000_000) return setFehler('Die Datei ist zu groß (höchstens 2 MB).')
    if (/\.(xlsx?|ods|numbers)$/i.test(f.name)) return setFehler('Bitte die Tabelle zuerst als CSV speichern (Datei → Speichern unter / Herunterladen → CSV).')
    const e = bestandAusCsv(textAusBytes(await f.arrayBuffer()))
    const vorhanden = new Set(b.teile.map((t) => t.name.trim().toLowerCase()))
    setDatei(f.name)
    setErgebnis(e)
    setZeilen(e.positionen.map((p) => ({ ...p, gibtEs: vorhanden.has(p.name.toLowerCase()), an: !vorhanden.has(p.name.toLowerCase()) })))
  }

  const aendern = (i: number, werte: Partial<Zeile>) => setZeilen(zeilen.map((z, k) => (k === i ? { ...z, ...werte } : z)))
  const gewaehlt = zeilen.filter((z) => z.an)
  const stueck = gewaehlt.reduce((n, z) => n + z.anzahl, 0)

  const importieren = async () => {
    if (!gewaehlt.length) return setFehler('Bitte mindestens eine Position anhaken.')
    if (gewaehlt.some((z) => !z.name.trim())) return setFehler('Jede Position braucht einen Namen.')
    setLaeuft(true)
    const { error } = await supabase.from('teile').insert(
      gewaehlt.map((z) => ({
        name: z.name.trim(),
        kategorie: z.kategorie,
        anzahl: z.anzahl,
        lagerort: z.lagerort,
        inventarnummern: z.inventarnummern,
        notiz: z.seriennummern ? `Seriennummern: ${z.seriennummern}`.slice(0, 1000) : null,
      })),
    )
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(`${gewaehlt.length} Positionen mit zusammen ${stueck} Stück sind jetzt im Bestand.`)
  }

  const hinweisAnzahl = zeilen.filter((z) => z.hinweise.length).length

  return (
    <Sheet titel="Bestand aus Tabelle" offen={offen} schliessen={schliessen}>
      {!ergebnis ? (
        <>
          <p className="meta" style={{ display: 'block' }}>
            So geht's: Die Bestandstabelle in Excel oder Google Tabellen öffnen und als <b>CSV</b> speichern bzw. herunterladen. Dann hier
            auswählen. Du siehst erst eine Vorschau, gespeichert wird nichts, bevor du „Importieren“ tippst.
          </p>
          <p className="meta" style={{ display: 'block' }}>
            Die Tabelle braucht eine Kopfzeile mit z. B. „Anzahl“, „Inventarnr.“ und „Lagerort“, der Name steht in der ersten Spalte.
            Zeilen wie „XLR:“ gelten als Überschrift („1m“ darunter wird „XLR 1m“). Gleiche Namen werden zu einer Position mit Anzahl
            zusammengefasst, die Inventarnummern bleiben dabei.
          </p>
          <label className="btn wide" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}>
            CSV-Datei auswählen
            <input type="file" accept=".csv,text/csv,text/plain,.xlsx,.xls,.ods" hidden onChange={(e) => void lesen(e.target.files?.[0])} />
          </label>
        </>
      ) : (
        <>
          <p className="meta" style={{ display: 'block' }}>
            <b>{datei}</b>: {zeilen.length} Positionen mit zusammen {ergebnis.stueck} Stück.
            {hinweisAnzahl > 0 && ` Bei ${hinweisAnzahl} ${hinweisAnzahl === 1 ? 'Position gibt' : 'Positionen gibt'} es Hinweise (orange) – bitte kurz prüfen.`}
            {zeilen.some((z) => z.gibtEs) && ' Was es mit gleichem Namen schon gibt, ist nicht angehakt.'}
          </p>
          {ergebnis.hinweise.map((h) => (
            <p className="fehler" key={h}>
              {h}
            </p>
          ))}
          <div className="act2" style={{ marginTop: 0 }}>
            <button className="btn ghost sm" onClick={() => setZeilen(zeilen.map((z) => ({ ...z, an: true })))}>
              Alle anhaken
            </button>
            <button className="btn ghost sm" onClick={() => setZeilen(zeilen.map((z) => ({ ...z, an: false })))}>
              Keine
            </button>
          </div>
          <div className="card import-liste">
            {zeilen.map((z, i) => (
              <div className={`import-zeile${z.an ? '' : ' aus'}`} key={i}>
                <label className="cb">
                  <input type="checkbox" checked={z.an} onChange={(e) => aendern(i, { an: e.target.checked })} aria-label={`${z.name} importieren`} />
                  <b>{z.anzahl}×</b>
                </label>
                <input value={z.name} maxLength={120} aria-label="Name" onChange={(e) => aendern(i, { name: e.target.value })} />
                <select value={z.kategorie} aria-label="Kategorie" onChange={(e) => aendern(i, { kategorie: e.target.value as Kategorie })}>
                  {KATEGORIEN.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <div className="meta voll">
                  <span>{z.lagerort ?? 'ohne Lagerort'}</span>
                  {z.inventarnummern && <span>Inv.-Nr. {z.inventarnummern}</span>}
                  {z.gibtEs && <span className="chip org">gibt es schon</span>}
                </div>
                {z.hinweise.map((h) => (
                  <div className="meta voll import-hinweis" key={h}>
                    {h}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {fehler && (
            <p className="fehler" role="alert">
              {fehler}
            </p>
          )}
          <div className="form" style={{ padding: '12px 0 0' }}>
            <button className="btn" disabled={laeuft || !gewaehlt.length} onClick={() => void importieren()}>
              {laeuft ? 'Wird importiert …' : `${gewaehlt.length} Positionen (${stueck} Stück) importieren`}
            </button>
            <button className="btn ghost" onClick={() => setErgebnis(null)}>
              Andere Datei wählen
            </button>
          </div>
        </>
      )}
      {!ergebnis && fehler && (
        <p className="fehler" role="alert">
          {fehler}
        </p>
      )}
      <div className="form" style={{ padding: '8px 0 0' }}>
        <button className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </div>
    </Sheet>
  )
}
