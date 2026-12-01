import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** Die angemeldete Person mit Rolle */
export type Ich = {
  id: string
  name: string
  email: string | null
  istLeitung: boolean
  istTechnik: boolean
}

/** Angemeldet als Gast einer Gemeinde (Zugangscode) */
export type Gast = { gemeindeId: string; name: string }

type Zustand = {
  laedt: boolean
  sitzung: Session | null
  ich: Ich | null
  gast: Gast | null
  neuLaden: () => Promise<void>
  abmelden: (ueberall?: 'local' | 'others' | 'global') => Promise<void>
}

const Kontext = createContext<Zustand | null>(null)

async function ladeIch(authId: string): Promise<Ich | null> {
  const { data } = await supabase
    .from('personen')
    .select('id, name, ist_leitung, ist_technik, personen_emails(email)')
    .eq('auth_user_id', authId)
    .is('entfernt_am', null)
    .maybeSingle()
  if (!data) return null
  const mail = data.personen_emails as unknown as { email: string } | { email: string }[] | null
  return {
    id: data.id,
    name: data.name,
    email: Array.isArray(mail) ? (mail[0]?.email ?? null) : (mail?.email ?? null),
    istLeitung: data.ist_leitung,
    istTechnik: data.ist_technik,
  }
}

/** Gast: Die eigene Gemeinde ist nur sichtbar, solange sie nicht gesperrt ist (Rechte-Regeln) */
async function ladeGast(authId: string): Promise<Gast | null> {
  const { data } = await supabase.from('gemeinden').select('id, name').eq('auth_user_id', authId).maybeSingle()
  return data ? { gemeindeId: data.id, name: data.name } : null
}

export function AnmeldungProvider({ children }: { children: ReactNode }) {
  const [laedt, setLaedt] = useState(true)
  const [sitzung, setSitzung] = useState<Session | null>(null)
  const [ich, setIch] = useState<Ich | null>(null)
  const [gast, setGast] = useState<Gast | null>(null)

  const uebernehmen = useCallback(async (s: Session | null) => {
    setSitzung(s)
    const person = s ? await ladeIch(s.user.id) : null
    setIch(person)
    setGast(s && !person ? await ladeGast(s.user.id) : null)
    setLaedt(false)
  }, [])

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => uebernehmen(data.session))
    const { data } = supabase.auth.onAuthStateChange((ereignis, s) => {
      // Nur bei echtem Wechsel neu laden (nicht bei jeder Token-Verlängerung)
      if (ereignis === 'SIGNED_IN' || ereignis === 'SIGNED_OUT' || ereignis === 'USER_UPDATED') {
        setTimeout(() => void uebernehmen(s), 0)
      } else {
        setSitzung(s)
      }
    })
    return () => data.subscription.unsubscribe()
  }, [uebernehmen])

  const neuLaden = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    await uebernehmen(data.session)
  }, [uebernehmen])

  const abmelden = useCallback(async (scope: 'local' | 'others' | 'global' = 'local') => {
    await supabase.auth.signOut({ scope })
    if (scope !== 'others') await uebernehmen(null)
  }, [uebernehmen])

  return <Kontext.Provider value={{ laedt, sitzung, ich, gast, neuLaden, abmelden }}>{children}</Kontext.Provider>
}

export function useAnmeldung(): Zustand {
  const k = useContext(Kontext)
  if (!k) throw new Error('useAnmeldung außerhalb von AnmeldungProvider')
  return k
}

/** „Leitung & Technik“, „Technik“ … */
export function rollenText(p: { istLeitung: boolean; istTechnik: boolean }): string {
  if (p.istLeitung && p.istTechnik) return 'Leitung & Technik'
  if (p.istLeitung) return 'Leitung'
  if (p.istTechnik) return 'Technik'
  return 'Mitglied'
}

/** Fehlermeldung aus der Server-Funktion lesen (deutscher Text im Feld „fehler“) */
export async function funktionsFehler(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = (await ctx.json()) as { fehler?: string }
      if (body.fehler) return body.fehler
    } catch {
      /* keine lesbare Antwort */
    }
  }
  return 'Keine Verbindung zum Server. Bitte später nochmal versuchen.'
}
