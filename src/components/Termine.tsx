// Termine vor der Veranstaltung: Proben, Planungstreffen … (Wunsch aus dem Test, 01.12.)
// Der Zeitplan gilt nur für den Tag selbst; Termine liegen an anderen Tagen. Leute tragen sich ein
// („Ich bin dabei“), Gäste für ihre Gemeinde. Eingetragene werden am Vortag und am Morgen erinnert.
import { useEffect, useState, type FormEvent, type ReactElement } from 'react'
import { Avatar, Sheet } from './Bausteine'
import { useKalender, type KalenderEintrag } from './Kalender'
import { personName, type Ergebnis } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import { datumKurzJahr, fehlerText, heute, plusTage, tageBis, tagUndMonat, type Daten, type Termin, type Veranstaltung } from '../lib/daten'

/** „Do., 10. Dez. · 19:00 Uhr“ */
export const terminWann = (t: Termin) => `${datumKurzJahr(t.datum)}${t.uhrzeit ? ` · ${t.uhrzeit} Uhr` : ''}`

/** Wer ist dabei, als Namen */
export const dabeiNamen = (d: Daten, t: Termin) => [
  ...t.personen.map((p) => personName(d, p)),
  ...t.gemeinden.map((g) => d.gemeinden.get(g) ?? 'Gemeinde'),
]

/** Termin als Eintrag für den Handy-Kalender */
const terminEintrag = (t: Termin, d: Daten): KalenderEintrag => {
  const v = d.veranstaltungen.find((x) => x.id === t.veranstaltungId)
  return {
    uid: `termin-${t.id}`,
    titel: v ? `${t.titel} · ${v.titel}` : t.titel,
    datum: t.datum,
    von: t.uhrzeit,
    ort: t.ort,
    text: t.notiz,
    pfad: `veranstaltungen/${t.veranstaltungId}`,
  }
}

const VORSCHLAEGE = ['Planungstreffen', 'Probe', 'Bandprobe', 'Generalprobe', 'Technik-Check']

// ---------------------------------------------------------------------------
// Eine Zeile (für Mitglieder und Gäste)
// ---------------------------------------------------------------------------

function TerminZeile({
  t,
  d,
  dabei,
  knopf,
  bearbeiten,
}: {
  t: Termin
  d: Daten
  dabei: boolean
  knopf: { text: string; aus: string; umschalten: () => void } | null
  bearbeiten?: () => void
}) {
  const tm = tagUndMonat(t.datum)
  const namen = dabeiNamen(d, t)
  const ids = [...t.personen.map((p) => ({ id: p, name: personName(d, p) })), ...t.gemeinden.map((g) => ({ id: g, name: d.gemeinden.get(g) ?? 'G' }))]
  const bald = tageBis(t.datum)
  const kal = useKalender(bald >= 0 ? terminEintrag(t, d) : null, true)
  const inhalt = (
    <>
      <span className="t">{t.titel}</span>
      <span className="meta">
        <span className={`chip ${bald >= 0 && bald <= 1 ? 'org' : ''}`}>{bald === 0 ? 'heute' : bald === 1 ? 'morgen' : terminWann(t)}</span>
        {bald >= 0 && bald <= 1 && t.uhrzeit && <span>{t.uhrzeit} Uhr</span>}
        {t.ort && <span>{t.ort}</span>}
      </span>
      {t.notiz && <span className="meta termin-notiz">{t.notiz}</span>}
      <span className="meta">
        {namen.length ? (
          <>
            <span className="avs" aria-hidden="true">
              {ids.slice(0, 6).map((x) => (
                <Avatar key={x.id} id={x.id} name={x.name} />
              ))}
            </span>
            <span>
              {namen.length === 1 ? `${namen[0]} ist dabei` : `${namen.length} dabei: ${namen.join(', ')}`}
            </span>
          </>
        ) : (
          <span>Noch niemand eingetragen</span>
        )}
      </span>
    </>
  )
  return (
    <>
    <div className={`row termin${bald < 0 ? ' done' : ''}`}>
      <span className="datum-box klein" aria-hidden="true">
        <b>{tm.tag}</b>
        {tm.monat}
      </span>
      {bearbeiten ? (
        <button className="tbtn" onClick={bearbeiten} aria-label={`${t.titel} bearbeiten`}>
          {inhalt}
        </button>
      ) : (
        <div className="grow">{inhalt}</div>
      )}
      <span className="termin-knoepfe">
        {knopf && (
          <button className={`btn sm${dabei ? ' ghost' : ''}`} aria-pressed={dabei} onClick={knopf.umschalten}>
            {dabei ? knopf.aus : knopf.text}
          </button>
        )}
        {kal.knopf}
      </span>
    </div>
    {kal.feld && <div className="termin-kal">{kal.feld}</div>}
    </>
  )
}

/** Kommende Termine offen, vergangene eingeklappt */
function TerminListe({ liste, zeile }: { liste: Termin[]; zeile: (t: Termin) => ReactElement }) {
  const h = heute()
  const kommend = liste.filter((t) => t.datum >= h)
  const vorbei = liste.filter((t) => t.datum < h)
  return (
    <>
      {kommend.map(zeile)}
      {vorbei.length > 0 && (
        <details className="termine-vorbei">
          <summary>
            {vorbei.length} {vorbei.length === 1 ? 'vergangener Termin' : 'vergangene Termine'}
          </summary>
          {vorbei.map(zeile)}
        </details>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Karte in der Veranstaltung (Mitglieder)
// ---------------------------------------------------------------------------

export function TermineKarte({
  v,
  d,
  ichId,
  darf,
  ausfuehren,
  geaendert,
}: {
  v: Veranstaltung
  d: Daten
  ichId: string
  darf: boolean
  ausfuehren: (p: Promise<Ergebnis>) => void
  geaendert: (text: string) => Promise<void>
}) {
  const [sheet, setSheet] = useState<Termin | 'neu' | null>(null)
  const liste = d.termine.filter((t) => t.veranstaltungId === v.id)
  if (!liste.length && !darf) return null

  const umschalten = async (t: Termin): Promise<Ergebnis> => {
    const dabei = t.personen.includes(ichId)
    const { error } = dabei
      ? await supabase.from('termin_teilnahmen').delete().eq('termin_id', t.id).eq('person_id', ichId)
      : await supabase.from('termin_teilnahmen').insert({ termin_id: t.id })
    if (error) return { ok: false, text: fehlerText(error) }
    if (dabei) return { ok: true, text: 'Ausgetragen.' }
    return {
      ok: true,
      text: tageBis(t.datum) >= 1 ? 'Eingetragen. Am Nachmittag vorher kommt eine Erinnerung (wenn Erinnerungen an sind).' : 'Eingetragen. Danke!',
    }
  }

  return (
    <div className="card note">
      <div className="tbar">
        <b>Termine vorher</b>
        {darf && (
          <button className="btn sm ghost" onClick={() => setSheet('neu')}>
            + Termin
          </button>
        )}
      </div>
      {liste.length ? (
        <div className="termine">
          <TerminListe
            liste={liste}
            zeile={(t) => (
              <TerminZeile
                key={t.id}
                t={t}
                d={d}
                dabei={t.personen.includes(ichId)}
                knopf={t.datum >= heute() ? { text: 'Ich bin dabei', aus: 'Austragen', umschalten: () => ausfuehren(umschalten(t)) } : null}
                bearbeiten={darf ? () => setSheet(t) : undefined}
              />
            )}
          />
        </div>
      ) : (
        <p className="meta" style={{ display: 'block', margin: '6px 0 0' }}>
          Proben oder Planungstreffen vor dem Tag? Trag sie hier ein. Dann können sich alle eintragen und werden vorher erinnert.
        </p>
      )}
      <TerminSheet
        offen={sheet !== null}
        termin={sheet === 'neu' ? null : sheet}
        v={v}
        schliessen={() => setSheet(null)}
        fertig={async (text) => {
          setSheet(null)
          await geaendert(text)
        }}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Karte für Gäste: „Wir sind dabei“ für die eigene Gemeinde
// ---------------------------------------------------------------------------

export function GastTermineKarte({
  v,
  d,
  gemeindeId,
  ausfuehren,
}: {
  v: Veranstaltung
  d: Daten
  gemeindeId: string
  ausfuehren: (p: PromiseLike<{ error: { code?: string; message?: string } | null }>, ok: string) => void
}) {
  const liste = d.termine.filter((t) => t.veranstaltungId === v.id)
  if (!liste.length) return null
  return (
    <div className="card note">
      <b>Termine vorher</b>
      <div className="termine">
        <TerminListe
          liste={liste}
          zeile={(t) => {
            const dabei = t.gemeinden.includes(gemeindeId)
            return (
              <TerminZeile
                key={t.id}
                t={t}
                d={d}
                dabei={dabei}
                knopf={
                  t.datum >= heute()
                    ? {
                        text: 'Wir sind dabei',
                        aus: 'Austragen',
                        umschalten: () =>
                          ausfuehren(
                            dabei
                              ? supabase.from('termin_teilnahmen').delete().eq('termin_id', t.id).eq('gemeinde_id', gemeindeId)
                              : supabase.from('termin_teilnahmen').insert({ termin_id: t.id }),
                            dabei ? 'Ausgetragen.' : 'Eingetragen. Die JuKi sieht, dass ihr dabei seid.',
                          ),
                      }
                    : null
                }
              />
            )
          }}
        />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Termin anlegen / bearbeiten
// ---------------------------------------------------------------------------

function TerminSheet({
  offen,
  termin,
  v,
  schliessen,
  fertig,
}: {
  offen: boolean
  termin: Termin | null
  v: Veranstaltung
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [f, setF] = useState({ titel: '', datum: '', uhrzeit: '', ort: '', notiz: '' })
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [loeschen, setLoeschen] = useState(false)

  useEffect(() => {
    if (!offen) return
    if (termin) {
      setF({ titel: termin.titel, datum: termin.datum, uhrzeit: termin.uhrzeit ?? '', ort: termin.ort ?? '', notiz: termin.notiz ?? '' })
    } else {
      // Vorschlag: eine Woche vor der Veranstaltung (aber nicht in der Vergangenheit)
      const vorschlag = plusTage(v.datum, -7)
      setF({ titel: '', datum: vorschlag >= heute() ? vorschlag : heute(), uhrzeit: '18:00', ort: v.ort, notiz: '' })
    }
    setFehler('')
    setLoeschen(false)
  }, [offen, termin?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.titel.trim()) return setFehler('Wofür ist der Termin? z. B. Bandprobe')
    if (!f.datum) return setFehler('Bitte ein Datum eintragen.')
    const werte = {
      titel: f.titel.trim(),
      datum: f.datum,
      uhrzeit: f.uhrzeit || null,
      ort: f.ort.trim() || null,
      notiz: f.notiz.trim() || null,
    }
    setLaeuft(true)
    const { error } = termin
      ? await supabase.from('termine').update(werte).eq('id', termin.id)
      : await supabase.from('termine').insert({ ...werte, veranstaltung_id: v.id })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(termin ? 'Termin gespeichert.' : `${werte.titel} eingetragen. Jetzt können sich alle dafür eintragen.`)
  }

  const weg = async () => {
    if (!termin) return
    setLaeuft(true)
    const { error } = await supabase.from('termine').delete().eq('id', termin.id)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(`${termin.titel} gelöscht.`)
  }

  const nachVeranstaltung = f.datum && f.datum > v.datum

  return (
    <Sheet titel={termin ? 'Termin bearbeiten' : 'Neuer Termin'} offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Für Treffen an anderen Tagen als „{v.titel}“. Wer sich einträgt, wird am Nachmittag vorher und am Morgen erinnert.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
        <label>
          Wofür?
          <input value={f.titel} onChange={(e) => setF({ ...f, titel: e.target.value })} placeholder="z. B. Bandprobe" maxLength={80} />
        </label>
        <div className="chips" role="group" aria-label="Vorschläge">
          {VORSCHLAEGE.map((x) => (
            <button type="button" key={x} className={f.titel === x ? 'on' : ''} onClick={() => setF({ ...f, titel: x })}>
              {x}
            </button>
          ))}
        </div>
        <div className="two">
          <label>
            Datum
            <input type="date" value={f.datum} onChange={(e) => setF({ ...f, datum: e.target.value })} />
          </label>
          <label>
            Uhrzeit
            <input type="time" value={f.uhrzeit} onChange={(e) => setF({ ...f, uhrzeit: e.target.value })} />
          </label>
        </div>
        {nachVeranstaltung && (
          <p className="meta" style={{ margin: 0 }}>
            Hinweis: Der Termin liegt nach der Veranstaltung (z. B. Nachbesprechung). Das geht auch.
          </p>
        )}
        <label>
          Ort
          <input value={f.ort} onChange={(e) => setF({ ...f, ort: e.target.value })} placeholder="z. B. Jugendraum" maxLength={120} />
        </label>
        <label>
          Notiz
          <textarea rows={2} value={f.notiz} onChange={(e) => setF({ ...f, notiz: e.target.value })} placeholder="z. B. Bitte Noten mitbringen" maxLength={1000} />
        </label>
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : termin ? 'Speichern' : 'Termin eintragen'}
        </button>
        {termin &&
          (loeschen ? (
            <div className="bestaetigen">
              „{termin.titel}“ am {terminWann(termin)} löschen? Wer eingetragen war, sieht den Termin dann nicht mehr.
              <div className="act2" style={{ marginTop: 8, marginBottom: 0 }}>
                <button type="button" className="btn no sm" disabled={laeuft} onClick={() => void weg()}>
                  Ja, löschen
                </button>
                <button type="button" className="btn ghost sm" onClick={() => setLoeschen(false)}>
                  Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn no" onClick={() => setLoeschen(true)}>
              Termin löschen
            </button>
          ))}
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
