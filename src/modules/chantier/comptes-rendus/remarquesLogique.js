// ─── Remarques rangées par destinataire (parties VI et VII) ──────────────────
//
// Refonte des comptes rendus, chantier 1 (migration 054). Une remarque des
// parties VI et VII est toujours adressée à quelqu'un : un lot (VII) ou un
// interlocuteur de l'affaire (VI). Le destinataire décide de la section ; le
// regroupement par lot ou par rôle se calcule ici, sans base ni écran
// (tests/remarques-destinataires.test.js).

import { numeroLot } from '../../../shared/lots/numeroLot'
import { couleurDuLot, teintePale } from '../../../shared/lots/couleursLots'

export const PARTIES_REMARQUES = [
  { type: 'equipe', numero_romain: 'VI', titre: 'ÉQUIPE DE MAÎTRISE D’ŒUVRE ET MAÎTRISE D’OUVRAGE' },
  { type: 'entreprises', numero_romain: 'VII', titre: 'ENTREPRISES' },
]

export const estPartieRemarques = (section) =>
  PARTIES_REMARQUES.some((p) => p.type === section?.type_section)

/** Sections VI et VII qui manquent au compte rendu, à créer après les autres. */
export function sectionsAMettreEnPlace(sections = []) {
  let ordre = sections.reduce((m, s) => Math.max(m, s.ordre ?? 0), -1)
  return PARTIES_REMARQUES
    .filter((p) => !sections.some((s) => s.type_section === p.type))
    .map((p) => ({ numero_romain: p.numero_romain, titre: p.titre, type_section: p.type, ordre: ++ordre }))
}

/**
 * Sections dans l'ordre d'affichage, la partie VI toujours avant la VII. Une
 * partie créée plus tard (la première remarque à l'équipe, par exemple) prend
 * le dernier rang : sans ce rangement, VI s'afficherait après VII.
 */
export function ordonnerParties(sections = []) {
  const liste = [...sections]
  const iVI = liste.findIndex((s) => s.type_section === 'equipe')
  const iVII = liste.findIndex((s) => s.type_section === 'entreprises')
  if (iVI > iVII && iVII >= 0) {
    const [vi] = liste.splice(iVI, 1)
    liste.splice(iVII, 0, vi)
  }
  // La Vie du chantier (migration 098), créée à sa première entrée, passe
  // avant les parties des remarques
  const iVie = liste.findIndex((s) => s.type_section === 'vie_chantier')
  const iPremiere = liste.findIndex((s) => APRES_GENERALITES.includes(s.type_section) && s.type_section !== 'vie_chantier')
  if (iVie > iPremiere && iPremiere >= 0) {
    const [vie] = liste.splice(iVie, 1)
    liste.splice(iPremiere, 0, vie)
  }
  return liste
}

// ─── Numéros des parties ─────────────────────────────────────────────────────

const VALEURS_ROMAINES = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]

export function romain(n) {
  let reste = Math.max(1, Math.floor(n))
  let texte = ''
  for (const [valeur, lettres] of VALEURS_ROMAINES) {
    while (reste >= valeur) { texte += lettres; reste -= valeur }
  }
  return texte
}

// Ordre fixe des parties qui suivent les généralités
const APRES_GENERALITES = ['vie_chantier', 'equipe', 'entreprises', 'intervenants']

const aDesRemarques = (s) =>
  (s.directRemarques ?? []).length > 0 || (s.sousSections ?? []).some((ss) => (ss.remarques ?? []).length > 0)

/**
 * Les parties des remarques suivent les généralités : avec cinq parties de
 * généralités, l'équipe est VI et les entreprises VII ; une sixième partie les
 * décale en VII et VIII. Sans généralités saisies, on garde la numérotation
 * habituelle (cinq parties). Le numéro est calculé à l'affichage, jamais
 * enregistré : il suit les généralités sans écriture en base.
 *
 * La Vie du chantier (migration 098) ne compte que si elle a une entrée : un
 * CR qui n'en a pas garde VI / VII ; sinon elle est VI et décale les autres.
 */
export function numeroterParties(sections = [], nbGeneralites = 0) {
  const base = nbGeneralites > 0 ? nbGeneralites : 5
  const vieCompte = sections.some((s) => s.type_section === 'vie_chantier' && aDesRemarques(s))
  const ordre = vieCompte ? APRES_GENERALITES : APRES_GENERALITES.slice(1)
  return sections.map((s) => {
    const rang = ordre.indexOf(s.type_section)
    return rang < 0 ? s : { ...s, numero_romain: romain(base + 1 + rang) }
  })
}

/** Numéros affichés des parties VI / VII (libellés des menus du destinataire). */
export function numerosParties(sections = []) {
  const de = (type, defaut) => sections.find((s) => s.type_section === type)?.numero_romain ?? defaut
  return { equipe: de('equipe', 'VI'), entreprises: de('entreprises', 'VII') }
}

// ─── Destinataire ────────────────────────────────────────────────────────────

/** 'lot:<id>', 'interlo:<id>' ou '' : la forme du filtre et des choix */
export function cleDestinataire(r) {
  if (r?.lot_id) return `lot:${r.lot_id}`
  if (r?.interlocuteur_id) return `interlo:${r.interlocuteur_id}`
  return ''
}

export function typePourDestinataire(cle) {
  if (cle?.startsWith('lot:')) return 'entreprises'
  if (cle?.startsWith('interlo:')) return 'equipe'
  return null
}

export function champsDestinataire(cle) {
  return {
    lot_id: cle?.startsWith('lot:') ? cle.slice(4) : null,
    interlocuteur_id: cle?.startsWith('interlo:') ? cle.slice(8) : null,
  }
}

// Copie de CATEGORIE_META (useAffaireInterlocuteurs) : ce module reste lisible
// sans React ni base, pour les tests.
const ROLES = {
  moa: 'Maître d’ouvrage',
  moe: 'Maître d’œuvre',
  be: 'Bureau d’études',
  ct: 'Contrôle technique',
  csps: 'CSPS',
  administration: 'Administration',
  autre: 'Autre',
}

/** « 02 - Démolition - Gros-Oeuvre », comme les titres du CR */
export function libelleLot(lot) {
  const numero = numeroLot(lot, { minimum: 2 })
  if (!numero) return lot?.nom ?? ''
  return `${numero} - ${lot.nom ?? ''}`.trim()
}

/** Rôle d'un interlocuteur : le libellé saisi (« BET Electricité »), sinon sa catégorie */
export function libelleRole(i) {
  return i?.categorie_label || ROLES[i?.categorie] || 'Autre'
}

export function nomInterlocuteur(i) {
  return [i?.prenom, i?.nom].filter(Boolean).join(' ') || i?.organisation || ''
}

const parNumero = (a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0)
const parOrdre = (a, b) => (a.ordre ?? 99) - (b.ordre ?? 99)

/** Boutons du choix du destinataire : les lots (VII) puis l'équipe (VI). */
export function choixDestinataires({ lots = [], interlocuteurs = [] } = {}) {
  return {
    entreprises: [...lots].sort(parNumero).map((l) => ({
      cle: `lot:${l.id}`,
      libelle: libelleLot(l),
      court: numeroLot(l) ? `Lot ${numeroLot(l, { minimum: 2 })}` : l.nom,
      detail: l.nom,
    })),
    equipe: [...interlocuteurs].sort(parOrdre).map((i) => ({
      cle: `interlo:${i.id}`,
      libelle: nomInterlocuteur(i),
      court: nomInterlocuteur(i),
      detail: libelleRole(i),
    })),
  }
}

// Le destinataire de la remarque précédente est reproposé — à condition
// d'exister encore (lot supprimé depuis, autre affaire…)
export function destinataireParDefaut(memo, choix) {
  if (!memo) return ''
  const tous = [...(choix?.entreprises ?? []), ...(choix?.equipe ?? [])]
  return tous.some((c) => c.cle === memo) ? memo : ''
}

// ─── Plusieurs destinataires (migration 096) ─────────────────────────────────
//
// Une remarque peut viser plusieurs lots ou membres de l'équipe. Elle reste
// UNE remarque (même numéro, même statut) : le principal (`lot_id` /
// `interlocuteur_id`) la range dans sa partie, les autres
// (`autres_destinataires`, [{ cle, libelle }]) la font apparaître aussi sous
// leur groupe — dans l'autre partie s'il le faut (`remarquesInvitees`).

const CLE_VALIDE = /^(lot|interlo):./

/** Autres destinataires, sans doublon ni le principal : [{ cle, libelle }]. */
export function autresDestinataires(r) {
  const principal = cleDestinataire(r)
  const vus = new Set(principal ? [principal] : [])
  const liste = Array.isArray(r?.autres_destinataires) ? r.autres_destinataires : []
  const resultat = []
  for (const d of liste) {
    const cle = typeof d === 'string' ? d : d?.cle
    if (!cle || !CLE_VALIDE.test(cle) || vus.has(cle)) continue
    vus.add(cle)
    resultat.push({ cle, libelle: (typeof d === 'object' && d?.libelle) || null })
  }
  return resultat
}

/** Toutes les clés de destinataire, le principal en tête. */
export function destinatairesDe(r) {
  const principal = cleDestinataire(r)
  return [...(principal ? [principal] : []), ...autresDestinataires(r).map((a) => a.cle)]
}

/** La remarque vise-t-elle ce destinataire (principal ou autre) ? */
export function aPourDestinataire(r, cle) {
  if (!cle) return false
  if (cle.startsWith('lot:') && r?.lot_id === cle.slice(4)) return true
  if (cle.startsWith('interlo:') && r?.interlocuteur_id === cle.slice(8)) return true
  return autresDestinataires(r).some((a) => a.cle === cle)
}

/** Nom gardé avec un autre destinataire : le titre de son groupe. */
export function libelleDestinataire(cle, { lots = [], interlocuteurs = [] } = {}) {
  if (cle?.startsWith('lot:')) {
    const lot = lots.find((l) => l.id === cle.slice(4))
    return lot ? libelleLot(lot) : null
  }
  if (cle?.startsWith('interlo:')) {
    const i = interlocuteurs.find((x) => x.id === cle.slice(8))
    return i ? libelleRole(i) : null
  }
  return null
}

/**
 * Champ à écrire pour les autres destinataires. `precedents` (ceux de la
 * remarque avant modification) garde le nom d'un lot ou d'une personne
 * supprimés depuis.
 */
export function champsAutresDestinataires(principal, cles = [], contexte = {}, precedents = []) {
  const vus = new Set(principal ? [principal] : [])
  const autres = []
  for (const cle of cles) {
    if (!cle || !CLE_VALIDE.test(cle) || vus.has(cle)) continue
    vus.add(cle)
    const ancien = precedents.find((p) => p.cle === cle)?.libelle ?? null
    autres.push({ cle, libelle: libelleDestinataire(cle, contexte) ?? ancien })
  }
  return { autres_destinataires: autres }
}

/**
 * Remarques des autres parties (VI ↔ VII) qui visent aussi un destinataire de
 * la partie `type` : affichées sous lui, marquées `_invitee` (leur principal
 * reste chez elles).
 */
export function remarquesInvitees(sections = [], type) {
  if (!PARTIES_REMARQUES.some((p) => p.type === type)) return []
  return sections
    .filter((s) => estPartieRemarques(s) && s.type_section !== type)
    .flatMap((s) => [...(s.directRemarques ?? []), ...(s.sousSections ?? []).flatMap((ss) => ss.remarques ?? [])])
    .filter((r) => autresDestinataires(r).some((a) => typePourDestinataire(a.cle) === type))
    .map((r) => ({ ...r, _invitee: true }))
}

/**
 * Destinataires sous lesquels la remarque est placée dans la partie `type` :
 * le principal (sauf pour une invitée), puis les autres de cette partie.
 */
export function destinatairesPlaces(r, type) {
  const principal = r?._invitee ? [] : [cleDestinataire(r)].filter(Boolean)
  const autres = autresDestinataires(r).map((a) => a.cle).filter((c) => !type || typePourDestinataire(c) === type)
  return [...principal, ...autres]
}

// ─── Regroupement ────────────────────────────────────────────────────────────

// Groupe d'un destinataire : son lot, son rôle, sinon le nom recopié
function groupeDe(cle, { lots = [], interlocuteurs = [] } = {}, libelleRepli = null) {
  if (cle?.startsWith('lot:')) {
    const lot = lots.find((l) => l.id === cle.slice(4))
    if (lot) return { cle: `lot:${lot.id}`, titre: libelleLot(lot), destinataire: `lot:${lot.id}`, rang: [0, Number(lot.numero) || 0] }
  }
  if (cle?.startsWith('interlo:')) {
    const interlo = interlocuteurs.find((i) => i.id === cle.slice(8))
    if (interlo) {
      const role = libelleRole(interlo)
      const duRole = interlocuteurs.filter((i) => libelleRole(i) === role).sort(parOrdre)
      return { cle: `role:${role}`, titre: role, destinataire: `interlo:${duRole[0].id}`, rang: [0, duRole[0].ordre ?? 99] }
    }
  }
  if (libelleRepli) return { cle: `copie:${libelleRepli}`, titre: libelleRepli, destinataire: null, rang: [1, 0] }
  return null
}

// Groupe du destinataire principal ; « À attribuer » s'il n'en a pas
function groupePrincipal(r, contexte) {
  const lots = contexte?.lots ?? []
  const interlocuteurs = contexte?.interlocuteurs ?? []
  const lot = r.lot_id ? lots.find((l) => l.id === r.lot_id) : null
  if (lot) return groupeDe(`lot:${lot.id}`, contexte)
  if (r.interlocuteur_id && interlocuteurs.some((i) => i.id === r.interlocuteur_id)) return groupeDe(`interlo:${r.interlocuteur_id}`, contexte)
  if (r.copie_destinataire) return groupeDe(null, contexte, r.copie_destinataire)
  return { cle: 'aucun', titre: 'À attribuer', destinataire: null, rang: [2, 0] }
}

/** Clé du groupe d'un destinataire (filtre « pour un lot ») ; null s'il est inconnu. */
export function cleGroupe(cle, contexte) {
  return groupeDe(cle, contexte)?.cle ?? null
}

/**
 * Remarques d'une partie, en groupes : un par lot (dans l'ordre des numéros),
 * un par rôle (plusieurs personnes du même rôle ensemble, dans l'ordre de
 * l'équipe), un par destinataire supprimé (nom recopié), puis « À attribuer ».
 * Une remarque à plusieurs destinataires apparaît dans chacun de leurs
 * groupes (une fois par groupe) ; `type` limite les autres destinataires à
 * ceux de la partie affichée.
 *
 * Chaque remarque placée est une copie qui porte `_groupe` (clé du groupe) et
 * `_par` (destinataire qui l'y a mise) : la mention « Aussi pour » et le geste
 * de glisser en dépendent.
 *
 * `destinataire` : celui qu'un « + » sur le titre du groupe propose.
 *
 * @returns [{ cle, titre, destinataire, remarques }]
 */
export function groupesDestinataires(remarques = [], contexte = {}, { type = null } = {}) {
  const groupes = new Map()
  const ajouter = (g, r) => {
    const groupe = groupes.get(g.cle) ?? { ...g, remarques: [] }
    groupe.remarques.push(r)
    groupes.set(g.cle, groupe)
  }

  for (const r of remarques) {
    const places = new Set()
    const placer = (g, par) => {
      if (!g || places.has(g.cle)) return
      places.add(g.cle)
      ajouter(g, { ...r, _groupe: g.cle, _par: par })
    }
    if (!r._invitee) placer(groupePrincipal(r, contexte), cleDestinataire(r) || null)
    for (const a of autresDestinataires(r)) {
      if (type && typePourDestinataire(a.cle) !== type) continue
      placer(groupeDe(a.cle, contexte, a.libelle), a.cle)
    }
  }

  return [...groupes.values()]
    .sort((a, b) => a.rang[0] - b.rang[0] || a.rang[1] - b.rang[1] || a.titre.localeCompare(b.titre))
    .map((g) => ({ cle: g.cle, titre: g.titre, destinataire: g.destinataire, remarques: g.remarques }))
}

/**
 * Titres des autres groupes où figure la remarque (« Aussi pour : … ») ;
 * vide pour une remarque à un seul destinataire.
 */
export function aussiPour(rem, contexte = {}) {
  const autres = autresDestinataires(rem)
  if (autres.length === 0) return []
  const vus = new Set([rem._groupe, 'aucun'])
  const titres = []
  const noter = (g) => {
    if (!g || vus.has(g.cle)) return
    vus.add(g.cle)
    titres.push(g.titre)
  }
  noter(groupePrincipal(rem, contexte))
  for (const a of autres) noter(groupeDe(a.cle, contexte, a.libelle))
  return titres
}

/**
 * Filtre « pour un destinataire » : seul son groupe reste (une remarque à
 * plusieurs destinataires n'est pas répétée sous les autres).
 */
export function groupesDuFiltre(groupes, destinataire, contexte) {
  if (!destinataire) return groupes
  if (destinataire === 'aucun') return groupes.filter((g) => g.cle === 'aucun')
  const cle = cleGroupe(destinataire, contexte)
  return groupes.filter((g) => g.cle === cle)
}

// ─── Couleur du lot ──────────────────────────────────────────────────────────

/**
 * Lot sous lequel la remarque est affichée : celui de son groupe (`_par`,
 * une remarque à plusieurs destinataires change de lot d'un groupe à
 * l'autre), sinon son destinataire principal ; null pour l'équipe.
 */
export function lotAffiche(rem, lots = []) {
  const cle = rem?._par ?? cleDestinataire(rem)
  return cle?.startsWith('lot:') ? lots.find((l) => l.id === cle.slice(4)) ?? null : null
}

/**
 * Fond d'une remarque : teinte pâle de la couleur de son lot (celle du
 * planning de chantier, demande de l'agence, 2026-12-18) ; null pour une
 * remarque à l'équipe ou sans destinataire (fond blanc).
 */
export function fondRemarque(rem, lots = []) {
  return teintePale(couleurDuLot(lotAffiche(rem, lots)))
}

/** Couleur du lot d'un groupe (pastille du titre) ; null hors des lots. */
export function couleurGroupe(cleGroupe, lots = []) {
  return cleGroupe?.startsWith('lot:') ? couleurDuLot(lots.find((l) => l.id === cleGroupe.slice(4))) : null
}
