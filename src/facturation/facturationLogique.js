// ─── Facturation : logique pure ──────────────────────────────────────────────
//
// Conception : docs/superpowers/specs/2026-12-17-facturation-design.md.
// Les échéances des plannings cochées « à facturer » (migration 091), leur
// suivi par l'administration, et ce qu'il faut notifier chaque matin. Partagé
// par l'écran et la tâche quotidienne (`api/facturations-du-jour.js`) :
// imports relatifs avec leur extension. Testé dans tests/facturation.test.js.

import { vendrediSemaineIso, ecartJours } from '../gestion/gestionLogique.js'

/** Fenêtre de rattrapage : une tâche quotidienne sautée n'oublie rien. */
export const FENETRE_RATTRAPAGE = 7
/** Au-delà de ce nombre, les échéances du jour partent en une seule notification. */
export const NOTIFICATIONS_SEPAREES_MAX = 3

export const ETATS = {
  'a-facturer': { libelle: 'À facturer', couleur: '#B8412C', fond: 'rgba(184,65,44,0.08)' },
  'a-venir': { libelle: 'À venir', couleur: '#5E5854', fond: 'rgba(0,0,0,0.04)' },
  facturee: { libelle: 'Facturée', couleur: '#2A8A4E', fond: 'rgba(42,138,78,0.10)' },
  'non-facturee': { libelle: 'Ne pas facturer', couleur: '#9C9591', fond: 'rgba(0,0,0,0.04)' },
}

export const cleEcheance = (origine, jalonId) => `${origine}-${jalonId}`

/** Le jour prévu : la date au chantier, le vendredi de la semaine à l'étude (comme le calendrier des rendus). */
export function datePrevue(jalon, origine) {
  if (origine === 'etude') return jalon?.semaine && jalon?.annee ? vendrediSemaineIso(Number(jalon.semaine), Number(jalon.annee)) : null
  return jalon?.date ?? null
}

/** Date du jour à Paris (la tâche quotidienne tourne à l'heure UTC). */
export function aujourdhuiParis(maintenant = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant)
}

/**
 * Les échéances suivies : celles cochées « à facturer » dans les plannings,
 * et celles déjà traitées que le planning ne porte plus (déplacée hors de la
 * case, décochée, supprimée) — reprises d'après leur copie, pour l'historique.
 * Une échéance dont l'affaire n'est pas lue est écartée.
 * @returns [{ cle, origine, jalonId, date, libelle, couleur, semaine, affaire, suivi, horsPlanning }]
 */
export function echeancesFacturation({ jalonsChantier = [], jalonsEtude = [], affaires = [], suivis = [] }) {
  const parAffaire = new Map(affaires.map((a) => [a.id, a]))
  const parCle = new Map(suivis.map((s) => [cleEcheance(s.origine, s.jalon_id), s]))
  const vues = new Set()
  const liste = []
  const ajouter = (origine, j) => {
    if (j.a_facturer !== true) return
    const affaire = parAffaire.get(j.affaire_id)
    const date = datePrevue(j, origine)
    if (!affaire || !date) return
    const cle = cleEcheance(origine, j.id)
    vues.add(cle)
    liste.push({
      cle, origine, jalonId: j.id, date, libelle: j.label, couleur: j.couleur,
      semaine: origine === 'etude' ? Number(j.semaine) : null,
      affaire, suivi: parCle.get(cle) ?? null, horsPlanning: false,
    })
  }
  for (const j of jalonsChantier) ajouter('chantier', j)
  for (const j of jalonsEtude) ajouter('etude', j)
  for (const s of suivis) {
    const cle = cleEcheance(s.origine, s.jalon_id)
    const affaire = parAffaire.get(s.affaire_id)
    if (vues.has(cle) || !affaire) continue
    liste.push({
      cle, origine: s.origine, jalonId: s.jalon_id, date: s.copie_date, libelle: s.copie_libelle, couleur: null,
      semaine: null, affaire, suivi: s, horsPlanning: true,
    })
  }
  return liste.sort((a, b) => a.date.localeCompare(b.date) || (a.affaire.code_affaire ?? '').localeCompare(b.affaire.code_affaire ?? ''))
}

export function etatEcheance(ev, aujourdhui) {
  if (ev.suivi?.statut === 'facturee') return 'facturee'
  if (ev.suivi?.statut === 'non_facturee') return 'non-facturee'
  return ev.date <= aujourdhui ? 'a-facturer' : 'a-venir'
}

/** Les trois listes du module : à facturer (la plus ancienne d'abord), à venir, traitées (la plus récente d'abord). */
export function listesFacturation(echeances, aujourdhui) {
  const aFacturer = []
  const aVenir = []
  const traitees = []
  for (const ev of echeances) {
    const etat = etatEcheance(ev, aujourdhui)
    if (etat === 'a-facturer') aFacturer.push(ev)
    else if (etat === 'a-venir') aVenir.push(ev)
    else traitees.push(ev)
  }
  traitees.sort((a, b) => b.date.localeCompare(a.date))
  return { aFacturer, aVenir, traitees }
}

export const compteAFacturer = (echeances, aujourdhui) =>
  echeances.reduce((n, ev) => n + (etatEcheance(ev, aujourdhui) === 'a-facturer' ? 1 : 0), 0)

/**
 * Ce que la tâche du matin doit notifier : les échéances à facturer arrivées
 * aujourd'hui ou dans les `fenetre` jours passés, pas encore notifiées à ce
 * jour prévu (une échéance déplacée l'est de nouveau à sa nouvelle date).
 * @param notifiees [{ origine, jalon_id, date_prevue }]
 */
export function aNotifier(echeances, notifiees, aujourdhui, fenetre = FENETRE_RATTRAPAGE) {
  const deja = new Set((notifiees ?? []).map((n) => `${cleEcheance(n.origine, n.jalon_id)}|${n.date_prevue}`))
  return echeances.filter((ev) => {
    if (ev.horsPlanning || etatEcheance(ev, aujourdhui) !== 'a-facturer') return false
    const retard = ecartJours(ev.date, aujourdhui)
    return retard >= 0 && retard <= fenetre && !deja.has(`${ev.cle}|${ev.date}`)
  })
}

const nomAffaire = (a) => [a.code_affaire, a.nom].filter(Boolean).join(' – ')

/**
 * Une notification par échéance, ou une seule au-delà de trois : un téléphone
 * qui sonne dix fois agace. L'étiquette (tag) porte le jour : une notification
 * de même étiquette remplace la précédente, et macOS la range alors sans
 * bannière (vu le 2026-12-18, `renotify` n'y change rien).
 */
export function notificationsAEnvoyer(echeances, jour = '') {
  if (echeances.length === 0) return []
  if (echeances.length > NOTIFICATIONS_SEPAREES_MAX) {
    return [{
      titre: `${echeances.length} facturations à lancer`,
      corps: echeances.map((ev) => `${ev.affaire.code_affaire ?? ''} : ${ev.libelle}`).join('\n'),
      tag: `facturation-groupe-${jour}`,
      url: '/facturation',
    }]
  }
  return echeances.map((ev) => ({
    titre: 'Facturation à lancer',
    corps: `${nomAffaire(ev.affaire)} : ${ev.libelle}`,
    tag: `facturation-${ev.cle}-${jour}`,
    url: `/facturation?echeance=${encodeURIComponent(ev.cle)}`,
  }))
}

/** Un compte qui reçoit les notifications : la règle de `acces_facturation()` (migration 091). */
export const accesFacturationProfil = (p) =>
  !!p && p.type_compte === 'agence' && (p.est_administratif === true || p.est_associe === true || p.est_admin === true)

/** « 1 234,56 », « 1234.5 », « 12 000 € » → nombre ; vide → null ; illisible → NaN. */
export function lireMontant(texte) {
  const brut = String(texte ?? '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.')
  if (brut === '') return null
  if (!/^-?\d+(\.\d{0,2})?$/.test(brut)) return Number.NaN
  return Math.round(Number(brut) * 100) / 100
}

/**
 * La ligne de suivi à écrire (upsert sur origine + jalon). Une échéance
 * « ne pas facturer » ne garde ni date, ni numéro, ni montant.
 * @param saisie { statut: 'facturee'|'non_facturee', factureLe, numero, montant, note }
 * @returns { erreur } ou { ligne }
 */
export function ligneSuivi(ev, saisie) {
  if (!['facturee', 'non_facturee'].includes(saisie.statut)) return { erreur: 'Choisissez « Facturée » ou « Ne pas facturer ».' }
  const facturee = saisie.statut === 'facturee'
  const montant = facturee ? lireMontant(saisie.montant) : null
  if (Number.isNaN(montant)) return { erreur: 'Montant illisible : écrivez par exemple 12 500,00.' }
  const texte = (v) => (String(v ?? '').trim() || null)
  return {
    ligne: {
      affaire_id: ev.affaire.id,
      origine: ev.origine,
      jalon_id: ev.jalonId,
      copie_libelle: ev.libelle,
      copie_date: ev.date,
      statut: saisie.statut,
      facture_le: facturee ? (saisie.factureLe || null) : null,
      numero_facture: facturee ? texte(saisie.numero) : null,
      montant_ht: montant,
      note: texte(saisie.note),
    },
  }
}
