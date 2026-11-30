// Benachrichtigungen (Etappe 7a). Wird vom Service Worker der App mitgeladen (vite.config.ts → importScripts).
// Kommt eine Erinnerung vom Server, zeigt das Handy sie an – auch wenn die App gerade geschlossen ist.

self.addEventListener('push', (ereignis) => {
  let n = {}
  try {
    n = ereignis.data ? ereignis.data.json() : {}
  } catch {
    n = { text: ereignis.data ? ereignis.data.text() : '' }
  }
  ereignis.waitUntil(
    self.registration.showNotification(n.titel || 'JuKi Planer', {
      body: n.text || '',
      tag: n.tag || undefined,
      renotify: !!n.tag,
      requireInteraction: true, // bleibt stehen, bis man sie wegwischt oder antippt (Android, Computer)
      vibrate: [500, 200, 500, 200, 500],
      icon: 'icon-192.png',
      badge: 'badge-96.png',
      lang: 'de',
      data: { url: n.url || self.registration.scope },
    }),
  )
})

// Antippen öffnet die passende Stelle in der App (oder holt die offene App nach vorn)
self.addEventListener('notificationclick', (ereignis) => {
  ereignis.notification.close()
  const ziel = new URL((ereignis.notification.data && ereignis.notification.data.url) || '', self.registration.scope).href
  ereignis.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenster) => {
      for (const f of fenster) {
        if (f.url.startsWith(self.registration.scope) && 'focus' in f) {
          return f.navigate(ziel).then((x) => (x || f).focus())
        }
      }
      return self.clients.openWindow(ziel)
    }),
  )
})
