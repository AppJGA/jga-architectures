/* global clients -- chargé dans le service worker par Workbox (importScripts, vite.config.js) */
// ─── Notifications de la bulle « Facturation » ──────────────────────────────
//
// La tâche du matin (api/facturations-du-jour.js) envoie { titre, corps, tag,
// url }. Un appui sur la notification ouvre l'app sur cette adresse, dans
// une fenêtre déjà ouverte si possible.
//
// `renotify` : une notification qui reprend l'étiquette (tag) d'une autre la
// remplace. Sans lui, macOS la range sans bannière ni son (vu le
// 2026-12-17 : le deuxième essai n'apparaissait plus, « updatedExisting »).

self.addEventListener('push', (event) => {
  let message
  try { message = event.data ? event.data.json() : {} } catch { message = { corps: event.data?.text() } }
  event.waitUntil(self.registration.showNotification(message.titre || 'Facturation à lancer', {
    body: message.corps || '',
    tag: message.tag || 'facturation',
    renotify: true,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: message.url || '/facturation' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const cible = new URL(event.notification.data?.url || '/facturation', self.location.origin).href
  event.waitUntil((async () => {
    const fenetres = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const f of fenetres) {
      if (new URL(f.url).origin === self.location.origin && 'focus' in f) {
        await f.focus()
        if ('navigate' in f) await f.navigate(cible)
        return
      }
    }
    await clients.openWindow(cible)
  })())
})
