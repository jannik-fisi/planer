// Technik-Bestand aus einer Tabelle (CSV) übernehmen – mit Vorschau, bevor etwas gespeichert wird.
//
// Gedacht für den Export aus der bisherigen Tabelle (Excel/Google Tabellen → „Speichern unter → CSV“):
//   • eine Kopfzeile mit z. B. „Anzahl“, „Seriennummer“, „Inventarnr.“, „Lagerort“ (Name in der ersten Spalte)
//   • Abschnitts-Zeilen wie „XLR:“ oder „Schuko 1,5mm:“ (nur die erste Spalte gefüllt)
//   • pro Stück eine Zeile mit eigener Inventarnummer – oder eine Zeile mit der Anzahl
// Gleiche Bezeichnungen werden zu einer Position mit Anzahl zusammengefasst (z. B. „XLR 10m“, 30 Stück),
// denn die App plant Technik pro Position und Tag. Die Inventarnummern bleiben an der Position erhalten.
//
// Keine Abhängigkeit zur App, damit sich das Lesen ohne Browser prüfen lässt.

export type ImportKategorie = 'Ton' | 'Licht' | 'Video' | 'Kabel' | 'Sonstiges'

export type ImportPosition = {
  /** Vorschlag für den Namen, z. B. „XLR 10m“ */
  name: string
  kategorie: ImportKategorie
  anzahl: number
  lagerort: string | null
  /** „60001–60005“ bzw. „63001, 64002–64030“ */
  inventarnummern: string | null
  seriennummern: string | null
  /** Zeilennummern in der Datei (für Hinweise) */
  zeilen: number[]
  hinweise: string[]
}

export type ImportErgebnis = {
  positionen: ImportPosition[]
  /** Hinweise zur ganzen Datei */
  hinweise: string[]
  stueck: number
}

/** CSV lesen: Trennzeichen (; , oder Tab) wird erkannt, Anführungszeichen werden beachtet */
export function csvZeilen(text: string): string[][] {
  const roh = text.replace(/^﻿/, '')
  const ersteZeile = roh.split(/\r?\n/).find((z) => z.trim()) ?? ''
  const zaehlen = (z: string) => (ersteZeile.split(z).length - 1)
  const trenner = [';', '\t', ','].sort((a, b) => zaehlen(b) - zaehlen(a))[0]
  const zeilen: string[][] = []
  let feld = ''
  let zeile: string[] = []
  let inZitat = false
  for (let i = 0; i < roh.length; i++) {
    const z = roh[i]
    if (inZitat) {
      if (z === '"' && roh[i + 1] === '"') {
        feld += '"'
        i++
      } else if (z === '"') inZitat = false
      else feld += z
    } else if (z === '"') inZitat = true
    else if (z === trenner) {
      zeile.push(feld)
      feld = ''
    } else if (z === '\n' || z === '\r') {
      if (z === '\r' && roh[i + 1] === '\n') i++
      zeile.push(feld)
      zeilen.push(zeile)
      zeile = []
      feld = ''
    } else feld += z
  }
  if (feld || zeile.length) {
    zeile.push(feld)
    zeilen.push(zeile)
  }
  return zeilen.map((r) => r.map((x) => x.trim()))
}

/** Datei als Text lesen: zuerst UTF-8, sonst Windows-Zeichensatz (ältere Excel-Exporte) */
export function textAusBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

const SPALTEN = {
  name: /^(bezeichnung|name|artikel|ger(ä|ae)t|teil|was)\b/i,
  anzahl: /^(anzahl|menge|stück|stueck|stk)/i,
  serie: /^serien/i,
  inventar: /^inv/i,
  lagerort: /^(lagerort|lager|ort|standort)/i,
  kategorie: /^(kategorie|bereich|art)\b/i,
}

/** Kategorie aus Abschnitt und Name raten (lässt sich in der Vorschau ändern) */
export function kategorieRaten(text: string): ImportKategorie {
  const t = text.toLowerCase()
  if (/xlr|dmx|klinke|kabel|schuko|verteiler|strom|s-link|trommel|cee|hdmi|vga|usb|adapter|mehrfach/.test(t)) return 'Kabel'
  if (/beamer|leinwand|kamera|video|monitor|fernseh|tv\b/.test(t)) return 'Video'
  if (/licht|moving|scheinwerfer|\bpar\b|led|nebel|hazer|strahler|fluter|spot/.test(t)) return 'Licht'
  if (/mikro|mic|mischpult|pult|box|lautsprecher|di-box|funk|headset|in-ear|subwoofer|verstärker/.test(t)) return 'Ton'
  return 'Sonstiges'
}

const ALLGEMEIN = /^(sonstige|sonstiges|weitere|diverses|rest)$/i

/** Nummern zusammenfassen: 60001, 60002, 60003 → „60001–60003“ */
export function nummernText(nummern: string[]): { text: string; fortlaufend: boolean } {
  const zahlen = nummern.filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b)
  const andere = nummern.filter((n) => !/^\d+$/.test(n))
  const teile: string[] = []
  let start = zahlen[0]
  let vorher = zahlen[0]
  for (let i = 1; i <= zahlen.length; i++) {
    const n = zahlen[i]
    if (n === vorher + 1) {
      vorher = n
      continue
    }
    if (start !== undefined) teile.push(start === vorher ? String(start) : `${start}–${vorher}`)
    start = n
    vorher = n
  }
  return { text: [...teile, ...andere].join(', '), fortlaufend: teile.length <= 1 && andere.length === 0 }
}

export function bestandAusCsv(text: string): ImportErgebnis {
  const zeilen = csvZeilen(text)
  const hinweise: string[] = []

  // Kopfzeile suchen: die erste Zeile mit einer bekannten Spalte (Anzahl, Inventarnr., Lagerort …)
  const kopfIndex = zeilen.findIndex((z) => z.some((x) => SPALTEN.anzahl.test(x) || SPALTEN.inventar.test(x) || SPALTEN.lagerort.test(x)))
  if (kopfIndex < 0) {
    return {
      positionen: [],
      hinweise: ['In der Datei fehlt eine Kopfzeile mit „Anzahl“, „Inventarnr.“ oder „Lagerort“. Ist es die richtige Tabelle?'],
      stueck: 0,
    }
  }
  const kopf = zeilen[kopfIndex].map((x) => x.replace(/:$/, '').trim())
  const spalte = (re: RegExp) => kopf.findIndex((x) => re.test(x))
  let sName = spalte(SPALTEN.name)
  if (sName < 0) sName = 0 // Name steht meist ohne Überschrift in der ersten Spalte
  const sAnzahl = spalte(SPALTEN.anzahl)
  const sSerie = spalte(SPALTEN.serie)
  const sInv = spalte(SPALTEN.inventar)
  const sOrt = spalte(SPALTEN.lagerort)
  const sKat = spalte(SPALTEN.kategorie)
  const zelle = (z: string[], i: number) => (i >= 0 ? (z[i] ?? '').trim() : '')

  type Roh = { name: string; abschnitt: string; anzahl: number | null; serie: string; inv: string; ort: string; kat: string; nr: number }
  const roh: Roh[] = []
  let abschnitt = ''
  zeilen.slice(kopfIndex + 1).forEach((z, i) => {
    const nr = kopfIndex + i + 2 // Zeilennummer wie in Excel
    const name = zelle(z, sName)
    const andere = z.filter((_, k) => k !== sName).some((x) => x.trim())
    if (!name && !andere) return // leere Zeile
    if (name && !andere) {
      abschnitt = name.replace(/:\s*$/, '').trim()
      return
    }
    if (!name) {
      hinweise.push(`Zeile ${nr}: ohne Bezeichnung, übersprungen.`)
      return
    }
    const anzahlText = zelle(z, sAnzahl).replace(/\s/g, '')
    const anzahl = /^\d+$/.test(anzahlText) ? Number(anzahlText) : null
    // „1m“ unter „XLR“ wird „XLR 1m“; eigene Namen („Klinke Mono“) bleiben, wie sie sind
    const voll = abschnitt && !ALLGEMEIN.test(abschnitt) && /^\d/.test(name) ? `${abschnitt} ${name}` : name
    roh.push({ name: voll.replace(/\s+/g, ' '), abschnitt, anzahl, serie: zelle(z, sSerie), inv: zelle(z, sInv), ort: zelle(z, sOrt), kat: zelle(z, sKat), nr })
  })

  // Gleiche Bezeichnung = eine Position
  const gruppen = new Map<string, Roh[]>()
  for (const r of roh) {
    const k = r.name.toLowerCase()
    gruppen.set(k, [...(gruppen.get(k) ?? []), r])
  }

  const alleInv = new Map<string, number[]>()
  for (const r of roh) if (r.inv) alleInv.set(r.inv, [...(alleInv.get(r.inv) ?? []), r.nr])

  const positionen: ImportPosition[] = [...gruppen.values()].map((g) => {
    const h: string[] = []
    const erste = g[0]
    // Anzahl: eine Zeile pro Stück – oder eine einzelne Zeile mit Anzahl (ohne Inventarnummer)
    let anzahl = g.length
    if (g.length === 1 && erste.anzahl && erste.anzahl > 1 && !erste.inv) anzahl = erste.anzahl
    const angaben = [...new Set(g.map((r) => r.anzahl).filter((x): x is number => x !== null))]
    if (g.length > 1 && angaben.length && !(angaben.length === 1 && angaben[0] === g.length)) {
      h.push(`In der Spalte „Anzahl“ steht ${angaben.join(' bzw. ')}, es sind aber ${g.length} Zeilen. Übernommen: ${g.length}.`)
    }
    const inv = g.map((r) => r.inv).filter(Boolean)
    const nt = nummernText(inv)
    if (inv.length > 1 && !nt.fortlaufend) h.push(`Inventarnummern nicht fortlaufend (${nt.text}). Tippfehler?`)
    if (inv.length && inv.length < g.length) h.push(`${g.length - inv.length} Stück ohne Inventarnummer.`)
    const doppelt = [...new Set(inv.filter((n) => (alleInv.get(n)?.length ?? 0) > 1))]
    if (doppelt.length) h.push(`Inventarnummer doppelt in der Datei: ${doppelt.join(', ')}.`)
    const orte = [...new Set(g.map((r) => r.ort).filter(Boolean))]
    if (!orte.length) h.push('Kein Lagerort angegeben.')
    if (orte.length > 1) h.push(`Verschiedene Lagerorte (${orte.join(', ')}). Übernommen: ${orte[0]}.`)
    const serien = g.map((r) => r.serie).filter(Boolean)
    let nummern = nt.text || null
    if (nummern && nummern.length > 1000) {
      nummern = nummern.slice(0, 997) + '…'
      h.push('Sehr viele Inventarnummern, nicht alle passen ins Feld.')
    }
    const katSpalte = (['Ton', 'Licht', 'Video', 'Kabel', 'Sonstiges'] as const).find((k) => k.toLowerCase() === erste.kat.toLowerCase())
    let name = erste.name
    if (name.length > 120) {
      name = name.slice(0, 120)
      h.push('Name gekürzt (höchstens 120 Zeichen).')
    }
    if (anzahl > 9999) {
      anzahl = 9999
      h.push('Anzahl auf 9999 begrenzt.')
    }
    return {
      name,
      kategorie: katSpalte ?? kategorieRaten(`${erste.abschnitt} ${erste.name}`),
      anzahl,
      lagerort: orte[0]?.slice(0, 120) ?? null,
      inventarnummern: nummern,
      seriennummern: serien.length ? serien.join(', ').slice(0, 1000) : null,
      zeilen: g.map((r) => r.nr),
      hinweise: h,
    }
  })

  if (!positionen.length) hinweise.push('Keine Teile gefunden.')
  return { positionen, hinweise, stueck: positionen.reduce((n, p) => n + p.anzahl, 0) }
}
