// ─── Glisser une remarque vers un autre destinataire ─────────────────────────
//
// Pendant le glissement, une bande montre tous les destinataires de l'affaire
// (lots, puis personnes de l'équipe) : on lâche la remarque sur le bon. Ce
// qui se calcule sans écran vit ici (tests/glisser.test.js).

import { libelleLot, libelleRole, nomInterlocuteur, cleDestinataire, destinatairesDe } from './remarquesLogique'

/** Les cibles de la bande : lots par numéro, puis personnes dans l'ordre de l'équipe. */
export function ciblesDeDepot({ lots = [], interlocuteurs = [] } = {}) {
  return {
    entreprises: [...lots]
      .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0))
      .map((l) => ({ cle: `lot:${l.id}`, libelle: libelleLot(l), detail: l.raison_sociale ?? null })),
    equipe: [...interlocuteurs]
      .sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99))
      .map((i) => ({ cle: `interlo:${i.id}`, libelle: nomInterlocuteur(i) || libelleRole(i), detail: libelleRole(i) })),
  }
}

/**
 * Destinataire d'où part le geste, sous la même forme que les cibles : celui
 * du groupe où la remarque a été saisie (`_par`, migration 096), sinon son
 * destinataire principal.
 */
export function destinataireDe(rem) {
  if (rem?._par) return rem._par
  return cleDestinataire(rem) || null
}

/**
 * Destinataires après le dépôt : celui d'où part le geste est remplacé par la
 * cible, les autres restent. Une cible déjà destinataire absorbe la source.
 * Sans destinataire de départ, la cible devient le principal.
 *
 * @returns { principal, autres } (clés)
 */
export function destinatairesApresDepot(rem, cible) {
  const source = destinataireDe(rem)
  const avant = destinatairesDe(rem)
  const remplaces = source && avant.includes(source)
    ? avant.map((c) => (c === source ? cible : c))
    : [cible, ...avant]
  const liste = [...new Set(remplaces)]
  return { principal: liste[0], autres: liste.slice(1) }
}

/**
 * Une remarque se glisse-t-elle ? Les suites suivent leur remarque, les
 * observations des intervenants restent dans leur section, et il faut
 * pouvoir la modifier.
 */
export function peutGlisser(rem, { lectureSeule = false, sectionType = null } = {}) {
  if (lectureSeule || !rem || rem.parent_id) return false
  return sectionType === null || sectionType === 'equipe' || sectionType === 'entreprises'
}

/** Lâchée là, la remarque change-t-elle de destinataire ? */
export function depotUtile(rem, cible) {
  return !!cible && cible !== destinataireDe(rem)
}
