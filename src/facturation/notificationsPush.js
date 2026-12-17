// ─── Notifications sur l'appareil (bulle « Facturation ») ────────────────────
//
// L'app est une PWA : son service worker reçoit les notifications
// (`public/push-sw.js`, chargé par Workbox). Chacun les active sur ses
// propres appareils ; l'abonnement est rangé dans `facturation_abonnements`
// (migration 091) et la tâche du matin (`api/facturations-du-jour.js`) y
// envoie. Sur iPhone / iPad, Safari n'en reçoit que si l'app est ajoutée à
// l'écran d'accueil, et l'autorisation se demande au toucher d'un bouton.

import { supabase } from '../core/supabase/client'

const CLE_PUBLIQUE = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim()

const appleMobile = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installee = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

/** Le service worker, sans attendre indéfiniment : en développement il n'existe pas. */
async function enregistrement() {
  if (!('serviceWorker' in navigator)) return null
  const delai = new Promise((resolve) => setTimeout(() => resolve(null), 4000))
  return Promise.race([navigator.serviceWorker.ready, delai])
}

/** L'abonnement du navigateur, s'il a été fait avec la clé actuelle (sinon il est défait : les envois échoueraient). */
async function abonnementActuel(reg) {
  const abonnement = await reg.pushManager.getSubscription()
  if (!abonnement) return null
  const cle = abonnement.options?.applicationServerKey
  if (cle && !egales(new Uint8Array(cle), octetsDeCle(CLE_PUBLIQUE))) {
    await abonnement.unsubscribe().catch(() => {})
    return null
  }
  return abonnement
}

const egales = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])

/** Inscrit (ou réinscrit) l'abonnement en base, au compte connecté. */
async function inscrire(abonnement) {
  const { endpoint, keys } = abonnement.toJSON()
  const { error } = await supabase.rpc('abonner_facturation', {
    p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_appareil: nomAppareil(),
  })
  if (error) throw error
}

/**
 * L'état des notifications sur cet appareil. Un navigateur abonné est
 * réinscrit en base à chaque lecture : « Activées » n'est jamais affiché
 * pour un appareil que la tâche du matin ne connaîtrait pas.
 * @returns { etat: 'sans-cle' | 'installer' | 'impossible' | 'refusees' | 'actives' | 'inactives', erreur? }
 */
export async function etatNotifications() {
  if (!CLE_PUBLIQUE) return { etat: 'sans-cle' }
  if (appleMobile() && !installee()) return { etat: 'installer' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { etat: 'impossible' }
  if (Notification.permission === 'denied') return { etat: 'refusees' }
  const reg = await enregistrement()
  if (!reg) return { etat: 'impossible' }
  const abonnement = await abonnementActuel(reg)
  if (!abonnement || Notification.permission !== 'granted') return { etat: 'inactives' }
  try {
    await inscrire(abonnement)
    return { etat: 'actives' }
  } catch (e) {
    return { etat: 'inactives', erreur: `Abonnement non enregistré : ${e?.message ?? e}` }
  }
}

function octetsDeCle(base64) {
  const remplissage = '='.repeat((4 - (base64.length % 4)) % 4)
  const brut = atob((base64 + remplissage).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(brut, (c) => c.charCodeAt(0))
}

function nomAppareil() {
  const ua = navigator.userAgent
  const systeme = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad'
    : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Appareil'
  const navigateur = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ''
  return [systeme, navigateur].filter(Boolean).join(' · ')
}

/**
 * À appeler dans le geste (toucher d'un bouton) : Safari l'exige pour
 * demander l'autorisation. Si l'inscription en base échoue, l'abonnement du
 * navigateur est défait : l'écran ne dit pas « Activées » à tort.
 */
export async function activerNotifications() {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications refusées sur cet appareil : autorisez-les dans les réglages du navigateur.')
  const reg = await enregistrement()
  if (!reg) throw new Error('L’app n’est pas prête à recevoir des notifications (rechargez la page).')
  const abonnement = (await abonnementActuel(reg))
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octetsDeCle(CLE_PUBLIQUE) })
  try {
    await inscrire(abonnement)
  } catch (e) {
    await abonnement.unsubscribe().catch(() => {})
    throw new Error(`Abonnement non enregistré : ${e?.message ?? e}`, { cause: e })
  }
}

export async function desactiverNotifications() {
  const reg = await enregistrement()
  const abonnement = await reg?.pushManager.getSubscription()
  if (!abonnement) return
  await supabase.from('facturation_abonnements').delete().eq('endpoint', abonnement.endpoint)
  await abonnement.unsubscribe()
}

/** Une notification d'essai sur les appareils de l'utilisateur, tout de suite. */
export async function envoyerEssai() {
  const { data } = await supabase.auth.getSession()
  const jeton = data?.session?.access_token
  const reponse = await fetch('/api/facturations-du-jour?essai=1', { method: 'POST', headers: { Authorization: `Bearer ${jeton ?? ''}` } })
  const corps = await reponse.json().catch(() => ({}))
  if (!reponse.ok) throw new Error(corps.erreur ?? `Envoi impossible (${reponse.status})`)
  return corps.envoyees ?? 0
}
