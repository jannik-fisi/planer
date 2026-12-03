// Gerätenamen aus der Browser-Kennung (User-Agent), gleiche Regeln wie in der Server-Funktion „geraete“

/** „iPhone · Safari“, „Android · Chrome“, „JuKi-App auf dem iPhone“ … */
export function geraetName(ua: string | null | undefined): string {
  const u = ua ?? ''
  if (!u) return 'Unbekanntes Gerät'
  const system = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows'
    : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : ''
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
