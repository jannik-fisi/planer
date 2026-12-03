// Gerätenamen aus der Browser-Kennung (User-Agent), gleiche Regeln wie in der Server-Funktion „geraete“

/** „iPhone · Safari“, „Android · Chrome“, „JuKi-App auf dem iPhone“ … */
export function geraetName(ua: string | null | undefined): string {
  const u = ua ?? ''
  if (!u) return 'Unbekanntes Gerät'
  const system = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows'
    : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : ''
  // Eingebauter Browser einer anderen App (Mail-App, Google-App, Instagram …)
  if (/; wv\)|FBAN|FBAV|Instagram|GSA\/|Line\//.test(u)) return `${system || 'Handy'} · in einer anderen App`
  // Auf iPhone/iPad fehlt „Safari“, wenn die App vom Home-Bildschirm aus läuft
  if ((system === 'iPhone' || system === 'iPad') && !/Safari|CriOS|FxiOS|EdgiOS/.test(u)) return `JuKi-App auf dem ${system}`
  const browser = /EdgiOS|Edg\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /OPR\/|Opera/.test(u) ? 'Opera'
    : /FxiOS|Firefox\//.test(u) ? 'Firefox' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : ''
  return [system, browser].filter(Boolean).join(' · ') || 'Unbekanntes Gerät'
}

/** Läuft die App gerade vom Home-Bildschirm (installiert)? */
export const istInstalliert = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone/iPad im Browser (nicht installiert): Dort ist die Anmeldung getrennt von der installierten App */
export const istIphoneImBrowser = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !istInstalliert()

/**
 * Eingebauter Browser einer anderen App („Mini-Browser“, z. B. Link aus Gmail, web.de-Mail, Instagram)?
 * Der hat eine eigene Anmeldung und kann die App nicht installieren → besser im richtigen Browser öffnen.
 * Nicht jeder Mini-Browser lässt sich erkennen; erkannt werden die üblichen.
 */
export function miniBrowser(ua = navigator.userAgent): { system: 'android' | 'ios'; app: string } | null {
  const app = /GSA\//.test(ua) ? 'der Google-App' : /FBAN|FBAV/.test(ua) ? 'Facebook' : /Instagram/.test(ua) ? 'Instagram' : 'einer anderen App (z. B. Mail-App)'
  if (/Android/.test(ua) && (/; wv\)/.test(ua) || /FBAN|FBAV|Instagram|GSA\/|Line\//.test(ua))) return { system: 'android', app }
  if (/iPhone|iPad|iPod/.test(ua) && !istInstalliert() && (!/Safari\//.test(ua) || /FBAN|FBAV|Instagram|GSA\/|Line\//.test(ua)))
    return { system: 'ios', app }
  return null
}

/** Dieselbe Seite im richtigen Browser öffnen (Chrome auf Android, Safari ab iOS 17) */
export function imBrowserOeffnen(system: 'android' | 'ios') {
  const { host, pathname, search, href } = location
  if (system === 'android')
    return `intent://${host}${pathname}${search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`
  return `x-safari-https://${host}${pathname}${search}`
}
