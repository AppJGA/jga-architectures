/* global process -- fonction serveur Vercel (Node), pas du code navigateur */
// ─── Notifications des facturations à lancer ─────────────────────────────────
//
// Conception : docs/superpowers/specs/2026-12-17-facturation-design.md.
//
// Deux usages :
// - **Tâche du matin** (vercel.json, « crons ») : Vercel appelle cette adresse
//   avec `Authorization: Bearer <CRON_SECRET>`. Elle lit, avec la clé de
//   service, les échéances cochées « à facturer » arrivées aujourd'hui (ou
//   dans les 7 jours passés, si une tâche a sauté) et pas encore notifiées,
//   et les envoie à chaque appareil abonné d'un compte qui a accès au module.
//   Un abonnement périmé (404 / 410) est retiré. Une échéance n'est notée
//   comme notifiée que si au moins un appareil l'a reçue.
// - **Essai** (`POST ?essai=1`, jeton de l'utilisateur) : une notification
//   tout de suite sur ses propres appareils, lus sous ses propres droits.
//
// Variables Vercel : VAPID_PRIVATE_KEY, VITE_VAPID_PUBLIC_KEY,
// SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET — jamais de `VITE_` pour un secret.

import * as webpush from 'web-push'
import { jetonDe } from './_agence.js'
import {
  aujourdhuiParis, echeancesFacturation, aNotifier, notificationsAEnvoyer, accesFacturationProfil, FENETRE_RATTRAPAGE,
} from '../src/facturation/facturationLogique.js'

// Une clé collée dans Vercel avec une espace ou un retour à la ligne en
// trop ferait échouer les en-têtes HTTP et la vérification des clés VAPID
const variable = (nom) => (process.env[nom] ?? '').trim()
const URL_BASE = variable('VITE_SUPABASE_URL')
const CLE_PUBLIQUE_SUPABASE = variable('VITE_SUPABASE_ANON_KEY')
const CLE_SERVICE = variable('SUPABASE_SERVICE_ROLE_KEY')
const VAPID_PUBLIQUE = variable('VITE_VAPID_PUBLIC_KEY')
const VAPID_PRIVEE = variable('VAPID_PRIVATE_KEY')
const SECRET_TACHE = variable('CRON_SECRET')

function lecteur(cle, jeton = cle) {
  const entetes = { apikey: cle, Authorization: `Bearer ${jeton}` }
  const lire = async (chemin) => {
    const r = await fetch(`${URL_BASE}/rest/v1/${chemin}`, { headers: entetes })
    if (!r.ok) throw new Error(`Lecture ${chemin.split('?')[0]} : ${r.status} ${await r.text()}`)
    return r.json()
  }
  const ecrire = (chemin, methode, corps, prefer = 'return=minimal') => fetch(`${URL_BASE}/rest/v1/${chemin}`, {
    method: methode, headers: { ...entetes, 'Content-Type': 'application/json', Prefer: prefer }, body: corps ? JSON.stringify(corps) : undefined,
  })
  return { lire, ecrire, entetes }
}

const versAbonnement = (a) => ({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } })

/** Envoie chaque message à chaque abonnement ; retire les périmés. */
async function envoyer(abonnements, messages, base) {
  let reussis = 0
  for (const a of abonnements) {
    for (const m of messages) {
      try {
        await webpush.sendNotification(versAbonnement(a), JSON.stringify(m), { TTL: 60 * 60 * 24, urgency: 'normal' })
        reussis++
      } catch (e) {
        const statut = e?.statusCode
        if (statut === 404 || statut === 410) {
          await base.ecrire(`facturation_abonnements?id=eq.${a.id}`, 'DELETE')
          break
        }
        await base.ecrire(`facturation_abonnements?id=eq.${a.id}`, 'PATCH', { derniere_erreur: `${statut ?? ''} ${e?.body ?? e?.message ?? e}`.slice(0, 300) })
      }
    }
  }
  return reussis
}

function jourMoins(iso, jours) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - jours)
  return d.toISOString().slice(0, 10)
}

async function tacheDuMatin() {
  const base = lecteur(CLE_SERVICE)
  const aujourdhui = aujourdhuiParis()
  const [affaires, jalonsChantier, jalonsEtude, suivis, notifiees, abonnements, profils] = await Promise.all([
    base.lire('affaires?select=id,code_affaire,nom'),
    base.lire('planning_jalons?select=id,affaire_id,label,date,a_facturer&a_facturer=eq.true'),
    base.lire('planning_etude_jalons?select=id,affaire_id,label,semaine,annee,a_facturer&a_facturer=eq.true'),
    base.lire('facturation_suivi?select=origine,jalon_id,affaire_id,copie_libelle,copie_date,statut'),
    base.lire(`facturation_notifications?select=origine,jalon_id,date_prevue&date_prevue=gte.${jourMoins(aujourdhui, FENETRE_RATTRAPAGE)}`),
    base.lire('facturation_abonnements?select=id,user_id,endpoint,p256dh,auth'),
    base.lire('profiles?select=id,type_compte,est_administratif,est_associe,est_admin'),
  ])
  const echeances = echeancesFacturation({ jalonsChantier, jalonsEtude, affaires, suivis })
  const aEnvoyer = aNotifier(echeances, notifiees, aujourdhui)
  if (aEnvoyer.length === 0) return { aujourdhui, echeances: 0, envoyees: 0 }

  const autorises = new Set(profils.filter(accesFacturationProfil).map((p) => p.id))
  const destinataires = abonnements.filter((a) => autorises.has(a.user_id))
  // Personne d'abonné : rien n'est noté, le premier abonné les recevra
  if (destinataires.length === 0) return { aujourdhui, echeances: aEnvoyer.length, envoyees: 0, abonnes: 0 }

  const envoyees = await envoyer(destinataires, notificationsAEnvoyer(aEnvoyer, aujourdhui), base)
  if (envoyees > 0) {
    await base.ecrire('facturation_notifications', 'POST',
      aEnvoyer.map((ev) => ({ origine: ev.origine, jalon_id: ev.jalonId, date_prevue: ev.date })),
      'return=minimal,resolution=ignore-duplicates')
  }
  return { aujourdhui, echeances: aEnvoyer.length, envoyees, abonnes: destinataires.length }
}

async function essai(jeton) {
  const base = lecteur(CLE_PUBLIQUE_SUPABASE, jeton)
  const acces = await fetch(`${URL_BASE}/rest/v1/rpc/acces_facturation`, {
    method: 'POST', headers: { ...base.entetes, 'Content-Type': 'application/json' }, body: '{}',
  })
  if (!acces.ok || (await acces.json()) !== true) return { statut: 403, corps: { erreur: 'Réservé au suivi des facturations.' } }
  const utilisateur = await fetch(`${URL_BASE}/auth/v1/user`, { headers: base.entetes }).then((r) => (r.ok ? r.json() : null))
  if (!utilisateur?.id) return { statut: 401, corps: { erreur: 'Session expirée : reconnectez-vous.' } }
  const abonnements = await base.lire(`facturation_abonnements?select=id,user_id,endpoint,p256dh,auth&user_id=eq.${utilisateur.id}`)
  if (abonnements.length === 0) return { statut: 409, corps: { erreur: 'Aucun appareil abonné : activez d’abord les notifications.' } }
  const envoyees = await envoyer(abonnements, [{
    titre: 'Essai de notification', corps: 'Les facturations à lancer s’afficheront ainsi, le matin du jour prévu.', tag: `facturation-essai-${Date.now()}`, url: '/facturation',
  }], base)
  return { statut: envoyees > 0 ? 200 : 502, corps: envoyees > 0 ? { envoyees } : { erreur: 'Le service de notification a refusé l’envoi.' } }
}

export default async function handler(req, res) {
  if (!URL_BASE || !CLE_PUBLIQUE_SUPABASE || !VAPID_PUBLIQUE || !VAPID_PRIVEE) {
    res.status(500).json({ erreur: 'Notifications non configurées (variables Vercel VAPID absentes).' })
    return
  }
  // Le sujet VAPID : l'adresse du site (un « localhost » est refusé par Apple)
  webpush.setVapidDetails(`https://${req.headers.host}`, VAPID_PUBLIQUE, VAPID_PRIVEE)
  try {
    if (req.query?.essai) {
      if (req.method !== 'POST') { res.status(405).json({ erreur: 'POST attendu' }); return }
      const { statut, corps } = await essai(jetonDe(req))
      res.status(statut).json(corps)
      return
    }
    if (!SECRET_TACHE || req.headers.authorization !== `Bearer ${SECRET_TACHE}`) {
      res.status(401).json({ erreur: 'Non autorisé' })
      return
    }
    if (!CLE_SERVICE) { res.status(500).json({ erreur: 'SUPABASE_SERVICE_ROLE_KEY absente' }); return }
    res.status(200).json({ ok: true, ...(await tacheDuMatin()) })
  } catch (e) {
    res.status(502).json({ erreur: String(e?.message ?? e) })
  }
}
