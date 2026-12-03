// Technik-Bestand aus einer Tabelle (CSV) übernehmen – mit Vorschau, bevor etwas gespeichert wird.
//
// Gedacht für den Export aus der bisherigen Tabelle (Excel/Google Tabellen → „Speichern unter → CSV“):
//   • eine Kopfzeile mit „Anzahl“ (Name in der ersten Spalte; weitere Spalten werden nicht übernommen)
//   • Abschnitts-Zeilen wie „XLR:“ oder „Schuko 1,5mm:“ (nur die erste Spalte gefüllt)
//   • pro Stück eine Zeile – oder eine Zeile mit der Anzahl
// Gleiche Bezeichnungen werden zu einer Position mit Anzahl zusammengefasst (z. B. „XLR 10m“, 30 Stück),
// denn die App plant Technik pro Position und Tag. Übernommen werden nur Name, Kategorie und Anzahl.
//
// Keine Abhängigkeit zur App, damit sich das Lesen ohne Browser prüfen lässt.

export type ImportKategorie = 'Ton' | 'Licht' | 'Video' | 'Kabel' | 'Sonstiges'

export type ImportPosition = {
  /** Vorschlag für den Namen, z. B. „XLR 10m“ */
  name: string
  kategorie: ImportKategorie
  anzahl: number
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
  const zaehlen = (z: string) => ersteZeile.split(z).length - 1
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
  kategorie: /^(kategorie|bereich|art)\b/i,
}

/** Kategorie aus Abschnitt und Name raten (lässt sich in der Vorschau ändern) */
export function kategorieRaten(text: string): ImportKategorie {
  const t = text.toLowerCase()
  // Reihenfolge zählt: „Kabelmikrofone“ ist Ton, „LED Bar … DMX“ ist Licht, „XLR 1m“ ist Kabel
  if (/beamer|leinwand|kamera|video|monitor|fernseh|tv\b/.test(t)) return 'Video'
  if (/licht|moving|scheinwerfer|\bpar\b|pars\b|led|nebel|hazer|fogger|strahler|fluter|spot|verfolger|traverse|stufenlinse|dmx-technik|wireless/.test(t)) return 'Licht'
  if (/mikro|mic\b|mischpult|lautsprecher|box|di-box|funk|headset|in-ear|subwoofer|verstärker|amp\b|stagebox|multicore|snake/.test(t)) return 'Ton'
  if (/xlr|dmx|klinke|kabel|schuko|verteiler|strom|s-link|trommel|cee|hdmi|vga|usb|adapter|mehrfach/.test(t)) return 'Kabel'
  return 'Sonstiges'
}

const ALLGEMEIN = /^(sonstige|sonstiges|weitere|diverses|rest)$/i

export function bestandAusCsv(text: string): ImportErgebnis {
  const zeilen = csvZeilen(text)
  const hinweise: string[] = []

  // Kopfzeile suchen: die erste Zeile mit einer Spalte „Anzahl“ (oder Menge, Stück …)
  const kopfIndex = zeilen.findIndex((z) => z.some((x) => SPALTEN.anzahl.test(x)))
  if (kopfIndex < 0) {
    return {
      positionen: [],
      hinweise: ['In der Datei fehlt eine Kopfzeile mit „Anzahl“. Ist es die richtige Tabelle?'],
      stueck: 0,
    }
  }
  const kopf = zeilen[kopfIndex].map((x) => x.replace(/:$/, '').trim())
  const spalte = (re: RegExp) => kopf.findIndex((x) => re.test(x))
  let sName = spalte(SPALTEN.name)
  if (sName < 0) sName = 0 // Name steht meist ohne Überschrift in der ersten Spalte
  const sAnzahl = spalte(SPALTEN.anzahl)
  const sKat = spalte(SPALTEN.kategorie)
  const zelle = (z: string[], i: number) => (i >= 0 ? (z[i] ?? '').trim() : '')

  type Roh = { name: string; abschnitt: string; anzahl: number | null; kat: string; nr: number }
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
    // „1m“ unter „XLR“ wird „XLR 1m“; eigene Namen („Klinke Mono“, „2m Traverse“ unter „Traverse“) bleiben, wie sie sind
    const voll =
      abschnitt && !ALLGEMEIN.test(abschnitt) && /^\d/.test(name) && !name.toLowerCase().includes(abschnitt.toLowerCase())
        ? `${abschnitt} ${name}`
        : name
    roh.push({ name: voll.replace(/\s+/g, ' '), abschnitt, anzahl, kat: zelle(z, sKat), nr })
  })

  // Steht derselbe Name unter verschiedenen Überschriften (z. B. „3er Verteiler“ unter Schuko 1,5mm und 2,5mm),
  // sind es verschiedene Teile: Überschrift in Klammern anhängen
  const abschnitteJeName = new Map<string, Set<string>>()
  for (const r of roh) {
    const k = r.name.toLowerCase()
    abschnitteJeName.set(k, (abschnitteJeName.get(k) ?? new Set()).add(r.abschnitt))
  }
  for (const r of roh) {
    if ((abschnitteJeName.get(r.name.toLowerCase())?.size ?? 0) > 1 && r.abschnitt && !ALLGEMEIN.test(r.abschnitt) && !r.name.startsWith(r.abschnitt))
      r.name = `${r.name} (${r.abschnitt})`
  }

  // Gleiche Bezeichnung = eine Position
  const gruppen = new Map<string, Roh[]>()
  for (const r of roh) {
    const k = r.name.toLowerCase()
    gruppen.set(k, [...(gruppen.get(k) ?? []), r])
  }

  const positionen: ImportPosition[] = [...gruppen.values()].map((g) => {
    const h: string[] = []
    const erste = g[0]
    // Anzahl: Steht in allen Zeilen dieselbe Zahl, ist das die Gesamtzahl (z. B. 5 Zeilen mit je einem
    // Paar Mikrofone, Anzahl 10). Sonst zählt jede Zeile als ein Stück.
    let anzahl = g.length
    const angaben = [...new Set(g.map((r) => r.anzahl).filter((x): x is number => x !== null))]
    const alleGleich = angaben.length === 1 && g.every((r) => r.anzahl === angaben[0])
    if (alleGleich && angaben[0] > 0) {
      anzahl = angaben[0]
      if (g.length > 1 && anzahl !== g.length) h.push(`${g.length} Zeilen, in der Spalte „Anzahl“ steht ${anzahl}. Übernommen: ${anzahl}.`)
    } else if (g.length > 1 && angaben.length) {
      h.push(`In der Spalte „Anzahl“ steht ${angaben.join(' bzw. ')}, es sind aber ${g.length} Zeilen. Übernommen: ${g.length}.`)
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
      zeilen: g.map((r) => r.nr),
      hinweise: h,
    }
  })

  if (!positionen.length) hinweise.push('Keine Teile gefunden.')
  return { positionen, hinweise, stueck: positionen.reduce((n, p) => n + p.anzahl, 0) }
}
