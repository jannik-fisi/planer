import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { istTest } from '../lib/config'
import { Icon } from '../components/Icon'
import { LogoMarke } from '../components/Bausteine'
import { funktionsFehler } from '../lib/anmeldung'

const WARTEZEIT = 60 // Sekunden bis zum nächsten Code (wie in Supabase eingestellt)

export function Anmelden() {
  const [schritt, setSchritt] = useState<'email' | 'code' | 'gast'>('email')
  const [gastCode, setGastCode] = useState('')
  const [email, setEmail] = useState(() => localStorage.getItem('juki-letzte-email') ?? '')
  const [code, setCode] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')
  const [warten, setWarten] = useState(0)
  const codeFeld = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (warten <= 0) return
    const t = setTimeout(() => setWarten(warten - 1), 1000)
    return () => clearTimeout(t)
  }, [warten])

  const codeAnfordern = async (e?: FormEvent) => {
    e?.preventDefault()
    const adresse = email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adresse) || adresse.endsWith('.invalid')) {
      setFehler('Bitte gib deine E-Mail-Adresse ein.')
      return
    }
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.auth.signInWithOtp({ email: adresse, options: { shouldCreateUser: false } })
    setLaeuft(false)
    // Unbekannte Adressen bekommen keinen Code, sehen aber dieselbe Meldung.
    // So kann niemand ausprobieren, welche Adressen eingetragen sind.
    if (error && error.status === 429) {
      setFehler('Gerade wurden zu viele Codes angefordert. Bitte warte eine Minute.')
      return
    }
    if (error && (error.status ?? 0) >= 500) {
      setFehler('Der Server ist gerade nicht erreichbar. Bitte später nochmal versuchen.')
      return
    }
    if (error && error.name === 'AuthRetryableFetchError') {
      setFehler('Keine Verbindung. Bist du online?')
      return
    }
    localStorage.setItem('juki-letzte-email', adresse)
    setEmail(adresse)
    setSchritt('code')
    setCode('')
    setWarten(WARTEZEIT)
    setTimeout(() => codeFeld.current?.focus(), 50)
  }

  const codePruefen = async (e?: FormEvent) => {
    e?.preventDefault()
    const c = code.replace(/\D/g, '')
    if (c.length !== 6) {
      setFehler('Der Code hat 6 Ziffern.')
      return
    }
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.auth.verifyOtp({ email, token: c, type: 'email' })
    setLaeuft(false)
    if (error) {
      setFehler(
        error.status === 429
          ? 'Zu viele Versuche. Bitte warte kurz und fordere dann einen neuen Code an.'
          : 'Der Code stimmt nicht oder ist abgelaufen.',
      )
      return
    }
    // Weiter geht es automatisch: Die Anmeldung meldet sich bei der App.
  }

  // Gast einer Gemeinde: Code prüfen lassen, dann mit dem einmaligen Schlüssel anmelden
  const gastAnmelden = async (e: FormEvent) => {
    e.preventDefault()
    if (gastCode.replace(/[^a-z0-9]/gi, '').length < 12) {
      setFehler('Bitte den ganzen Code eingeben, z. B. JUKI-7KQ2-M9XA-P4TD.')
      return
    }
    setLaeuft(true)
    setFehler('')
    const { data, error } = await supabase.functions.invoke('gaeste', { body: { aktion: 'anmelden', code: gastCode } })
    if (error || !data?.token_hash) {
      setLaeuft(false)
      setFehler(error ? await funktionsFehler(error) : 'Die Anmeldung hat nicht geklappt.')
      return
    }
    const { error: e2 } = await supabase.auth.verifyOtp({ token_hash: data.token_hash as string, type: 'magiclink' })
    setLaeuft(false)
    if (e2) setFehler('Die Anmeldung hat nicht geklappt. Bitte nochmal versuchen.')
  }

  const titel = schritt === 'email' ? 'Willkommen!' : schritt === 'gast' ? 'Gast-Zugang' : 'Schau in dein Postfach'
  const unterzeile =
    schritt === 'email'
      ? 'Melde dich mit deiner E-Mail-Adresse an'
      : schritt === 'gast'
        ? 'Für Gemeinden, die bei einer Veranstaltung mitmachen'
        : 'Wir haben dir einen Code geschickt'

  return (
    <>
      <header className="top">
        <div className="hrow">
          <span className="appn">
            <LogoMarke />
            JuKi Planer {istTest && <span className="badge-test">TEST</span>}
          </span>
          <Link to="/status" className="hbtn" aria-label="Status und Version">
            <Icon name="info" />
          </Link>
        </div>
        <h1>{titel}</h1>
        <div className="sub">{unterzeile}</div>
      </header>
      <main className="main">
        {schritt === 'email' && (
          <div className="logo-gross">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Logo der JuKi Paulus" width={570} height={640} />
          </div>
        )}
        {schritt === 'gast' ? (
          <form className="card form" onSubmit={gastAnmelden} noValidate>
            <label>
              Zugangscode eurer Gemeinde
              <input
                className="code gastcode"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="JUKI-XXXX-XXXX-XXXX"
                value={gastCode}
                maxLength={24}
                onChange={(e) => {
                  setGastCode(e.target.value.toUpperCase())
                  setFehler('')
                }}
                autoFocus
              />
            </label>
            {fehler && <p className="fehler" role="alert">{fehler}</p>}
            <button className="btn" disabled={laeuft}>
              {laeuft ? 'Prüfe …' : 'Als Gast anmelden'}
            </button>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Den Code bekommt ihr von der JuKi. Damit seht ihr die Veranstaltungen, zu denen eure Gemeinde eingeladen ist.
            </p>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setSchritt('email')
                setFehler('')
              }}
            >
              Zurück zur Anmeldung mit E-Mail
            </button>
          </form>
        ) : schritt === 'email' ? (
          <form className="card form" onSubmit={codeAnfordern} noValidate>
            <label>
              E-Mail-Adresse
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                placeholder="name@beispiel.de"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </label>
            {fehler && <p className="fehler" role="alert">{fehler}</p>}
            <button className="btn" disabled={laeuft}>
              {laeuft ? 'Einen Moment …' : 'Code anfordern'}
            </button>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Kein Passwort nötig. Du bekommst einen 6-stelligen Code per Mail. Die App ist nur für eingeladene Leute
              der JuKi Paulus.
            </p>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setSchritt('gast')
                setFehler('')
              }}
            >
              Gast einer Gemeinde? Mit Zugangscode anmelden
            </button>
          </form>
        ) : (
          <form className="card form" onSubmit={codePruefen} noValidate>
            <p style={{ margin: 0 }}>
              Wenn <b style={{ overflowWrap: 'anywhere' }}>{email}</b> bei uns eingetragen ist, kommt gleich ein Code. Schau
              auch im Spam-Ordner nach.
            </p>
            <label>
              Code
              <input
                ref={codeFeld}
                className="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="123456"
                value={code}
                onChange={(e) => {
                  const c = e.target.value.replace(/\D/g, '').slice(0, 6)
                  setCode(c)
                  setFehler('')
                }}
              />
            </label>
            {fehler && <p className="fehler" role="alert">{fehler}</p>}
            <button className="btn" disabled={laeuft || code.length !== 6}>
              {laeuft ? 'Prüfe …' : 'Anmelden'}
            </button>
            <div className="act2">
              <button type="button" className="btn ghost" disabled={laeuft || warten > 0} onClick={() => void codeAnfordern()}>
                {warten > 0 ? `Neuer Code in ${warten} s` : 'Neuen Code schicken'}
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setSchritt('email')
                  setFehler('')
                }}
              >
                Andere Adresse
              </button>
            </div>
          </form>
        )}
      </main>
    </>
  )
}
