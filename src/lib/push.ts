// Erinnerungen aufs Handy (Etappe 7a): Web-Push über den Service Worker der App – ohne Zusatz-App.
//
// Android (Chrome, Firefox, Samsung): geht im Browser und in der installierten App.
// iPhone/iPad: nur, wenn die App über „Teilen → Zum Home-Bildschirm“ installiert ist (ab iOS 16.4).

import { supabase } from './supabase'
import { funktionsFehler } from './anmeldung'

export type PushStand =
  | 'laedt'
  | 'nicht-moeglich' // Browser kann keine Benachrichtigungen
  | 'iphone-home' // iPhone im Browser: erst zum Home-Bildschirm hinzufügen
  | 'blockiert' // Benachrichtigungen wurden abgelehnt → in den Handy-Einstellungen erlauben
  | 'aus'
  | 'an'

export const istIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const istInstalliert = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** Service Worker der App (nur im fertigen Build; beim Entwickeln gibt es keinen) */
async function registrierung(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  const r = await navigator.serviceWorker.getRegistration()
  if (!r) return null
  return navigator.serviceWorker.ready
}

export async function pushStand(): Promise<PushStand> {
  const kann = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!kann) return istIPhone() && !istInstalliert() ? 'iphone-home' : 'nicht-moeglich'
  if (Notification.permission === 'denied') return 'blockiert'
  const r = await registrierung()
  if (!r) return 'nicht-moeglich'
  const abo = await r.pushManager.getSubscription()
  return abo && Notification.permission === 'granted' ? 'an' : 'aus'
}

/** „AAAA-BB_c…“ (Base64url) → Bytes, wie es pushManager.subscribe erwartet */
function bytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4))
  const u = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return u
}

function geraetName(): string {
  const ua = navigator.userAgent
  const system = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Gerät'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return [system, browser, istInstalliert() ? 'App' : 'Browser'].filter(Boolean).join(' · ')
}

export type Ergebnis = { ok: true; text: string } | { ok: false; text: string }

/** Muss direkt nach einem Tipp aufgerufen werden (sonst fragt das Handy nicht nach der Erlaubnis) */
export async function einschalten(): Promise<Ergebnis> {
  const erlaubt = await Notification.requestPermission()
  if (erlaubt !== 'granted') return { ok: false, text: 'Ohne Erlaubnis kann die App keine Erinnerungen schicken. Du kannst es später in den Einstellungen des Handys erlauben.' }
  const r = await registrierung()
  if (!r) return { ok: false, text: 'Auf diesem Gerät geht das leider nicht.' }

  const { data, error } = await supabase.functions.invoke('erinnerungen', { body: { aktion: 'schluessel' } })
  if (error || !data?.schluessel) return { ok: false, text: error ? await funktionsFehler(error) : 'Keine Verbindung zum Server.' }

  try {
    let abo = await r.pushManager.getSubscription()
    // Ein altes Abo mit anderem Schlüssel zuerst abmelden
    const alt = abo?.options.applicationServerKey
    if (abo && alt && btoa(String.fromCharCode(...new Uint8Array(alt))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== data.schluessel) {
      await abo.unsubscribe()
      abo = null
    }
    abo ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(data.schluessel) })
    const j = abo.toJSON()
    const { error: e } = await supabase.rpc('push_abo_speichern', {
      p_endpoint: j.endpoint,
      p_p256dh: j.keys?.p256dh,
      p_auth: j.keys?.auth,
      p_geraet: geraetName(),
    })
    if (e) return { ok: false, text: 'Das Gerät konnte nicht gespeichert werden. Bitte nochmal versuchen.' }
    return { ok: true, text: 'Erinnerungen sind an. Tipp auf „Erinnerung testen“, um es auszuprobieren.' }
  } catch {
    return { ok: false, text: 'Das Einschalten hat nicht geklappt. Bitte nochmal versuchen.' }
  }
}

export async function ausschalten(): Promise<Ergebnis> {
  const r = await registrierung()
  const abo = await r?.pushManager.getSubscription()
  if (abo) {
    await supabase.from('push_abos').delete().eq('endpoint', abo.endpoint)
    await abo.unsubscribe().catch(() => undefined)
  }
  return { ok: true, text: 'Erinnerungen auf diesem Gerät sind aus.' }
}

export async function testen(): Promise<Ergebnis> {
  const { error } = await supabase.functions.invoke('erinnerungen', { body: { aktion: 'test' } })
  if (error) return { ok: false, text: await funktionsFehler(error) }
  return { ok: true, text: 'Gesendet. Gleich sollte die Erinnerung auf dem Handy erscheinen.' }
}
