// ─── Gestion d'agence : logique pure ────────────────────────────────────────
//
// Conception : docs/superpowers/specs/2026-10-09-gestion-agence-design.md.
// Calendrier des rendus (jalons de tous les plannings) et suivi des tâches
// « À faire » de toutes les affaires. Les dates passent par l'heure UTC :
// un calcul à l'heure locale perdrait un jour au passage à l'heure d'été.
// Testé sans navigateur (tests/gestion.test.js).

import { tachesTriees, enRetard } from '../modules/etude/todo/todoLogique.js'
import { estAncre } from '../shared/planning/ancrage.js'
// Jamais depuis echeancesNotionLogique.js : il importe ce fichier (cycle)
import { COULEUR_NOTION, numeroAffaire, codeCarte } from '../shared/notion/codesAffaire.js'
import { clePrenom } from '../shared/notion/equipeNotionLogique.js'
import { initialesPersonne } from '../shared/initiales.js'

const JOUR = 86400000
const iso = (ms) => new Date(ms).toISOString().slice(0, 10)
const ms = (dateIso) => Date.UTC(+dateIso.slice(0, 4), +dateIso.slice(5, 7) - 1, +dateIso.slice(8, 10))

export const ecartJours = (de, a) => Math.round((ms(a) - ms(de)) / JOUR)

/** Le vendredi d'une semaine ISO : un rendu prévu « en S42 » l'est au plus tard ce jour-là. */
export function vendrediSemaineIso(semaine, annee) {
  // La semaine 1 est celle qui contient le 4 janvier
  const quatre = Date.UTC(annee, 0, 4)
  const lundi1 = quatre - ((new Date(quatre).getUTCDay() + 6) % 7) * JOUR
  return iso(lundi1 + ((semaine - 1) * 7 + 4) * JOUR)
}

/** La semaine ISO d'une date : un jalon d'étude posé depuis le calendrier. */
export function semaineIso(dateIso) {
  // Le jeudi de la semaine décide de l'année ISO ; la semaine 1 commence le
  // lundi de la semaine du 4 janvier
  const jour = ms(dateIso)
  const jeudi = jour + (3 - ((new Date(jour).getUTCDay() + 6) % 7)) * JOUR
  const annee = new Date(jeudi).getUTCFullYear()
  const quatre = Date.UTC(annee, 0, 4)
  const lundi1 = quatre - ((new Date(quatre).getUTCDay() + 6) % 7) * JOUR
  return { semaine: 1 + Math.floor((jeudi - lundi1) / (7 * JOUR)), annee }
}

/**
 * Jalons des deux plannings, ramenés à une date, avec leur affaire.
 * Un jalon dont l'affaire n'est pas lue (droits, affaire supprimée) est écarté.
 */
export function rendus(jalonsChantier, jalonsEtude, affaires) {
  const parId = new Map((affaires ?? []).map((a) => [a.id, a]))
  const ev = []
  for (const j of jalonsChantier ?? []) {
    const affaire = parId.get(j.affaire_id)
    if (affaire && j.date) {
      ev.push({ id: `chantier-${j.id}`, jalonId: j.id, date: j.date, libelle: j.label, couleur: j.couleur, affaire, origine: 'chantier', ancre: estAncre(j), fixeDirection: !!j.fixe_direction, aFacturer: j.a_facturer })
    }
  }
  for (const j of jalonsEtude ?? []) {
    const affaire = parId.get(j.affaire_id)
    if (affaire && j.semaine && j.annee) {
      ev.push({ id: `etude-${j.id}`, jalonId: j.id, date: vendrediSemaineIso(j.semaine, j.annee), libelle: j.label, couleur: j.couleur, affaire, origine: 'etude', semaine: j.semaine, ancre: estAncre(j), fixeDirection: !!j.fixe_direction, aFacturer: j.a_facturer })
    }
  }
  return ev.sort((a, b) => a.date.localeCompare(b.date) || (a.affaire.code_affaire ?? '').localeCompare(b.affaire.code_affaire ?? ''))
}

/** Semaines complètes (lundi → dimanche) couvrant le mois ; `mois` de 1 à 12. */
export function grilleMois(annee, mois) {
  const premier = Date.UTC(annee, mois - 1, 1)
  const dernier = Date.UTC(annee, mois, 0)
  let jour = premier - ((new Date(premier).getUTCDay() + 6) % 7) * JOUR
  const semaines = []
  while (jour <= dernier) {
    const semaine = []
    for (let i = 0; i < 7; i++, jour += JOUR) semaine.push({ date: iso(jour), duMois: new Date(jour).getUTCMonth() === mois - 1 })
    semaines.push(semaine)
  }
  return semaines
}

export function parJour(evenements) {
  const m = new Map()
  for (const e of evenements) {
    if (!m.has(e.date)) m.set(e.date, [])
    m.get(e.date).push(e)
  }
  return m
}

/** Échéances d'aujourd'hui (compris) aux `jours` suivants (compris). */
export function prochaines(evenements, aujourdhui, jours = 30) {
  return evenements
    .filter((e) => { const d = ecartJours(aujourdhui, e.date); return d >= 0 && d <= jours })
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * Affaires où l'utilisateur peut écrire : la règle de `peut_modifier_affaire`
 * (migration 060) — propriétaire ou collaborateur, ou affaire sans
 * collaborateur. Un extérieur ne compte pas comme collaborateur.
 */
export function affairesModifiables(affaires, collaborateurs, utilisateurId) {
  const parAffaire = new Map()
  for (const c of collaborateurs ?? []) {
    if (!parAffaire.has(c.affaire_id)) parAffaire.set(c.affaire_id, [])
    parAffaire.get(c.affaire_id).push(c)
  }
  const ids = new Set()
  for (const a of affaires ?? []) {
    const liste = parAffaire.get(a.id) ?? []
    if (liste.length === 0 || liste.some((c) => c.user_id === utilisateurId && (c.role === 'proprietaire' || c.role === 'collaborateur'))) ids.add(a.id)
  }
  return ids
}

/** Affaires dont l'utilisateur est propriétaire ou collaborateur. */
export function mesAffaires(collaborateurs, utilisateurId) {
  return new Set((collaborateurs ?? [])
    .filter((c) => c.user_id === utilisateurId && (c.role === 'proprietaire' || c.role === 'collaborateur'))
    .map((c) => c.affaire_id))
}

/**
 * Tâches à faire de toutes les affaires, groupées par affaire.
 * @param filtres { affaires?: Set, personne?: id, enRetard?: bool }
 * @returns [{ affaire, taches, enRetard }] — groupes en retard d'abord, puis par code
 */
export function groupesTaches(taches, affaires, filtres = {}, aujourdhui) {
  const parId = new Map((affaires ?? []).map((a) => [a.id, a]))
  const retenues = (taches ?? []).filter((t) => t.type === 'tache' && !t.fait_le && parId.has(t.affaire_id)
    && (!filtres.affaires || filtres.affaires.has(t.affaire_id))
    && (!filtres.personne || t.responsable_id === filtres.personne)
    && (!filtres.enRetard || enRetard(t, aujourdhui)))
  const groupes = new Map()
  for (const t of retenues) {
    if (!groupes.has(t.affaire_id)) groupes.set(t.affaire_id, [])
    groupes.get(t.affaire_id).push(t)
  }
  return [...groupes.entries()]
    .map(([id, liste]) => ({ affaire: parId.get(id), taches: tachesTriees(liste).aFaire, enRetard: liste.filter((t) => enRetard(t, aujourdhui)).length }))
    .sort((a, b) => (b.enRetard > 0) - (a.enRetard > 0) || (a.affaire.code_affaire ?? '').localeCompare(b.affaire.code_affaire ?? ''))
}

/** Initiales d'un compte, comme sur toutes les pastilles de l'app (noms composés compris). */
export const initiales = initialesPersonne

/**
 * Équipe de chaque affaire, telle que le calendrier l'annonce : propriétaire
 * et collaborateurs de l'agence, sans les associés (ils lisent le calendrier)
 * ni les extérieurs. Un compte dont le profil n'est pas lu est passé.
 * @param profils { [id]: profil }
 * @returns Map affaireId → [{ id, initiales, nom, proprietaire }] — propriétaire d'abord
 */
export function equipeParAffaire(collaborateurs, profils) {
  const m = new Map()
  for (const c of collaborateurs ?? []) {
    const p = profils?.[c.user_id]
    if (!p || p.est_associe || (c.role !== 'proprietaire' && c.role !== 'collaborateur')) continue
    if (!m.has(c.affaire_id)) m.set(c.affaire_id, [])
    const liste = m.get(c.affaire_id)
    if (!liste.some((x) => x.id === c.user_id)) {
      liste.push({ id: c.user_id, initiales: initiales(p), nom: [p.prenom, p.nom].filter(Boolean).join(' ').trim() || p.email || '', proprietaire: c.role === 'proprietaire' })
    }
  }
  for (const liste of m.values()) liste.sort((a, b) => (b.proprietaire - a.proprietaire) || a.initiales.localeCompare(b.initiales))
  return m
}

// ─── Échéances partagées avec Notion (migration 071) ─────────────────────────

/** Ajoute aux échéances des plannings ce que le registre sait de leur carte. */
export function marquerNotion(evenements, registre) {
  const parJalon = new Map((registre ?? []).filter((l) => l.jalon_id != null && l.page_id).map((l) => [`${l.origine}-${l.jalon_id}`, l]))
  return evenements.map((e) => {
    const l = parJalon.get(`${e.origine}-${e.jalonId}`)
    return l ? { ...e, notion: { ligne: l, nbDates: l.nb_dates, pageId: l.page_id } } : e
  })
}

/** Échéances des affaires qui n'existent que dans Notion. */
export function rendusNotion(registre, affaires) {
  const numeros = new Set((affaires ?? []).map((a) => numeroAffaire(a.code_affaire)).filter(Boolean))
  return (registre ?? [])
    .filter((l) => !l.affaire_id && l.date_synchro && l.page_id && !numeros.has(l.numero))
    .map((l) => ({
      id: `notion-${l.id}`, date: l.date_synchro, libelle: l.libelle || 'Échéance', couleur: COULEUR_NOTION, origine: 'notion',
      affaire: { id: `notion-${l.numero}`, code_affaire: codeCarte(l.reference || l.numero), nom: l.reference ?? '', horsApp: true },
      notion: { ligne: l, nbDates: l.nb_dates, pageId: l.page_id },
    }))
}

/** Cartes dont aucune date n'a pu être lue. */
export function aDater(registre) {
  return (registre ?? []).filter((l) => !l.date_synchro && l.page_id)
    .map((l) => ({ id: l.id, texte: l.texte_carte ?? '', pageId: l.page_id, reference: l.reference ?? l.numero }))
}

/** Affaires de la base Notion absentes de l'app, pour « + Échéance ». */
export function affairesNotionSeules(references, affaires) {
  const numeros = new Set((affaires ?? []).map((a) => numeroAffaire(a.code_affaire)).filter(Boolean))
  const vus = new Set()
  return (references ?? [])
    .filter((r) => r.numero && !numeros.has(r.numero) && !vus.has(r.numero) && vus.add(r.numero))
    .map((r) => ({ id: `notion-${r.numero}`, code_affaire: codeCarte(r.reference), nom: r.reference, horsApp: true, numero: r.numero, reference: r.reference }))
}

/**
 * Équipe des affaires présentes seulement dans Notion : les personnes de la
 * colonne « 👤 Equipe JGA » de leurs cartes, sans les associés (comme pour
 * les autres affaires du calendrier). Initiales de l'app quand le prénom y
 * retrouve un compte, sinon celles du nom porté dans Notion.
 * @returns Map 'notion-<numéro>' → [{ id, initiales, nom, proprietaire: false }]
 */
export function equipesAffairesNotion(registre, cartes, membres, profils) {
  const equipeDePage = new Map((cartes ?? []).map((c) => [c.id, c.equipe ?? []]))
  const membreParId = new Map((membres ?? []).filter((m) => m.role !== 'Associé').map((m) => [m.id, m]))
  const comptes = (profils ?? []).filter((p) => !p.est_associe)
  const personne = (m) => {
    const cle = clePrenom(m.nom)
    const trouves = comptes.filter((p) => clePrenom(p.prenom) === cle || clePrenom(`${p.prenom ?? ''}${p.nom ?? ''}`) === cle)
    const p = trouves.length === 1 ? trouves[0] : null
    return p
      ? { id: m.id, initiales: initialesPersonne(p), nom: [p.prenom, p.nom].map((x) => String(x ?? '').trim()).filter(Boolean).join(' '), proprietaire: false }
      : { id: m.id, initiales: initialesPersonne({ prenom: m.nom }), nom: m.nom, proprietaire: false }
  }
  const equipes = new Map()
  for (const l of registre ?? []) {
    if (l.affaire_id || !l.page_id || !l.numero) continue
    const cle = `notion-${l.numero}`
    for (const id of equipeDePage.get(l.page_id) ?? []) {
      const m = membreParId.get(id)
      if (!m) continue
      if (!equipes.has(cle)) equipes.set(cle, [])
      const liste = equipes.get(cle)
      if (!liste.some((x) => x.id === id)) liste.push(personne(m))
    }
  }
  return equipes
}
